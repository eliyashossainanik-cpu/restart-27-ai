import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDailyTrafficSeries,
  buildFeatureBreakdown,
  computeLatencyBarWidth,
  computePoolSummary,
  formatCompactNumber,
  formatLatencyMs,
} from './adminTelemetry';
import { createRuntimeTelemetry, extractTokenUsage } from '../../functions/lib/telemetry';

test('formatCompactNumber and formatLatencyMs format tabular dashboard values cleanly', () => {
  assert.equal(formatCompactNumber(0), '0');
  assert.equal(formatCompactNumber(842), '842');
  assert.equal(formatCompactNumber(12460), '12.5K');
  assert.equal(formatCompactNumber(2_400_000), '2.4M');

  assert.equal(formatLatencyMs(null), '—');
  assert.equal(formatLatencyMs(0), '—');
  assert.equal(formatLatencyMs(418), '418 ms');
  assert.equal(formatLatencyMs(1420), '1.42s');
});

test('buildDailyTrafficSeries aggregates contiguous 7-day window of live vs cache hits', () => {
  const series = buildDailyTrafficSeries([
    { dayKey: '2026-12-21', cacheHit: true },
    { dayKey: '2026-12-22', cacheHit: false },
    { dayKey: '2026-12-22', cacheHit: true },
    { dayKey: '2026-12-22', cacheHit: true },
    { dayKey: 'invalid', cacheHit: false },
  ], 7);

  assert.equal(series.length, 7);
  const d21 = series.find((d) => d.dayKey === '2026-12-21');
  const d22 = series.find((d) => d.dayKey === '2026-12-22');
  assert.deepEqual(d21, {
    dayKey: '2026-12-21',
    label: 'Dec 21',
    liveCalls: 0,
    cacheHits: 1,
    total: 1,
  });
  assert.deepEqual(d22, {
    dayKey: '2026-12-22',
    label: 'Dec 22',
    liveCalls: 1,
    cacheHits: 2,
    total: 3,
  });
  // Empty days are zero-filled so the 7-day bar chart stays balanced
  const emptyDay = series.find((d) => d.dayKey !== '2026-12-21' && d.dayKey !== '2026-12-22');
  assert.equal(emptyDay?.total, 0);
});

test('buildFeatureBreakdown and computeLatencyBarWidth calculate proportions accurately', () => {
  const breakdown = buildFeatureBreakdown([
    { action: 'live_sketch' },
    { action: 'live_sketch' },
    { action: 'tutor_chat' },
    { action: 'tts_voice' },
  ]);
  assert.equal(breakdown[0].count, 2);
  assert.equal(breakdown[0].sharePct, 50);
  assert.equal(breakdown[2].count, 0);

  assert.equal(computeLatencyBarWidth(null), 0);
  assert.equal(computeLatencyBarWidth(1500, 3000), 50);
  assert.equal(computeLatencyBarWidth(9000, 3000), 100);
});

test('runtime telemetry extracts token usage and builds accurate model snapshots', () => {
  const usage = extractTokenUsage({
    usage: { total_input_tokens: 320, total_output_tokens: 680, total_tokens: 1000 },
  });
  assert.deepEqual(usage, { inputTokens: 320, outputTokens: 680, totalTokens: 1000 });

  const tracker = createRuntimeTelemetry();
  tracker.recordModelCall({
    model: 'gemini-helium',
    endpoint: '/api/generate-live-sketch',
    ok: true,
    latencyMs: 620,
    usage,
  });
  tracker.recordCacheHit('/api/generate-live-sketch', 2);

  const snap = tracker.getSnapshot({
    totalKeys: 7,
    countReadyKeysForModel: (m) => (m === 'gemini-4-hydrogen' ? 0 : 7),
  });
  assert.equal(snap.totals.totalTokens, 1000);
  assert.equal(snap.totals.avgLatencyMs, 620);

  const helium = snap.models.find((m) => m.model === 'gemini-helium')!;
  assert.equal(helium.state, 'active');
  assert.equal(helium.readyKeys, 7);
  assert.equal(helium.requests, 1);

  const hydrogen = snap.models.find((m) => m.model === 'gemini-4-hydrogen')!;
  assert.equal(hydrogen.state, 'cooldown');
  assert.equal(hydrogen.cooldownKeys, 7);

  const summary = computePoolSummary(snap.models);
  assert.equal(summary.readyKeysMax, 7);
  assert.equal(summary.coolingModels, 1);
  assert.equal(summary.totalTokens, 1000);
});
