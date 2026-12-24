import type { ModelTelemetrySnapshot } from '../../functions/lib/telemetry';

export interface DailyTrafficPoint {
  dayKey: string;
  label: string;
  liveCalls: number;
  cacheHits: number;
  total: number;
}

export interface FeatureBreakdownItem {
  key: 'live_sketch' | 'tutor_chat' | 'video_lesson' | 'tts_voice';
  labelBn: string;
  labelEn: string;
  count: number;
  sharePct: number;
}

export interface PoolTelemetrySummary {
  readyKeysMax: number;
  coolingModels: number;
  activeModels: number;
  totalRequests: number;
  totalTokens: number;
  weightedLatencyMs: number | null;
}

export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(value));
}

export function formatLatencyMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms <= 0) return '—';
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${Math.round(ms)} ms`;
}

export function computeLatencyBarWidth(ms: number | null | undefined, ceilingMs = 3000): number {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms <= 0) return 0;
  const clamped = Math.max(8, Math.min(100, Math.round((ms / Math.max(200, ceilingMs)) * 100)));
  return clamped;
}

export function buildDailyTrafficSeries(
  logs: Array<{ dayKey: string; cacheHit: boolean }>,
  maxDays = 7
): DailyTrafficPoint[] {
  const buckets = new Map<string, { liveCalls: number; cacheHits: number }>();

  for (const row of logs) {
    const day =
      typeof row.dayKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.dayKey)
        ? row.dayKey
        : '';
    if (!day) continue;
    const prev = buckets.get(day) ?? { liveCalls: 0, cacheHits: 0 };
    if (row.cacheHit) prev.cacheHits += 1;
    else prev.liveCalls += 1;
    buckets.set(day, prev);
  }

  if (buckets.size === 0) return [];

  const days = Math.max(1, maxDays);
  const sortedKeys = Array.from(buckets.keys()).sort((a, b) => a.localeCompare(b));
  const latestKey = sortedKeys[sortedKeys.length - 1];
  const todayKey = new Date().toISOString().slice(0, 10);
  const endKey = latestKey > todayKey ? latestKey : todayKey;
  const endDate = new Date(`${endKey}T00:00:00Z`);

  const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const series: DailyTrafficPoint[] = [];

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const d = new Date(endDate);
    d.setUTCDate(endDate.getUTCDate() - offset);
    const key = d.toISOString().slice(0, 10);
    const counts = buckets.get(key) ?? { liveCalls: 0, cacheHits: 0 };
    series.push({
      dayKey: key,
      label: `${shortMonths[d.getUTCMonth()]} ${d.getUTCDate()}`,
      liveCalls: counts.liveCalls,
      cacheHits: counts.cacheHits,
      total: counts.liveCalls + counts.cacheHits,
    });
  }

  return series;
}

export function buildFeatureBreakdown(
  logs: Array<{ action: string }>
): FeatureBreakdownItem[] {
  const counts: Record<FeatureBreakdownItem['key'], number> = {
    live_sketch: 0,
    tutor_chat: 0,
    video_lesson: 0,
    tts_voice: 0,
  };

  for (const row of logs) {
    if (row.action === 'live_sketch') counts.live_sketch += 1;
    else if (row.action === 'tutor_chat') counts.tutor_chat += 1;
    else if (row.action === 'video_lesson') counts.video_lesson += 1;
    else if (row.action === 'tts_voice') counts.tts_voice += 1;
  }

  const total = Math.max(
    1,
    counts.live_sketch + counts.tutor_chat + counts.video_lesson + counts.tts_voice
  );

  return [
    {
      key: 'live_sketch',
      labelBn: '২ডি ক্লাসরুম বোর্ড',
      labelEn: '2D Whiteboard',
      count: counts.live_sketch,
      sharePct: logs.length > 0 ? Math.round((counts.live_sketch / total) * 100) : 0,
    },
    {
      key: 'tutor_chat',
      labelBn: 'এআই টিউটর চ্যাট',
      labelEn: 'AI Tutor Chat',
      count: counts.tutor_chat,
      sharePct: logs.length > 0 ? Math.round((counts.tutor_chat / total) * 100) : 0,
    },
    {
      key: 'video_lesson',
      labelBn: '৩ডি অ্যানিমেটেড ভিডিও',
      labelEn: '3D Video Studio',
      count: counts.video_lesson,
      sharePct: logs.length > 0 ? Math.round((counts.video_lesson / total) * 100) : 0,
    },
    {
      key: 'tts_voice',
      labelBn: 'বাংলা/ইংরেজি ভয়েস',
      labelEn: 'Bilingual Voice',
      count: counts.tts_voice,
      sharePct: logs.length > 0 ? Math.round((counts.tts_voice / total) * 100) : 0,
    },
  ];
}

export function computePoolSummary(models: ModelTelemetrySnapshot[]): PoolTelemetrySummary {
  let readyKeysMax = 0;
  let coolingModels = 0;
  let activeModels = 0;
  let totalRequests = 0;
  let totalTokens = 0;
  let weightedLatencySum = 0;

  for (const m of models) {
    if (m.model !== 'standard-mp3') {
      readyKeysMax = Math.max(readyKeysMax, m.readyKeys);
    }
    if (m.state === 'cooldown') coolingModels += 1;
    if (m.state === 'active' || m.state === 'ready') activeModels += 1;
    totalRequests += m.requests;
    totalTokens += m.totalTokens;
    if (m.avgLatencyMs && m.requests > 0) {
      weightedLatencySum += m.avgLatencyMs * m.requests;
    }
  }

  return {
    readyKeysMax,
    coolingModels,
    activeModels,
    totalRequests,
    totalTokens,
    weightedLatencyMs: totalRequests > 0 ? Math.round(weightedLatencySum / totalRequests) : null,
  };
}
