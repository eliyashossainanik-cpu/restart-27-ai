import { useState } from 'react';
import {
  Activity,
  Cpu,
  Database,
  Gauge,
  KeyRound,
  Layers,
  ShieldAlert,
  ShieldCheck,
  Users,
  Zap,
} from 'lucide-react';
import type { HealthTelemetrySnapshot } from '../../functions/lib/telemetry';
import {
  buildDailyTrafficSeries,
  buildFeatureBreakdown,
  computeLatencyBarWidth,
  computePoolSummary,
  formatCompactNumber,
  formatLatencyMs,
} from '../utils/adminTelemetry';

export interface ServerHealthPayload {
  ok?: boolean;
  hasApiKey?: boolean;
  keyPoolSize: number;
  envKeyNames?: string[];
  modelPool: string[];
  runtime?: string;
  telemetry?: HealthTelemetrySnapshot;
}

interface AdminTelemetryDeckProps {
  serverEngine: ServerHealthPayload;
  probeLatencyMs: number | null;
  usersCount: number;
  activeUsersCount: number;
  todayUsedAllUsers: number;
  totalLessonsAllUsers: number;
  sharedCacheCount: number;
  savedLessonsCount: number;
  catalogCount: number;
  voiceMode: 'hd' | 'standard' | 'disabled';
  maintenanceMode: boolean;
  safeFilterEnabled: boolean;
  logs: Array<{ action: string; cacheHit: boolean; dayKey: string }>;
}

const CARD_CLASS =
  'rounded-2xl border border-white/[0.08] bg-[#161513] shadow-[inset_0_1px_0_rgba(255,255,255,0.045)] transition-colors hover:border-white/[0.14]';

function ModelStateLabel({
  state,
}: {
  state: 'active' | 'ready' | 'cooldown' | 'offline';
}) {
  const map: Record<typeof state, { label: string; color: string; dot: string }> = {
    active: { label: 'Active', color: 'text-emerald-400', dot: 'bg-emerald-400' },
    ready: { label: 'Connected', color: 'text-sky-400', dot: 'bg-sky-400' },
    cooldown: { label: 'Cooldown', color: 'text-amber-400', dot: 'bg-amber-400' },
    offline: { label: 'Offline', color: 'text-rose-400', dot: 'bg-rose-400' },
  };
  const cfg = map[state];
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${cfg.color}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} aria-hidden="true" />
      {cfg.label}
    </span>
  );
}

function KeySlotPips({ ready, total, state }: { ready: number; total: number; state: string }) {
  const slots = Math.min(12, Math.max(1, total));
  const lit = Math.min(slots, ready);
  const litColor =
    state === 'offline'
      ? 'bg-rose-500'
      : state === 'cooldown'
        ? 'bg-amber-400'
        : 'bg-emerald-400';

  return (
    <div className="flex items-center gap-1" aria-label={`${ready} of ${total} keys ready`}>
      {Array.from({ length: slots }).map((_, i) => (
        <span
          key={i}
          className={`h-2.5 w-1.5 rounded-[2px] ${i < lit ? litColor : 'bg-white/[0.1]'}`}
        />
      ))}
    </div>
  );
}

