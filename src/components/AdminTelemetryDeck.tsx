import { Activity, AlertTriangle, CheckCircle2, Cpu, Database, KeyRound, Radio, RefreshCw, ShieldCheck, Users, Zap } from 'lucide-react';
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
  language: 'bn' | 'en';
  adminEmail: string;
  clockText: string;
  loading: boolean;
  autoRefresh: boolean;
  onToggleAutoRefresh: () => void;
  onRefresh: () => void;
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

function StateIndicator({
  state,
  language,
}: {
  state: 'active' | 'ready' | 'cooldown' | 'offline';
  language: 'bn' | 'en';
}) {
  if (state === 'active') {
    return (
      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-emerald-400">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
        {language === 'bn' ? 'সক্রিয়' : 'ACTIVE'}
      </span>
    );
  }
  if (state === 'ready') {
    return (
      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-sky-400">
        <span className="h-1.5 w-1.5 rounded-full bg-sky-400" aria-hidden="true" />
        {language === 'bn' ? 'কানেক্টেড' : 'CONNECTED'}
      </span>
    );
  }
  if (state === 'cooldown') {
    return (
      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-amber-400">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden="true" />
        {language === 'bn' ? 'কুলডাউন' : 'COOLDOWN'}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-rose-400">
      <span className="h-1.5 w-1.5 rounded-full bg-rose-400" aria-hidden="true" />
      {language === 'bn' ? 'কী নেই' : 'OFFLINE'}
    </span>
  );
}

export function AdminTelemetryDeck({
  language,
  adminEmail,
  clockText,
  loading,
  autoRefresh,
  onToggleAutoRefresh,
  onRefresh,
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

  const maxTrafficY = Math.max(4, ...dailySeries.map((d) => Math.max(d.liveCalls, d.cacheHits, d.total)));
  const maxEndpointLatency = Math.max(
    1200,
    probeLatencyMs ?? 0,
    ...endpoints.map((e) => e.avgLatencyMs ?? 0)
  );

  // Build SVG coordinates for the 7-day traffic & cache chart (480 x 145 viewBox)
  const chartW = 480;
  const chartH = 135;
  const padX = 28;
  const padY = 14;
  const plotW = chartW - padX * 2;
  const plotH = chartH - padY * 2;

  const toCoords = (vals: number[]) => {
    if (vals.length === 0) return '';
    return vals
      .map((v, idx) => {
        const x = vals.length === 1 ? padX + plotW / 2 : padX + (idx / (vals.length - 1)) * plotW;
        const y = padY + plotH - (v / maxTrafficY) * plotH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  const toAreaPath = (vals: number[]) => {
    if (vals.length === 0) return '';
    const pts = vals.map((v, idx) => {
      const x = vals.length === 1 ? padX + plotW / 2 : padX + (idx / (vals.length - 1)) * plotW;
      const y = padY + plotH - (v / maxTrafficY) * plotH;
      return { x, y };
    });
    const base = padY + plotH;
    const head = `M ${pts[0].x.toFixed(1)} ${base.toFixed(1)} `;
    const line = pts.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const tail = ` L ${pts[pts.length - 1].x.toFixed(1)} ${base.toFixed(1)} Z`;
    return head + line + tail;
  };

  const cacheVals = dailySeries.map((d) => d.cacheHits);
  const liveVals = dailySeries.map((d) => d.liveCalls);
  const keyPoolReady = serverEngine.keyPoolSize;
  const systemHealthy = keyPoolReady > 0 && !maintenanceMode;

  return (
    <div className="space-y-4">
      {/* Top NOC Command Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#1E293B] bg-[#111824] px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-400">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-lg font-bold tracking-tight text-slate-100">
                {language === 'bn' ? 'RESTART AI · অ্যাডমিন কমান্ড সেন্টার' : 'RESTART AI · Command Center'}
              </h1>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span
                className={`inline-flex items-center gap-1.5 font-mono text-xs font-semibold ${
                  systemHealthy ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {systemHealthy ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5" />
                )}
                {keyPoolReady === 0
                  ? language === 'bn' ? 'সার্ভার কী সক্রিয় নেই' : 'Keys Not Mounted'
                  : maintenanceMode
                    ? language === 'bn' ? 'মেইনটেন্যান্স মোড' : 'Maintenance Active'
                    : language === 'bn' ? 'সব সিস্টেম সচল' : 'All Systems Nominal'}
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-xs text-slate-400">
              <span>{adminEmail}</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>
                {serverEngine.runtime === 'cloudflare-workers'
                  ? 'Cloudflare Workers'
                  : serverEngine.runtime === 'cloudflare-pages'
                    ? 'Cloudflare Pages'
                    : 'Express Node'}
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>
                {language === 'bn' ? `সর্বমোট লেসন: ${totalLessonsAllUsers}` : `Lifetime Lessons: ${totalLessonsAllUsers}`}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <span className="font-mono text-xs text-slate-400 tabular-nums">{clockText}</span>
          <button
            type="button"
            onClick={onToggleAutoRefresh}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold whitespace-nowrap transition-colors ${
              autoRefresh
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : 'border-[#263246] bg-[#0B111A] text-slate-400 hover:text-slate-200'
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            <span>{autoRefresh ? (language === 'bn' ? 'লাইভ ১৫সে' : 'LIVE 15s') : (language === 'bn' ? 'ম্যানুয়াল' : 'MANUAL')}</span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3.5 py-1.5 font-mono text-xs font-semibold text-sky-200 whitespace-nowrap hover:bg-sky-500/25 disabled:opacity-60 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{language === 'bn' ? 'রিফ্রেশ ও পিং' : 'Refresh & Probe'}</span>
          </button>
        </div>
      </header>

      {/* Row 1: 6-Card Top KPI Strip (Grafana / NOC Style) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-xl border border-[#1E293B] bg-[#111824] p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
            <span>{language === 'bn' ? 'API কী পুল' : 'Key Pool Ready'}</span>
            <KeyRound className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-bold text-slate-100 tabular-nums">
            {poolSummary.readyKeysMax} <span className="text-xs font-normal text-slate-400">/ {keyPoolReady}</span>
          </p>
          <p className="mt-1 truncate font-mono text-[11px] text-slate-400">
            {serverEngine.envKeyNames?.length
              ? serverEngine.envKeyNames.join(', ')
              : language === 'bn' ? 'সিক্রেট নেই' : '0 secrets mounted'}
          </p>
          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className={`h-full rounded-full ${keyPoolReady > 0 ? 'bg-sky-400' : 'bg-rose-500'}`}
              style={{ width: keyPoolReady > 0 ? `${Math.max(8, Math.round((poolSummary.readyKeysMax / keyPoolReady) * 100))}%` : '4%' }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-[#1E293B] bg-[#111824] p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
            <span>{language === 'bn' ? 'টোকেন ব্যবহার' : 'Tokens Used'}</span>
            <Cpu className="h-3.5 w-3.5 text-violet-400" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-bold text-slate-100 tabular-nums">
            {formatCompactNumber(telemetry?.totals.totalTokens ?? 0)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
            In {formatCompactNumber(telemetry?.totals.inputTokens ?? 0)} · Out {formatCompactNumber(telemetry?.totals.outputTokens ?? 0)}
          </p>
          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-violet-400"
              style={{ width: (telemetry?.totals.totalTokens ?? 0) > 0 ? '100%' : '8%' }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-[#1E293B] bg-[#111824] p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
            <span>{language === 'bn' ? 'গড় রেসপন্স সময়' : 'Avg Response Time'}</span>
            <Zap className="h-3.5 w-3.5 text-amber-400" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-bold text-amber-300 tabular-nums">
            {formatLatencyMs(telemetry?.totals.avgLatencyMs ?? probeLatencyMs)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
            Ping RTT: {formatLatencyMs(probeLatencyMs)}
          </p>
          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-amber-400"
              style={{ width: `${computeLatencyBarWidth(telemetry?.totals.avgLatencyMs ?? probeLatencyMs, 2500)}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-[#1E293B] bg-[#111824] p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
            <span>{language === 'bn' ? 'ক্যাশ সাশ্রয় (৳০)' : 'Cache Efficiency'}</span>
            <Database className="h-3.5 w-3.5 text-emerald-400" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-bold text-emerald-400 tabular-nums">
            {cacheRate}%
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
            {cacheHits} {language === 'bn' ? 'ক্যাশ' : 'Hits'} · {liveAiCalls} {language === 'bn' ? 'লাইভ' : 'Live'}
          </p>
          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-slate-800">
            <div className="h-full rounded-full bg-emerald-400" style={{ width: `${Math.max(4, cacheRate)}%` }} />
          </div>
        </div>

        <div className="rounded-xl border border-[#1E293B] bg-[#111824] p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
            <span>{language === 'bn' ? 'শিক্ষার্থী ও আজ' : 'Students & Today'}</span>
            <Users className="h-3.5 w-3.5 text-cyan-400" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-bold text-slate-100 tabular-nums">
            {usersCount}
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
            {activeUsersCount} {language === 'bn' ? 'সক্রিয়' : 'Active'} · {todayUsedAllUsers} {language === 'bn' ? 'আজ' : 'Today'}
          </p>
          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-cyan-400"
              style={{ width: usersCount > 0 ? `${Math.round((activeUsersCount / usersCount) * 100)}%` : '0%' }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-[#1E293B] bg-[#111824] p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
            <span>{language === 'bn' ? 'শেয়ার্ড লাইব্রেরি' : 'Shared Library'}</span>
            <Activity className="h-3.5 w-3.5 text-rose-400" />
          </div>
          <p className="mt-1.5 font-mono text-xl font-bold text-slate-100 tabular-nums">
            {sharedCacheCount} <span className="text-xs font-normal text-slate-400">· {savedLessonsCount}</span>
          </p>
          <p className="mt-1 font-mono text-[11px] text-slate-400 tabular-nums">
            {language === 'bn' ? `ক্যাটালগ: ${catalogCount}টি` : `Catalog: ${catalogCount} topics`}
          </p>
          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-slate-800">
            <div className="h-full rounded-full bg-rose-400" style={{ width: sharedCacheCount > 0 ? '75%' : '12%' }} />
          </div>
        </div>
      </div>

      {/* Row 2: Main 12-Col Telemetry Split */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left 5 cols: Traffic & Cache Curve + Feature Usage Bars */}
        <section className="flex flex-col justify-between rounded-xl border border-[#1E293B] bg-[#111824] p-5 xl:col-span-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-slate-100">
                {language === 'bn' ? 'ট্রাফিক ও ক্যাশ সাশ্রয় গ্রাফ' : 'Daily Traffic & Cache Savings'}
              </h2>
              <div className="flex items-center gap-3 font-mono text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-sm bg-emerald-400" />
                  {language === 'bn' ? 'ক্যাশ (৳০)' : 'Cache'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-sm bg-sky-400" />
                  {language === 'bn' ? 'লাইভ AI' : 'Live AI'}
                </span>
              </div>
            </div>

            <div className="mt-3 rounded-lg border border-[#1E293B] bg-[#0B111A] p-3">
              {dailySeries.length > 0 ? (
                <svg viewBox={`0 0 ${chartW} ${chartH}`} className="h-36 w-full overflow-visible">
                  <defs>
                    <linearGradient id="nocCacheGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#10B981" stopOpacity="0.42" />
                      <stop offset="100%" stopColor="#10B981" stopOpacity="0.02" />
                    </linearGradient>
                    <linearGradient id="nocLiveGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.38" />
                      <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.02" />
                    </linearGradient>
                  </defs>
                  {[0.25, 0.5, 0.75, 1].map((frac) => {
                    const y = padY + plotH - frac * plotH;
                    return (
                      <line
                        key={frac}
                        x1={padX}
                        y1={y}
                        x2={chartW - padX}
                        y2={y}
                        stroke="#1E293B"
                        strokeDasharray="3 3"
                      />
                    );
                  })}
                  <path d={toAreaPath(cacheVals)} fill="url(#nocCacheGrad)" />
                  <path d={toAreaPath(liveVals)} fill="url(#nocLiveGrad)" />
                  {dailySeries.length > 1 && (
                    <>
                      <polyline
                        fill="none"
                        stroke="#10B981"
                        strokeWidth="2"
                        points={toCoords(cacheVals)}
                      />
                      <polyline
                        fill="none"
                        stroke="#38BDF8"
                        strokeWidth="2"
                        points={toCoords(liveVals)}
                      />
                    </>
                  )}
                  {dailySeries.map((pt, idx) => {
                    const x =
                      dailySeries.length === 1
                        ? padX + plotW / 2
                        : padX + (idx / (dailySeries.length - 1)) * plotW;
                    const yCache = padY + plotH - (pt.cacheHits / maxTrafficY) * plotH;
                    const yLive = padY + plotH - (pt.liveCalls / maxTrafficY) * plotH;
                    return (
                      <g key={pt.dayKey}>
                        <circle cx={x} cy={yCache} r="3" fill="#10B981" />
                        <circle cx={x} cy={yLive} r="3" fill="#38BDF8" />
                        <text
                          x={x}
                          y={chartH - 1}
                          textAnchor="middle"
                          className="fill-slate-500 font-mono text-[9px]"
                        >
                          {pt.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              ) : (
                <div className="flex h-36 items-center justify-center text-center font-mono text-xs text-slate-500">
                  {language === 'bn'
                    ? 'শিক্ষার্থীরা প্রশ্ন করলে দৈনিক লাইভ বনাম ক্যাশ গ্রাফ দেখাবে'
                    : 'Daily live vs cache telemetry appears as students ask questions'}
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 space-y-2.5 border-t border-[#1E293B] pt-3.5">
            <p className="font-mono text-[11px] font-semibold text-slate-400">
              {language === 'bn' ? 'ফিচার অনুযায়ী রিকোয়েস্ট ভাগ' : 'Traffic Split by Feature'}
            </p>
            <div className="space-y-2">
              {featureBreakdown.map((item) => (
                <div key={item.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300">
                      {language === 'bn' ? item.labelBn : item.labelEn}
                    </span>
                    <span className="font-mono text-slate-400 tabular-nums">
                      {item.count} · {item.sharePct}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0B111A]">
                    <div
                      className="h-full rounded-full bg-sky-400/80"
                      style={{ width: `${Math.max(item.count > 0 ? 6 : 0, item.sharePct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Right 7 cols: Separate Per-Model Telemetry Matrix */}
        <section className="overflow-hidden rounded-xl border border-[#1E293B] bg-[#111824] xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E293B] px-5 py-3.5">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-100">
                {language === 'bn' ? 'আলাদা AI মডেল মনিটর — টোকেন, সময় ও কানেকশন' : 'Per-Model Routing, Tokens & Latency'}
              </h2>
              <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                {language === 'bn'
                  ? 'প্রতিটি মডেলের আলাদা রিকোয়েস্ট, টোকেন খরচ, রেসপন্স টাইম ও কী পুল অবস্থা'
                  : 'Live isolate metrics per model — tokens, latency (ms), and connecting key pool'}
              </p>
            </div>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              {models.length + 1} {language === 'bn' ? 'টি ইঞ্জিন' : 'ENGINES'}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#0E1520] font-mono text-[11px] font-semibold text-slate-400">
                <tr>
                  <th className="px-4 py-2.5">{language === 'bn' ? 'মডেল ও দায়িত্ব' : 'Model & Role'}</th>
                  <th className="px-4 py-2.5">{language === 'bn' ? 'কানেকশন / কী' : 'Connecting / Keys'}</th>
                  <th className="px-4 py-2.5 text-right">{language === 'bn' ? 'রিকোয়েস্ট' : 'Calls'}</th>
                  <th className="px-4 py-2.5 text-right">{language === 'bn' ? 'টোকেন ব্যবহার' : 'Tokens Used'}</th>
                  <th className="px-4 py-2.5 text-right">{language === 'bn' ? 'রেসপন্স সময়' : 'Time Used'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B]">
                {models.map((m) => {
                  const pctReady = m.totalKeys > 0 ? Math.round((m.readyKeys / m.totalKeys) * 100) : 0;
                  const latPct = computeLatencyBarWidth(m.avgLatencyMs, 2500);
                  return (
                    <tr key={m.model} className="hover:bg-[#162032]/70 transition-colors">
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-bold text-slate-100">{m.model}</p>
                        <p className="mt-0.5 text-[11px] text-slate-400">{m.role}</p>
                      </td>
                      <td className="px-4 py-3">
                        <StateIndicator state={m.state} language={language} />
                        <div className="mt-1 flex items-center gap-2">
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-800">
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
                            {m.model === 'standard-mp3'
                              ? '৳0 Free'
                              : `${m.readyKeys}/${m.totalKeys}`}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        <p className="font-semibold text-slate-100">{m.requests}</p>
                        <p className="text-[10.5px] text-slate-400">
                          {m.successes} ok · {m.failures} err
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        <p className="font-semibold text-violet-300">
                          {formatCompactNumber(m.totalTokens)}
                        </p>
                        <p className="text-[10.5px] text-slate-400">
                          {formatCompactNumber(m.inputTokens)} in / {formatCompactNumber(m.outputTokens)} out
                        </p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        <p className="font-semibold text-sky-300">{formatLatencyMs(m.avgLatencyMs)}</p>
                        <div className="mt-1 ml-auto flex items-center justify-end gap-1.5">
                          <div className="h-1 w-14 overflow-hidden rounded-full bg-slate-800">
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
                {/* Firebase Shared Cache Row */}
                <tr className="bg-[#0D141F]/60">
                  <td className="px-4 py-3">
                    <p className="font-mono text-xs font-bold text-emerald-300">firebase-shared-cache</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {language === 'bn' ? 'গ্লোবাল কারিকুলাম ক্যাশ (০ API কল)' : 'Instant Curriculum Cache (0 API Calls)'}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <StateIndicator state="active" language={language} />
                    <p className="mt-0.5 font-mono text-[10.5px] text-slate-400 tabular-nums">
                      {sharedCacheCount} {language === 'bn' ? 'টি লেসন সেভ' : 'lessons indexed'}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    <p className="font-semibold text-emerald-300">{cacheHits}</p>
                    <p className="text-[10.5px] text-slate-400">{cacheRate}% hit</p>
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    <p className="font-semibold text-emerald-300">0</p>
                    <p className="text-[10.5px] text-slate-400">৳0 saved</p>
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    <p className="font-semibold text-emerald-300">&lt; 5 ms</p>
                    <p className="text-[10.5px] text-slate-400">instant</p>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Row 3: 3-Col Services Latency + System Pool Diagnostics + Recent Model Calls */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Services Response Time (Matching NOC reference) */}
        <section className="rounded-xl border border-[#1E293B] bg-[#111824] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-slate-100">
              {language === 'bn' ? 'সার্ভিস রেসপন্স সময় (ms)' : 'Endpoint Latency Monitor'}
            </h2>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              {language === 'bn' ? 'গড় সময়' : 'avg latency'}
            </span>
          </div>
          <div className="mt-3.5 space-y-2.5">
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
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0B111A]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-400"
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
            <div className="space-y-1 border-t border-[#1E293B] pt-2">
              <div className="flex items-center justify-between font-mono text-[11px]">
                <span className="text-slate-200">/api/health (Client Probe)</span>
                <span className="text-emerald-300 tabular-nums">{formatLatencyMs(probeLatencyMs)}</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#0B111A]">
                <div
                  className="h-full rounded-full bg-emerald-400"
                  style={{ width: `${computeLatencyBarWidth(probeLatencyMs, maxEndpointLatency)}%` }}
                />
              </div>
            </div>
          </div>
        </section>

        {/* Key Pool & Configuration Health */}
        <section className="rounded-xl border border-[#1E293B] bg-[#111824] p-5">
          <h2 className="font-display text-sm font-bold text-slate-100">
            {language === 'bn' ? 'সিস্টেম অ্যালার্ট ও কনফিগ অবস্থা' : 'Pool & Config Health'}
          </h2>
          <div className="mt-3.5 space-y-2.5 text-xs">
            <div
              className={`rounded-lg border px-3.5 py-2.5 ${
                keyPoolReady > 0
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
              }`}
            >
              <p className="font-semibold">
                {keyPoolReady > 0
                  ? language === 'bn'
                    ? `${keyPoolReady}টি সার্ভার API কী সক্রিয় ও রোটেশনে প্রস্তুত`
                    : `${keyPoolReady} server API keys active & rotating`
                  : language === 'bn'
                    ? 'সার্ভারে এখনো কোনো GEMINI_API_KEYS সક્રিয় পাওয়া যায়নি'
                    : 'No active GEMINI_API_KEYS mounted in current deploy'}
              </p>
              <p className="mt-0.5 font-mono text-[11px] opacity-85">
                {keyPoolReady > 0
                  ? `${language === 'bn' ? 'সিক্রেট ভেরিয়েবল' : 'Secrets'}: ${(serverEngine.envKeyNames || []).join(', ') || 'GEMINI_API_KEY'}`
                  : language === 'bn'
                    ? 'Cloudflare Workers/Pages-এ GEMINI_API_KEYS সেভ করে নতুন করে ডিপ্লয়/Retry দিন।'
                    : 'Save GEMINI_API_KEYS in Cloudflare Workers/Pages Secrets and redeploy.'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
              <div className="rounded-lg border border-[#1E293B] bg-[#0B111A] px-3 py-2">
                <span className="text-slate-400">{language === 'bn' ? 'ভয়েস ইঞ্জিন' : 'Voice'}</span>
                <p className="mt-0.5 font-semibold text-slate-100">
                  {voiceMode === 'hd' ? 'HD Gemini + MP3' : voiceMode === 'standard' ? 'Fast MP3' : 'Disabled'}
                </p>
              </div>
              <div className="rounded-lg border border-[#1E293B] bg-[#0B111A] px-3 py-2">
                <span className="text-slate-400">{language === 'bn' ? 'সেফ ফিল্টার' : 'Safety'}</span>
                <p className="mt-0.5 font-semibold text-slate-100">
                  {safeFilterEnabled ? (language === 'bn' ? 'সক্রিয়' : 'Enabled') : 'Off'}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Live Model Telemetry Events */}
        <section className="rounded-xl border border-[#1E293B] bg-[#111824] p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-slate-100">
              {language === 'bn' ? 'সর্বশেষ লাইভ AI কল স্ট্রিম' : 'Recent Model Executions'}
            </h2>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              {recentEvents.length} {language === 'bn' ? 'টি ইভেন্ট' : 'events'}
            </span>
          </div>
          <div className="mt-3 max-h-40 space-y-1.5 overflow-y-auto pr-0.5">
            {recentEvents.map((ev, idx) => (
              <div
                key={`${ev.ts}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-lg border border-[#1E293B] bg-[#0B111A] px-3 py-1.5 font-mono text-[11px]"
              >
                <div className="min-w-0 flex-1">
                  <span className="font-semibold text-slate-200">{ev.model}</span>
                  <span className="ml-2 text-slate-500">{ev.endpoint.replace('/api/', '')}</span>
                </div>
                <div className="flex shrink-0 items-center gap-2.5 tabular-nums">
                  <span className="text-violet-300">{formatCompactNumber(ev.tokens)} tok</span>
                  <span className="text-sky-300">{ev.latencyMs} ms</span>
                  <span className={ev.ok ? 'font-bold text-emerald-400' : 'font-bold text-rose-400'}>
                    {ev.ok ? 'OK' : 'ERR'}
                  </span>
                </div>
              </div>
            ))}
            {recentEvents.length === 0 && (
              <div className="flex h-28 items-center justify-center rounded-lg border border-dashed border-[#1E293B] bg-[#0B111A] px-3 text-center font-mono text-[11px] text-slate-500">
                {language === 'bn'
                  ? 'এই সার্ভার ইনস্ট্যান্সে নতুন AI কল হলে প্রতিটি মডেলের রিয়েল টোকেন ও সময় এখানে আসবে'
                  : 'Real per-model tokens & ms latency appear here on live AI calls'}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
