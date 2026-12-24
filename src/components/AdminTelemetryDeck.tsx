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

function ModelStateBadge({
  state,
}: {
  state: 'active' | 'ready' | 'cooldown' | 'offline';
}) {
  const styles: Record<typeof state, { label: string; cls: string }> = {
    active: { label: 'ACTIVE', cls: 'text-emerald-400' },
    ready: { label: 'CONNECTED', cls: 'text-sky-400' },
    cooldown: { label: 'COOLDOWN', cls: 'text-amber-400' },
    offline: { label: 'OFFLINE', cls: 'text-rose-400' },
  };
  const cfg = styles[state];
  return (
    <span className={`font-mono text-[10.5px] font-bold tracking-wider ${cfg.cls}`}>
      {cfg.label}
    </span>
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
  const maxEndpointLatency = Math.max(
    1200,
    probeLatencyMs ?? 0,
    ...endpoints.map((e) => e.avgLatencyMs ?? 0)
  );

  // SVG area chart geometry
  const chartW = 520;
  const chartH = 160;
  const padL = 32;
  const padR = 16;
  const padT = 16;
  const padB = 24;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const toPoints = (vals: number[]) =>
    vals.map((v, idx) => {
      const x =
        vals.length <= 1 ? padL + plotW / 2 : padL + (idx / (vals.length - 1)) * plotW;
      const y = padT + plotH - (v / maxTrafficY) * plotH;
      return { x, y };
    });

  const toSmoothPath = (vals: number[]) => {
    const pts = toPoints(vals);
    if (pts.length === 0) return '';
    if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const cx = (prev.x + curr.x) / 2;
      d += ` C ${cx.toFixed(1)} ${prev.y.toFixed(1)}, ${cx.toFixed(1)} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
    }
    return d;
  };

  const toAreaPath = (vals: number[]) => {
    const pts = toPoints(vals);
    if (pts.length === 0) return '';
    const base = padT + plotH;
    const curve = toSmoothPath(vals);
    return `${curve} L ${pts[pts.length - 1].x.toFixed(1)} ${base.toFixed(1)} L ${pts[0].x.toFixed(1)} ${base.toFixed(1)} Z`;
  };

  const cacheVals = dailySeries.map((d) => d.cacheHits);
  const liveVals = dailySeries.map((d) => d.liveCalls);
  const keyPoolReady = serverEngine.keyPoolSize;
  const activeRatio =
    usersCount > 0 ? Math.round((activeUsersCount / usersCount) * 100) : 0;
  const keyRatio =
    keyPoolReady > 0
      ? Math.min(100, Math.round((poolSummary.readyKeysMax / keyPoolReady) * 100))
      : 0;

  // Cache Efficiency Donut Ring geometry
  const ringSize = 112;
  const ringStroke = 10;
  const ringRadius = (ringSize - ringStroke) / 2;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - cacheRate / 100);

  const avgLatency = telemetry?.totals.avgLatencyMs ?? probeLatencyMs;

  return (
    <div className="space-y-4">
      {/* Row 1: Executive 6-Metric KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <div className="rounded-xl border border-[#1E293B] bg-[#0F1623] p-4 transition-colors hover:border-[#2C3B54]">
          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-400">
            <span>API Key Pool</span>
            <KeyRound className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-slate-50 tabular-nums">
            {poolSummary.readyKeysMax}
            <span className="ml-1 text-sm font-normal text-slate-500">/{keyPoolReady}</span>
          </p>
          <p className="mt-1 truncate font-mono text-[11px] text-slate-400">
            {serverEngine.envKeyNames?.length
              ? serverEngine.envKeyNames.join(', ')
              : '0 secrets mounted'}
          </p>
          <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-[#1B2638]">
            <div
              className={`h-full rounded-full transition-all ${
                keyPoolReady > 0 ? 'bg-sky-400' : 'bg-rose-500'
              }`}
              style={{ width: keyPoolReady > 0 ? `${Math.max(10, keyRatio)}%` : '6%' }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-[#1E293B] bg-[#0F1623] p-4 transition-colors hover:border-[#2C3B54]">
          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-400">
            <span>Token Throughput</span>
            <Cpu className="h-3.5 w-3.5 text-violet-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-slate-50 tabular-nums">
            {formatCompactNumber(telemetry?.totals.totalTokens ?? 0)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
            In {formatCompactNumber(telemetry?.totals.inputTokens ?? 0)} · Out{' '}
            {formatCompactNumber(telemetry?.totals.outputTokens ?? 0)}
          </p>
          <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-[#1B2638]">
            <div
              className="h-full rounded-full bg-violet-400"
              style={{ width: (telemetry?.totals.totalTokens ?? 0) > 0 ? '88%' : '8%' }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-[#1E293B] bg-[#0F1623] p-4 transition-colors hover:border-[#2C3B54]">
          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-400">
            <span>Avg Latency</span>
            <Zap className="h-3.5 w-3.5 text-amber-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-amber-300 tabular-nums">
            {formatLatencyMs(avgLatency)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
            Probe RTT: {formatLatencyMs(probeLatencyMs)}
          </p>
          <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-[#1B2638]">
            <div
              className="h-full rounded-full bg-amber-400"
              style={{ width: `${computeLatencyBarWidth(avgLatency, 2500)}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-[#1E293B] bg-[#0F1623] p-4 transition-colors hover:border-[#2C3B54]">
          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-400">
            <span>Cache Hit Rate</span>
            <Database className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-emerald-400 tabular-nums">
            {cacheRate}%
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
            {cacheHits} cached · {liveAiCalls} live AI
          </p>
          <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-[#1B2638]">
            <div
              className="h-full rounded-full bg-emerald-400 transition-all"
              style={{ width: `${Math.max(4, cacheRate)}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-[#1E293B] bg-[#0F1623] p-4 transition-colors hover:border-[#2C3B54]">
          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-400">
            <span>Students</span>
            <Users className="h-3.5 w-3.5 text-cyan-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-slate-50 tabular-nums">
            {usersCount}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
            {activeUsersCount} active · {todayUsedAllUsers} today
          </p>
          <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-[#1B2638]">
            <div
              className="h-full rounded-full bg-cyan-400"
              style={{ width: `${Math.max(4, activeRatio)}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-[#1E293B] bg-[#0F1623] p-4 transition-colors hover:border-[#2C3B54]">
          <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-400">
            <span>Library Index</span>
            <Layers className="h-3.5 w-3.5 text-rose-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-slate-50 tabular-nums">
            {sharedCacheCount}
            <span className="ml-1 text-sm font-normal text-slate-500">/{savedLessonsCount}</span>
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
            {catalogCount} featured · {totalLessonsAllUsers} total
          </p>
          <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-[#1B2638]">
            <div
              className="h-full rounded-full bg-rose-400"
              style={{ width: sharedCacheCount > 0 ? '72%' : '10%' }}
            />
          </div>
        </div>
      </div>

      {/* Row 2: 7-Day Traffic Area Chart (8 col) + Cache Efficiency Ring & Split (4 col) */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section className="rounded-xl border border-[#1E293B] bg-[#0F1623] p-5 xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-100">
                7-Day Traffic &amp; Cache Savings
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Comparison of zero-cost cached deliveries against live Gemini API generations
              </p>
            </div>
            <div className="flex items-center gap-4 font-mono text-[11px] text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" />
                Cache Hit ($0)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-sky-400" />
                Live AI Call
              </span>
            </div>
          </div>

          <div className="mt-4 rounded-lg border border-[#1B2638] bg-[#090E18] p-3">
            {dailySeries.length > 0 ? (
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="h-44 w-full overflow-visible"
                role="img"
                aria-label="7-day traffic and cache savings chart"
              >
                <defs>
                  <linearGradient id="opsCacheGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#10B981" stopOpacity="0.38" />
                    <stop offset="100%" stopColor="#10B981" stopOpacity="0.01" />
                  </linearGradient>
                  <linearGradient id="opsLiveGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.32" />
                    <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.01" />
                  </linearGradient>
                </defs>
                {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                  const y = padT + plotH - frac * plotH;
                  const val = Math.round(frac * maxTrafficY);
                  return (
                    <g key={frac}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={chartW - padR}
                        y2={y}
                        stroke="#1E293B"
                        strokeDasharray={frac === 0 ? undefined : '3 4'}
                      />
                      <text
                        x={padL - 8}
                        y={y + 3}
                        textAnchor="end"
                        className="fill-slate-500 font-mono text-[9.5px]"
                      >
                        {val}
                      </text>
                    </g>
                  );
                })}
                <path d={toAreaPath(cacheVals)} fill="url(#opsCacheGrad)" />
                <path d={toAreaPath(liveVals)} fill="url(#opsLiveGrad)" />
                {dailySeries.length > 1 && (
                  <>
                    <path
                      fill="none"
                      stroke="#10B981"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      d={toSmoothPath(cacheVals)}
                    />
                    <path
                      fill="none"
                      stroke="#38BDF8"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      d={toSmoothPath(liveVals)}
                    />
                  </>
                )}
                {dailySeries.map((pt, idx) => {
                  const x =
                    dailySeries.length <= 1
                      ? padL + plotW / 2
                      : padL + (idx / (dailySeries.length - 1)) * plotW;
                  const yCache = padT + plotH - (pt.cacheHits / maxTrafficY) * plotH;
                  const yLive = padT + plotH - (pt.liveCalls / maxTrafficY) * plotH;
                  return (
                    <g key={pt.dayKey}>
                      <circle cx={x} cy={yCache} r="3.2" fill="#10B981" stroke="#090E18" strokeWidth="1.5" />
                      <circle cx={x} cy={yLive} r="3.2" fill="#38BDF8" stroke="#090E18" strokeWidth="1.5" />
                      <text
                        x={x}
                        y={chartH - 5}
                        textAnchor="middle"
                        className="fill-slate-400 font-mono text-[10px]"
                      >
                        {pt.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            ) : (
              <div className="flex h-44 items-center justify-center font-mono text-xs text-slate-500">
                Daily traffic curves appear once students start generating lessons
              </div>
            )}
          </div>
        </section>

        <section className="flex flex-col justify-between rounded-xl border border-[#1E293B] bg-[#0F1623] p-5 xl:col-span-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-slate-100">
                Cache Efficiency &amp; Mix
              </h2>
              <Gauge className="h-4 w-4 text-emerald-400" />
            </div>

            <div className="mt-4 flex items-center gap-5">
              <div className="relative shrink-0">
                <svg width={ringSize} height={ringSize} className="-rotate-90">
                  <circle
                    cx={ringSize / 2}
                    cy={ringSize / 2}
                    r={ringRadius}
                    fill="none"
                    stroke="#1B2638"
                    strokeWidth={ringStroke}
                  />
                  <circle
                    cx={ringSize / 2}
                    cy={ringSize / 2}
                    r={ringRadius}
                    fill="none"
                    stroke="#10B981"
                    strokeWidth={ringStroke}
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    className="transition-all duration-500"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-mono text-xl font-bold text-slate-50 tabular-nums">
                    {cacheRate}%
                  </span>
                  <span className="font-mono text-[9.5px] uppercase tracking-wider text-slate-400">
                    Saved
                  </span>
                </div>
              </div>

              <div className="min-w-0 flex-1 space-y-2 font-mono text-xs">
                <div className="flex items-center justify-between border-b border-[#1B2638] pb-1.5">
                  <span className="text-slate-400">Cache Hits</span>
                  <span className="font-bold text-emerald-400 tabular-nums">{cacheHits}</span>
                </div>
                <div className="flex items-center justify-between border-b border-[#1B2638] pb-1.5">
                  <span className="text-slate-400">Live AI Calls</span>
                  <span className="font-bold text-sky-400 tabular-nums">{liveAiCalls}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Indexed Lessons</span>
                  <span className="font-bold text-slate-100 tabular-nums">{sharedCacheCount}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-5 space-y-2.5 border-t border-[#1B2638] pt-4">
            <p className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
              Requests by Feature
            </p>
            {featureBreakdown.map((item) => (
              <div key={item.key} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">{item.labelEn}</span>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {item.count} · {item.sharePct}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1B2638]">
                  <div
                    className="h-full rounded-full bg-sky-400/85"
                    style={{ width: `${Math.max(item.count > 0 ? 6 : 0, item.sharePct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Row 3: Per-Model Routing, Tokens & Latency Matrix */}
      <section className="overflow-hidden rounded-xl border border-[#1E293B] bg-[#0F1623]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E293B] px-5 py-3.5">
          <div>
            <h2 className="font-display text-sm font-bold text-slate-100">
              Per-Model Routing, Tokens &amp; Latency Matrix
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Isolated telemetry per engine — key pool readiness, call outcomes, token usage, and response time
            </p>
          </div>
          <span className="font-mono text-[11px] font-semibold text-slate-400 tabular-nums">
            {models.length + 1} ENGINES
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0B111E] font-mono text-[10.5px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-5 py-2.5">Model &amp; Role</th>
                <th className="px-5 py-2.5">Pool Status</th>
                <th className="px-5 py-2.5 text-right">Requests</th>
                <th className="px-5 py-2.5 text-right">Tokens (In / Out)</th>
                <th className="px-5 py-2.5 text-right">Avg / Last Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1B2638]">
              {models.map((m) => {
                const pctReady = m.totalKeys > 0 ? Math.round((m.readyKeys / m.totalKeys) * 100) : 0;
                const latPct = computeLatencyBarWidth(m.avgLatencyMs, 2500);
                return (
                  <tr key={m.model} className="transition-colors hover:bg-[#141E30]">
                    <td className="px-5 py-3">
                      <p className="font-mono text-xs font-bold text-slate-100">{m.model}</p>
                      <p className="mt-0.5 text-[11px] text-slate-400">{m.role}</p>
                    </td>
                    <td className="px-5 py-3">
                      <ModelStateBadge state={m.state} />
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[#1B2638]">
                          <div
                            className={`h-full rounded-full ${
                              m.state === 'offline'
                                ? 'bg-rose-500'
                                : m.state === 'cooldown'
                                  ? 'bg-amber-400'
                                  : 'bg-emerald-400'
                            }`}
                            style={{ width: `${m.model === 'standard-mp3' ? 100 : pctReady}%` }}
                          />
                        </div>
                        <span className="font-mono text-[10.5px] text-slate-400 tabular-nums">
                          {m.model === 'standard-mp3' ? 'Free Tier' : `${m.readyKeys}/${m.totalKeys} keys`}
                        </span>
                      </div>
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums">
                      <p className="font-semibold text-slate-100">{m.requests}</p>
                      <p className="text-[10.5px] text-slate-400">
                        <span className="text-emerald-400">{m.successes} ok</span> ·{' '}
                        <span className={m.failures > 0 ? 'text-rose-400' : 'text-slate-500'}>
                          {m.failures} err
                        </span>
                      </p>
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums">
                      <p className="font-semibold text-violet-300">
                        {formatCompactNumber(m.totalTokens)}
                      </p>
                      <p className="text-[10.5px] text-slate-400">
                        {formatCompactNumber(m.inputTokens)} / {formatCompactNumber(m.outputTokens)}
                      </p>
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums">
                      <p className="font-semibold text-sky-300">{formatLatencyMs(m.avgLatencyMs)}</p>
                      <div className="mt-1 ml-auto flex items-center justify-end gap-2">
                        <div className="h-1 w-16 overflow-hidden rounded-full bg-[#1B2638]">
                          <div
                            className="h-full rounded-full bg-sky-400"
                            style={{ width: `${latPct}%` }}
                          />
                        </div>
                        <span className="text-[10.5px] text-slate-400">
                          {formatLatencyMs(m.lastLatencyMs)}
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}

              <tr className="bg-[#0B141D]">
                <td className="px-5 py-3">
                  <p className="font-mono text-xs font-bold text-emerald-300">
                    firebase-shared-cache
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Global Curriculum Cache · Zero API Quota Cost
                  </p>
                </td>
                <td className="px-5 py-3">
                  <ModelStateBadge state="active" />
                  <p className="mt-1 font-mono text-[10.5px] text-slate-400 tabular-nums">
                    {sharedCacheCount} lessons indexed
                  </p>
                </td>
                <td className="px-5 py-3 text-right font-mono tabular-nums">
                  <p className="font-semibold text-emerald-300">{cacheHits}</p>
                  <p className="text-[10.5px] text-slate-400">{cacheRate}% hit rate</p>
                </td>
                <td className="px-5 py-3 text-right font-mono tabular-nums">
                  <p className="font-semibold text-emerald-300">0</p>
                  <p className="text-[10.5px] text-slate-400">$0 saved</p>
                </td>
                <td className="px-5 py-3 text-right font-mono tabular-nums">
                  <p className="font-semibold text-emerald-300">&lt; 5 ms</p>
                  <p className="text-[10.5px] text-slate-400">edge read</p>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Row 4: Endpoint Latency Waterfall + Config Diagnostics + Live Call Stream */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <section className="rounded-xl border border-[#1E293B] bg-[#0F1623] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-slate-100">
              Endpoint Latency Waterfall
            </h2>
            <span className="font-mono text-[10.5px] uppercase tracking-wider text-slate-400">
              avg ms
            </span>
          </div>
          <div className="mt-4 space-y-3">
            {endpoints.map((ep) => {
              const barPct = computeLatencyBarWidth(ep.avgLatencyMs, maxEndpointLatency);
              return (
                <div key={ep.endpoint} className="space-y-1">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="truncate text-slate-200">{ep.endpoint}</span>
                    <span className="shrink-0 text-sky-300 tabular-nums">
                      {formatLatencyMs(ep.avgLatencyMs)}{' '}
                      <span className="text-slate-500">({ep.calls})</span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1B2638]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-400"
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
            <div className="space-y-1 border-t border-[#1B2638] pt-3">
              <div className="flex items-center justify-between font-mono text-[11px]">
                <span className="text-slate-200">/api/health (Client Probe)</span>
                <span className="text-emerald-300 tabular-nums">
                  {formatLatencyMs(probeLatencyMs)}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1B2638]">
                <div
                  className="h-full rounded-full bg-emerald-400"
                  style={{
                    width: `${computeLatencyBarWidth(probeLatencyMs, maxEndpointLatency)}%`,
                  }}
                />
              </div>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-[#1E293B] bg-[#0F1623] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-slate-100">
              Pool &amp; Config Health
            </h2>
            {keyPoolReady > 0 && !maintenanceMode ? (
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
            ) : (
              <ShieldAlert className="h-4 w-4 text-amber-400" />
            )}
          </div>
          <div className="mt-4 space-y-3 text-xs">
            <div
              className={`rounded-lg border px-3.5 py-3 ${
                keyPoolReady > 0
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
              }`}
            >
              <p className="font-semibold">
                {keyPoolReady > 0
                  ? `${keyPoolReady} server API keys active & rotating`
                  : 'No active GEMINI_API_KEYS mounted in this deployment'}
              </p>
              <p className="mt-1 font-mono text-[11px] opacity-85">
                {keyPoolReady > 0
                  ? `Bindings: ${(serverEngine.envKeyNames || []).join(', ') || 'GEMINI_API_KEY'}`
                  : 'Configure GEMINI_API_KEYS in Cloudflare Pages/Workers secrets and redeploy.'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5 font-mono text-[11px]">
              <div className="rounded-lg border border-[#1B2638] bg-[#090E18] px-3 py-2.5">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">
                  Voice Engine
                </span>
                <p className="mt-1 font-semibold text-slate-100">
                  {voiceMode === 'hd'
                    ? 'HD Gemini + MP3'
                    : voiceMode === 'standard'
                      ? 'Fast MP3 Only'
                      : 'Disabled'}
                </p>
              </div>
              <div className="rounded-lg border border-[#1B2638] bg-[#090E18] px-3 py-2.5">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">
                  Safe Filter
                </span>
                <p
                  className={`mt-1 font-semibold ${
                    safeFilterEnabled ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {safeFilterEnabled ? 'Enforced' : 'Disabled'}
                </p>
              </div>
              <div className="rounded-lg border border-[#1B2638] bg-[#090E18] px-3 py-2.5">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">
                  Runtime
                </span>
                <p className="mt-1 truncate font-semibold text-slate-100">
                  {serverEngine.runtime === 'cloudflare-workers'
                    ? 'CF Workers'
                    : serverEngine.runtime === 'cloudflare-pages'
                      ? 'CF Pages'
                      : 'Node Express'}
                </p>
              </div>
              <div className="rounded-lg border border-[#1B2638] bg-[#090E18] px-3 py-2.5">
                <span className="text-[10px] uppercase tracking-wider text-slate-400">
                  Maintenance
                </span>
                <p
                  className={`mt-1 font-semibold ${
                    maintenanceMode ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  {maintenanceMode ? 'Active' : 'Off'}
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-[#1E293B] bg-[#0F1623] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 font-display text-sm font-bold text-slate-100">
              <Activity className="h-4 w-4 text-sky-400" />
              Recent Model Executions
            </h2>
            <span className="font-mono text-[10.5px] text-slate-400 tabular-nums">
              {recentEvents.length} events
            </span>
          </div>
          <div className="mt-3.5 max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
            {recentEvents.map((ev, idx) => (
              <div
                key={`${ev.ts}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-lg border border-[#1B2638] bg-[#090E18] px-3 py-2 font-mono text-[11px]"
              >
                <div className="min-w-0 flex-1">
                  <span className="font-semibold text-slate-100">{ev.model}</span>
                  <span className="ml-2 text-slate-500">{ev.endpoint.replace('/api/', '')}</span>
                </div>
                <div className="flex shrink-0 items-center gap-2.5 tabular-nums">
                  <span className="text-violet-300">{formatCompactNumber(ev.tokens)} tok</span>
                  <span className="text-sky-300">{ev.latencyMs}ms</span>
                  <span
                    className={
                      ev.ok ? 'font-bold text-emerald-400' : 'font-bold text-rose-400'
                    }
                  >
                    {ev.ok ? 'OK' : 'ERR'}
                  </span>
                </div>
              </div>
            ))}
            {recentEvents.length === 0 && (
              <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-[#1E293B] bg-[#090E18] px-4 text-center font-mono text-[11px] text-slate-500">
                Live token usage and latency events appear here as students invoke AI models on this instance.
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