export function AdminTelemetryDeck({
  serverEngine,
  probeLatencyMs,
  usersCount,
  activeUsersCount,
  todayUsedAllUsers,
  totalLessonsAllUsers,
  sharedCacheCount,
  savedLessonsCount,
  catalogCount,
  voiceMode,
  maintenanceMode,
  safeFilterEnabled,
  logs,
}: AdminTelemetryDeckProps) {
  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);

  const telemetry = serverEngine.telemetry;
  const models = telemetry?.models ?? [];
  const endpoints = telemetry?.endpoints ?? [];
  const recentEvents = telemetry?.recentEvents ?? [];
  const poolSummary = computePoolSummary(models);

  const cacheHits = logs.filter((l) => l.cacheHit).length;
  const liveAiCalls = logs.length - cacheHits;
  const cacheRate = logs.length > 0 ? Math.round((cacheHits / logs.length) * 100) : 0;

  const dailySeries = buildDailyTrafficSeries(logs, 7);
  const featureBreakdown = buildFeatureBreakdown(logs);

  const maxTrafficY = Math.max(
    4,
    ...dailySeries.map((d) => Math.max(d.liveCalls, d.cacheHits, d.total))
  );
  // Round ceiling to a clean even grid number
  const chartCeiling = maxTrafficY <= 4 ? 4 : Math.ceil(maxTrafficY / 2) * 2;
  const maxEndpointLatency = Math.max(
    1200,
    probeLatencyMs ?? 0,
    ...endpoints.map((e) => e.avgLatencyMs ?? 0)
  );

  const keyPoolReady = serverEngine.keyPoolSize;
  const activeRatio =
    usersCount > 0 ? Math.round((activeUsersCount / usersCount) * 100) : 0;
  const keyRatio =
    keyPoolReady > 0
      ? Math.min(100, Math.round((poolSummary.readyKeysMax / keyPoolReady) * 100))
      : 0;

  // Cache Efficiency Donut geometry
  const ringSize = 128;
  const ringStroke = 11;
  const ringRadius = (ringSize - ringStroke) / 2;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - cacheRate / 100);

  const avgLatency = telemetry?.totals.avgLatencyMs ?? probeLatencyMs;
  const hoveredDay = hoveredBarIdx !== null ? dailySeries[hoveredBarIdx] : null;
  const yTicks = [1, 0.75, 0.5, 0.25, 0].map((f) => Math.round(chartCeiling * f));

  return (
    <div className="space-y-4">
      {/* Row 1: Rich 6-Card Executive KPI Bento Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        {/* Card 1: API Key Pool */}
        <div className={`${CARD_CLASS} flex flex-col justify-between p-4`}>
          <div className="flex items-start justify-between gap-3">
            <span className="text-[12px] font-medium text-[#A8A29E]">API Key Pool</span>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-emerald-500/20 bg-emerald-500/10 text-emerald-400">
              <KeyRound className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-3">
            <p className="font-display text-[26px] font-bold leading-none tracking-[-0.03em] text-[#F6F3EE] tabular-nums">
              {poolSummary.readyKeysMax}
              <span className="ml-1 text-sm font-medium text-[#78716C]">/ {keyPoolReady}</span>
            </p>
            <p className="mt-1.5 truncate font-mono text-[11px] text-[#78716C]">
              {serverEngine.envKeyNames?.length
                ? serverEngine.envKeyNames.join(', ')
                : '0 secrets mounted'}
            </p>
          </div>
          <div className="mt-3.5 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
            <div
              className={`h-full rounded-full transition-all ${
                keyPoolReady > 0
                  ? 'bg-gradient-to-r from-emerald-500 to-teal-300'
                  : 'bg-rose-500'
              }`}
              style={{ width: keyPoolReady > 0 ? `${Math.max(12, keyRatio)}%` : '6%' }}
            />
          </div>
        </div>

        {/* Card 2: Token Usage */}
        <div className={`${CARD_CLASS} flex flex-col justify-between p-4`}>
          <div className="flex items-start justify-between gap-3">
            <span className="text-[12px] font-medium text-[#A8A29E]">Token Usage</span>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-violet-500/20 bg-violet-500/10 text-violet-400">
              <Cpu className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-3">
            <p className="font-display text-[26px] font-bold leading-none tracking-[-0.03em] text-[#F6F3EE] tabular-nums">
              {formatCompactNumber(telemetry?.totals.totalTokens ?? 0)}
            </p>
            <p className="mt-1.5 font-mono text-[11px] text-[#78716C] tabular-nums">
              In {formatCompactNumber(telemetry?.totals.inputTokens ?? 0)} · Out{' '}
              {formatCompactNumber(telemetry?.totals.outputTokens ?? 0)}
            </p>
          </div>
          <div className="mt-3.5 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-400"
              style={{ width: (telemetry?.totals.totalTokens ?? 0) > 0 ? '86%' : '10%' }}
            />
          </div>
        </div>

        {/* Card 3: Avg Latency */}
        <div className={`${CARD_CLASS} flex flex-col justify-between p-4`}>
          <div className="flex items-start justify-between gap-3">
            <span className="text-[12px] font-medium text-[#A8A29E]">Avg Latency</span>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-500/20 bg-amber-500/10 text-amber-400">
              <Zap className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-3">
            <p className="font-display text-[26px] font-bold leading-none tracking-[-0.03em] text-amber-300 tabular-nums">
              {formatLatencyMs(avgLatency)}
            </p>
            <p className="mt-1.5 font-mono text-[11px] text-[#78716C] tabular-nums">
              Edge probe: {formatLatencyMs(probeLatencyMs)}
            </p>
          </div>
          <div className="mt-3.5 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-500 to-yellow-300"
              style={{ width: `${computeLatencyBarWidth(avgLatency, 2500)}%` }}
            />
          </div>
        </div>

        {/* Card 4: Cache Hit Rate */}
        <div className={`${CARD_CLASS} flex flex-col justify-between p-4`}>
          <div className="flex items-start justify-between gap-3">
            <span className="text-[12px] font-medium text-[#A8A29E]">Cache Savings</span>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-emerald-500/20 bg-emerald-500/10 text-emerald-400">
              <Database className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-3">
            <p className="font-display text-[26px] font-bold leading-none tracking-[-0.03em] text-emerald-400 tabular-nums">
              {cacheRate}%
            </p>
            <p className="mt-1.5 font-mono text-[11px] text-[#78716C] tabular-nums">
              {cacheHits} cached · {liveAiCalls} live AI
            </p>
          </div>
          <div className="mt-3.5 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-lime-300 transition-all"
              style={{ width: `${Math.max(4, cacheRate)}%` }}
            />
          </div>
        </div>

        {/* Card 5: Students */}
        <div className={`${CARD_CLASS} flex flex-col justify-between p-4`}>
          <div className="flex items-start justify-between gap-3">
            <span className="text-[12px] font-medium text-[#A8A29E]">Students</span>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-sky-500/20 bg-sky-500/10 text-sky-400">
              <Users className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-3">
            <p className="font-display text-[26px] font-bold leading-none tracking-[-0.03em] text-[#F6F3EE] tabular-nums">
              {usersCount}
            </p>
            <p className="mt-1.5 font-mono text-[11px] text-[#78716C] tabular-nums">
              {activeUsersCount} active · {todayUsedAllUsers} today
            </p>
          </div>
          <div className="mt-3.5 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-300"
              style={{ width: `${Math.max(8, activeRatio)}%` }}
            />
          </div>
        </div>

        {/* Card 6: Library Index */}
        <div className={`${CARD_CLASS} flex flex-col justify-between p-4`}>
          <div className="flex items-start justify-between gap-3">
            <span className="text-[12px] font-medium text-[#A8A29E]">Library Index</span>
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-rose-500/20 bg-rose-500/10 text-rose-400">
              <Layers className="h-3.5 w-3.5" />
            </span>
          </div>
          <div className="mt-3">
            <p className="font-display text-[26px] font-bold leading-none tracking-[-0.03em] text-[#F6F3EE] tabular-nums">
              {sharedCacheCount}
              <span className="ml-1 text-sm font-medium text-[#78716C]">/ {savedLessonsCount}</span>
            </p>
            <p className="mt-1.5 font-mono text-[11px] text-[#78716C] tabular-nums">
              {catalogCount} featured · {totalLessonsAllUsers} total
            </p>
          </div>
          <div className="mt-3.5 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-rose-500 to-orange-400"
              style={{ width: sharedCacheCount > 0 ? '70%' : '10%' }}
            />
          </div>
        </div>
      </div>

      {/* Row 2: 7-Day Grouped Bar Chart (8 col) + Cache Efficiency Ring (4 col) */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section className={`${CARD_CLASS} p-5 xl:col-span-8`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-[15px] font-bold tracking-tight text-[#F6F3EE]">
                7-Day Traffic &amp; Cache Savings
              </h2>
              <p className="mt-0.5 text-xs text-[#A8A29E]">
                Zero-cost cached lesson deliveries compared against live Gemini API generations
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-[#A8A29E]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[3px] bg-gradient-to-t from-emerald-600 to-emerald-400" />
                Cache Hit ($0)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[3px] bg-gradient-to-t from-rose-600 to-rose-400" />
                Live AI Call
              </span>
            </div>
          </div>

          <div className="relative mt-5 rounded-xl border border-white/[0.06] bg-[#100F0E] px-4 pt-5 pb-4">
            {dailySeries.length > 0 ? (
              <div className="flex flex-col">
                {/* Hover detail bar */}
                <div className="mb-3 flex h-5 items-center justify-between font-mono text-[11px]">
                  {hoveredDay ? (
                    <div className="flex flex-wrap items-center gap-3 text-[#E7E5E4]">
                      <span className="font-semibold text-[#F6F3EE]">{hoveredDay.label}</span>
                      <span className="text-emerald-400">{hoveredDay.cacheHits} cached</span>
                      <span className="text-rose-400">{hoveredDay.liveCalls} live AI</span>
                      <span className="text-[#78716C]">
                        Total {hoveredDay.total} ·{' '}
                        {hoveredDay.total > 0
                          ? `${Math.round((hoveredDay.cacheHits / hoveredDay.total) * 100)}% saved`
                          : '0%'}
                      </span>
                    </div>
                  ) : (
                    <span className="text-[#78716C]">
                      Hover any day column to inspect cache hit breakdown
                    </span>
                  )}
                  <span className="hidden text-[#78716C] sm:inline">
                    Window: {dailySeries[0]?.label} – {dailySeries[dailySeries.length - 1]?.label}
                  </span>
                </div>

                {/* Bar Plot Area */}
                <div className="relative flex h-48 gap-3">
                  {/* Y-axis ticks */}
                  <div className="flex w-6 shrink-0 flex-col justify-between pb-6 text-right font-mono text-[10px] text-[#78716C] tabular-nums">
                    {yTicks.map((t, idx) => (
                      <span key={idx}>{t}</span>
                    ))}
                  </div>

                  {/* Columns + Gridlines */}
                  <div className="relative flex-1">
                    {/* Horizontal gridlines */}
                    <div className="pointer-events-none absolute inset-x-0 top-0 bottom-6 flex flex-col justify-between">
                      {yTicks.map((_, idx) => (
                        <div
                          key={idx}
                          className={`w-full border-t ${
                            idx === yTicks.length - 1
                              ? 'border-white/[0.12]'
                              : 'border-dashed border-white/[0.06]'
                          }`}
                        />
                      ))}
                    </div>

                    {/* 7 Contiguous Day Columns */}
                    <div className="relative z-10 grid h-full grid-cols-7 gap-2 sm:gap-3">
                      {dailySeries.map((day, idx) => {
                        const cachePct =
                          chartCeiling > 0 ? (day.cacheHits / chartCeiling) * 100 : 0;
                        const livePct =
                          chartCeiling > 0 ? (day.liveCalls / chartCeiling) * 100 : 0;
                        const isHovered = hoveredBarIdx === idx;
                        return (
                          <button
                            key={day.dayKey}
                            type="button"
                            onMouseEnter={() => setHoveredBarIdx(idx)}
                            onMouseLeave={() => setHoveredBarIdx(null)}
                            onFocus={() => setHoveredBarIdx(idx)}
                            onBlur={() => setHoveredBarIdx(null)}
                            className={`group flex h-full flex-col items-center justify-end rounded-lg px-1 pt-1 transition-colors focus:outline-none ${
                              isHovered ? 'bg-white/[0.04]' : 'hover:bg-white/[0.025]'
                            }`}
                          >
                            <div className="flex w-full flex-1 items-end justify-center gap-1 sm:gap-1.5">
                              {/* Cache bar */}
                              <div
                                className={`w-3 sm:w-4 rounded-t-[5px] transition-all duration-300 ${
                                  day.cacheHits > 0
                                    ? 'bg-gradient-to-t from-emerald-600/90 to-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.22)]'
                                    : 'bg-white/[0.04]'
                                }`}
                                style={{
                                  height: day.cacheHits > 0 ? `${Math.max(8, cachePct)}%` : '3px',
                                }}
                              />
                              {/* Live AI bar */}
                              <div
                                className={`w-3 sm:w-4 rounded-t-[5px] transition-all duration-300 ${
                                  day.liveCalls > 0
                                    ? 'bg-gradient-to-t from-rose-600/90 to-rose-400 shadow-[0_0_12px_rgba(244,63,94,0.22)]'
                                    : 'bg-white/[0.04]'
                                }`}
                                style={{
                                  height: day.liveCalls > 0 ? `${Math.max(8, livePct)}%` : '3px',
                                }}
                              />
                            </div>
                            <span
                              className={`mt-2 h-4 font-mono text-[10.5px] tabular-nums transition-colors ${
                                isHovered
                                  ? 'font-semibold text-[#F6F3EE]'
                                  : day.total > 0
                                    ? 'text-[#D6D3D1]'
                                    : 'text-[#78716C]'
                              }`}
                            >
                              {day.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex h-56 items-center justify-center text-center text-xs text-[#78716C]">
                Daily traffic bars appear as soon as students generate or open lessons.
              </div>
            )}
          </div>
        </section>

        {/* Cache Efficiency Ring & Feature Split */}
        <section className={`${CARD_CLASS} flex flex-col justify-between p-5 xl:col-span-4`}>
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-[15px] font-bold tracking-tight text-[#F6F3EE]">
                Cache Efficiency &amp; Mix
              </h2>
              <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-500/20 bg-emerald-500/10 text-emerald-400">
                <Gauge className="h-3.5 w-3.5" />
              </span>
            </div>

            <div className="mt-5 flex items-center gap-5">
              <div className="relative shrink-0">
                <svg width={ringSize} height={ringSize} className="-rotate-90">
                  <defs>
                    <linearGradient id="richCacheRing" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#10B981" />
                      <stop offset="100%" stopColor="#34D399" />
                    </linearGradient>
                  </defs>
                  <circle
                    cx={ringSize / 2}
                    cy={ringSize / 2}
                    r={ringRadius}
                    fill="none"
                    stroke="rgba(255,255,255,0.06)"
                    strokeWidth={ringStroke}
                  />
                  <circle
                    cx={ringSize / 2}
                    cy={ringSize / 2}
                    r={ringRadius}
                    fill="none"
                    stroke="url(#richCacheRing)"
                    strokeWidth={ringStroke}
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    className="transition-all duration-700"
                    style={{ filter: 'drop-shadow(0 0 8px rgba(16,185,129,0.28))' }}
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-display text-2xl font-bold tracking-tight text-[#F6F3EE] tabular-nums">
                    {cacheRate}%
                  </span>
                  <span className="text-[11px] font-medium text-[#78716C]">Saved</span>
                </div>
              </div>

              <div className="min-w-0 flex-1 space-y-2.5 text-xs">
                <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
                  <span className="text-[#A8A29E]">Cache Hits</span>
                  <span className="font-mono font-semibold text-emerald-400 tabular-nums">
                    {cacheHits}
                  </span>
                </div>
                <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
                  <span className="text-[#A8A29E]">Live AI Calls</span>
                  <span className="font-mono font-semibold text-rose-400 tabular-nums">
                    {liveAiCalls}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#A8A29E]">Indexed Topics</span>
                  <span className="font-mono font-semibold text-[#F6F3EE] tabular-nums">
                    {sharedCacheCount}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 space-y-3 border-t border-white/[0.07] pt-4">
            <p className="text-[11.5px] font-semibold text-[#D6D3D1]">Requests by Feature</p>
            <div className="space-y-2.5">
              {featureBreakdown.map((item) => (
                <div key={item.key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#A8A29E]">{item.labelEn}</span>
                    <span className="font-mono text-[11px] text-[#D6D3D1] tabular-nums">
                      {item.count} <span className="text-[#78716C]">({item.sharePct}%)</span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-400"
                      style={{ width: `${Math.max(item.count > 0 ? 6 : 0, item.sharePct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>

      {/* Row 3: Per-Model Routing, Keys & Latency Matrix */}
      <section className={`${CARD_CLASS} overflow-hidden`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-5 py-4">
          <div>
            <h2 className="font-display text-[15px] font-bold tracking-tight text-[#F6F3EE]">
              Model Routing &amp; Key Pool Matrix
            </h2>
            <p className="mt-0.5 text-xs text-[#A8A29E]">
              Live health, per-key readiness slots, token throughput, and average latency across all engines
            </p>
          </div>
          <span className="font-mono text-xs font-medium text-[#A8A29E] tabular-nums">
            {models.length + 1} engines
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/[0.06] bg-[#121110] text-[11.5px] font-medium text-[#A8A29E]">
              <tr>
                <th className="px-5 py-3">Model &amp; Role</th>
                <th className="px-5 py-3">Status &amp; Key Slots</th>
                <th className="px-5 py-3 text-right">Requests</th>
                <th className="px-5 py-3 text-right">Tokens (In / Out)</th>
                <th className="px-5 py-3 text-right">Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {models.map((m) => {
                const latPct = computeLatencyBarWidth(m.avgLatencyMs, 2500);
                return (
                  <tr key={m.model} className="transition-colors hover:bg-white/[0.025]">
                    <td className="px-5 py-3.5">
                      <p className="font-mono text-[12.5px] font-semibold text-[#F6F3EE]">
                        {m.model}
                      </p>
                      <p className="mt-0.5 text-[11.5px] text-[#A8A29E]">{m.role}</p>
                    </td>
                    <td className="px-5 py-3.5">
                      <ModelStateLabel state={m.state} />
                      <div className="mt-1.5 flex items-center gap-2.5">
                        {m.model === 'standard-mp3' ? (
                          <span className="font-mono text-[11px] text-emerald-400">
                            Free MP3 edge stream
                          </span>
                        ) : (
                          <>
                            <KeySlotPips ready={m.readyKeys} total={m.totalKeys} state={m.state} />
                            <span className="font-mono text-[11px] text-[#78716C] tabular-nums">
                              {m.readyKeys}/{m.totalKeys}
                            </span>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums">
                      <p className="text-[12.5px] font-semibold text-[#F6F3EE]">{m.requests}</p>
                      <p className="mt-0.5 text-[11px] text-[#78716C]">
                        <span className="text-emerald-400">{m.successes} ok</span> ·{' '}
                        <span className={m.failures > 0 ? 'text-rose-400' : 'text-[#78716C]'}>
                          {m.failures} err
                        </span>
                      </p>
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums">
                      <p className="text-[12.5px] font-semibold text-violet-300">
                        {formatCompactNumber(m.totalTokens)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#78716C]">
                        {formatCompactNumber(m.inputTokens)} / {formatCompactNumber(m.outputTokens)}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono tabular-nums">
                      <p className="text-[12.5px] font-semibold text-amber-300">
                        {formatLatencyMs(m.avgLatencyMs)}
                      </p>
                      <div className="mt-1.5 ml-auto flex items-center justify-end gap-2">
                        <div className="h-1 w-16 overflow-hidden rounded-full bg-white/[0.07]">
                          <div
                            className="h-full rounded-full bg-amber-400"
                            style={{ width: `${latPct}%` }}
                          />
                        </div>
                        <span className="text-[10.5px] text-[#78716C]">
                          {formatLatencyMs(m.lastLatencyMs)}
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}

              <tr className="bg-emerald-500/[0.04]">
                <td className="px-5 py-3.5">
                  <p className="font-mono text-[12.5px] font-semibold text-emerald-300">
                    firebase-shared-cache
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-[#A8A29E]">
                    Global Curriculum Cache · Zero API Quota Cost
                  </p>
                </td>
                <td className="px-5 py-3.5">
                  <ModelStateLabel state="active" />
                  <p className="mt-1 font-mono text-[11px] text-[#78716C] tabular-nums">
                    {sharedCacheCount} lessons indexed
                  </p>
                </td>
                <td className="px-5 py-3.5 text-right font-mono tabular-nums">
                  <p className="text-[12.5px] font-semibold text-emerald-300">{cacheHits}</p>
                  <p className="mt-0.5 text-[11px] text-[#78716C]">{cacheRate}% hit rate</p>
                </td>
                <td className="px-5 py-3.5 text-right font-mono tabular-nums">
                  <p className="text-[12.5px] font-semibold text-emerald-300">0</p>
                  <p className="mt-0.5 text-[11px] text-[#78716C]">$0 saved</p>
                </td>
                <td className="px-5 py-3.5 text-right font-mono tabular-nums">
                  <p className="text-[12.5px] font-semibold text-emerald-300">&lt; 5 ms</p>
                  <p className="mt-0.5 text-[11px] text-[#78716C]">edge read</p>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Row 4: Endpoint Waterfall + Pool Health + Live Executions */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className={`${CARD_CLASS} p-5`}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-[15px] font-bold tracking-tight text-[#F6F3EE]">
              Endpoint Latency
            </h2>
            <span className="font-mono text-[11px] text-[#78716C]">avg ms</span>
          </div>
          <div className="mt-4 space-y-3">
            {endpoints.map((ep) => {
              const barPct = computeLatencyBarWidth(ep.avgLatencyMs, maxEndpointLatency);
              return (
                <div key={ep.endpoint} className="space-y-1.5">
                  <div className="flex items-center justify-between font-mono text-[11.5px]">
                    <span className="truncate text-[#E7E5E4]">{ep.endpoint}</span>
                    <span className="shrink-0 text-amber-300 tabular-nums">
                      {formatLatencyMs(ep.avgLatencyMs)}{' '}
                      <span className="text-[#78716C]">({ep.calls})</span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-amber-500 to-rose-400"
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
            <div className="space-y-1.5 border-t border-white/[0.07] pt-3">
              <div className="flex items-center justify-between font-mono text-[11.5px]">
                <span className="text-[#E7E5E4]">/api/health (probe)</span>
                <span className="text-emerald-400 tabular-nums">
                  {formatLatencyMs(probeLatencyMs)}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-300"
                  style={{
                    width: `${computeLatencyBarWidth(probeLatencyMs, maxEndpointLatency)}%`,
                  }}
                />
              </div>
            </div>
          </div>
        </section>

        <section className={`${CARD_CLASS} p-5`}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-[15px] font-bold tracking-tight text-[#F6F3EE]">
              System Health
            </h2>
            {keyPoolReady > 0 && !maintenanceMode ? (
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
            ) : (
              <ShieldAlert className="h-4 w-4 text-amber-400" />
            )}
          </div>
          <div className="mt-4 space-y-3 text-xs">
            <div
              className={`rounded-xl border px-3.5 py-3 ${
                keyPoolReady > 0
                  ? 'border-emerald-500/25 bg-emerald-500/[0.08] text-emerald-200'
                  : 'border-rose-500/35 bg-rose-500/[0.08] text-rose-200'
              }`}
            >
              <p className="font-semibold">
                {keyPoolReady > 0
                  ? `${keyPoolReady} server API keys active & rotating`
                  : 'No active GEMINI_API_KEYS mounted'}
              </p>
              <p className="mt-1 font-mono text-[11px] opacity-80">
                {keyPoolReady > 0
                  ? `Bindings: ${(serverEngine.envKeyNames || []).join(', ') || 'GEMINI_API_KEY'}`
                  : 'Mount GEMINI_API_KEYS in Cloudflare Pages/Workers secrets and redeploy.'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-white/[0.06] bg-[#100F0E] px-3 py-2.5">
                <span className="text-[11px] text-[#78716C]">Voice Engine</span>
                <p className="mt-0.5 text-xs font-semibold text-[#F6F3EE]">
                  {voiceMode === 'hd'
                    ? 'HD Gemini + MP3'
                    : voiceMode === 'standard'
                      ? 'Fast MP3 Only'
                      : 'Disabled'}
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-[#100F0E] px-3 py-2.5">
                <span className="text-[11px] text-[#78716C]">Safe Filter</span>
                <p
                  className={`mt-0.5 text-xs font-semibold ${
                    safeFilterEnabled ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {safeFilterEnabled ? 'Enforced' : 'Disabled'}
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-[#100F0E] px-3 py-2.5">
                <span className="text-[11px] text-[#78716C]">Runtime</span>
                <p className="mt-0.5 truncate text-xs font-semibold text-[#F6F3EE]">
                  {serverEngine.runtime === 'cloudflare-workers'
                    ? 'Cloudflare Workers'
                    : serverEngine.runtime === 'cloudflare-pages'
                      ? 'Cloudflare Pages'
                      : 'Node Express'}
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-[#100F0E] px-3 py-2.5">
                <span className="text-[11px] text-[#78716C]">Maintenance</span>
                <p
                  className={`mt-0.5 text-xs font-semibold ${
                    maintenanceMode ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  {maintenanceMode ? 'Active' : 'Off'}
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className={`${CARD_CLASS} p-5`}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-display text-[15px] font-bold tracking-tight text-[#F6F3EE]">
              <Activity className="h-4 w-4 text-rose-400" />
              Recent Executions
            </h2>
            <span className="font-mono text-[11px] text-[#78716C] tabular-nums">
              {recentEvents.length} events
            </span>
          </div>
          <div className="mt-3.5 max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
            {recentEvents.map((ev, idx) => (
              <div
                key={`${ev.ts}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#100F0E] px-3 py-2 font-mono text-[11px]"
              >
                <div className="min-w-0 flex-1">
                  <span className="font-semibold text-[#F6F3EE]">{ev.model}</span>
                  <span className="ml-2 text-[#78716C]">{ev.endpoint.replace('/api/', '')}</span>
                </div>
                <div className="flex shrink-0 items-center gap-2.5 tabular-nums">
                  <span className="text-violet-300">{formatCompactNumber(ev.tokens)} tok</span>
                  <span className="text-amber-300">{ev.latencyMs}ms</span>
                  <span
                    className={
                      ev.ok ? 'font-semibold text-emerald-400' : 'font-semibold text-rose-400'
                    }
                  >
                    {ev.ok ? 'OK' : 'ERR'}
                  </span>
                </div>
              </div>
            ))}
            {recentEvents.length === 0 && (
              <div className="flex h-44 items-center justify-center rounded-xl border border-dashed border-white/[0.1] bg-[#100F0E] px-4 text-center text-xs text-[#78716C]">
                Live token usage and latency events appear here as students invoke AI models on this instance.
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
