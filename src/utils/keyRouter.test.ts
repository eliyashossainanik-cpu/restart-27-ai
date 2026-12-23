import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyGeminiFailure,
  getModelTiersForTask,
  looksLikeApiKey,
  orderKeysForTier,
  parseApiKeyPool,
} from '../../functions/lib/keyRouter';

test('parseApiKeyPool filters failing CSV rows and keeps only valid ok keys with model hints', () => {
  const sampleCsv = [
    'label,model,status,key',
    'Gemini-1,gemini-3.5-flash-lite,ok,AQ.DummyTestToken00000000000000000000000001',
    'Gemini-2,gemini-3.5-flash-lite,failing,AQ.DummyTestToken00000000000000000000000002',
    'gemini-15,gemini-4-argon,failing,AQ.DummyTestToken00000000000000000000000003',
    'gemini-16,gemini-3.5-flash-lite,ok,AQ.DummyTestToken00000000000000000000000004',
    'gemini-text-2,gemma-4-26b-a4b-it,ok,AQ.DummyTestToken00000000000000000000000005',
  ].join('\n');

  const parsed = parseApiKeyPool([sampleCsv]);
  assert.equal(parsed.length, 3);
  assert.equal(parsed[0].key, 'AQ.DummyTestToken00000000000000000000000001');
  assert.equal(parsed[0].preferredModel, 'gemini-3.5-flash-lite');
  assert.equal(parsed[1].key, 'AQ.DummyTestToken00000000000000000000000004');
  assert.equal(parsed[2].key, 'AQ.DummyTestToken00000000000000000000000005');
  assert.equal(parsed[2].preferredModel, undefined);
});

test('parseApiKeyPool handles plain comma-separated keys and rejects placeholder/model names', () => {
  const parsed = parseApiKeyPool([
    'MY_GEMINI_API_KEY, gemini-3.5-flash-lite, AIzaSyDummyValidTestKey1234567890ABCD',
    'AQ.DummyTestToken00000000000000000000000006',
  ]);
  assert.equal(parsed.length, 2);
  assert.equal(looksLikeApiKey('gemini-3.5-flash-lite'), false);
  assert.equal(looksLikeApiKey('MY_GEMINI_API_KEY'), false);
  assert.equal(looksLikeApiKey('AIzaSyDummyValidTestKey1234567890ABCD'), true);

  const manyKeys = Array.from({ length: 150 }, (_, i) => `AQ.DummyTestPoolKey_${String(i).padStart(4, '0')}_XYZ123`).join(',');
  const parsedMany = parseApiKeyPool([manyKeys]);
  assert.equal(parsedMany.length, 150);

  const wrapped = parseApiKeyPool([
    'GEMINI_API_KEYS="AQ.DummyTestToken00000000000000000000000007,AQ.DummyTestToken00000000000000000000000008"',
  ]);
  assert.equal(wrapped.length, 2);
});

test('getModelTiersForTask orders fast flash-lite tiers first with low-thinking fallbacks for edge reliability', () => {
  const sketchTiers = getModelTiersForTask('sketch');
  assert.deepEqual(sketchTiers, [
    { model: 'gemini-3.5-flash-lite' },
    { model: 'gemini-3.1-flash-lite' },
    { model: 'gemini-helium', thinkingLevel: 'low' },
    { model: 'gemini-4-hydrogen', thinkingLevel: 'low' },
  ]);

  const teachTiers = getModelTiersForTask('teach');
  assert.equal(teachTiers[0].model, 'gemini-3.5-flash-lite');
  assert.equal(teachTiers[0].thinkingLevel, undefined);
  assert.equal(teachTiers[2].thinkingLevel, 'low');
});

test('orderKeysForTier prioritizes matching model affinity then general keys while rotating', () => {
  const entries = [
    { key: 'k-lite-1', preferredModel: 'gemini-3.5-flash-lite' },
    { key: 'k-gen-1' },
    { key: 'k-lite-2', preferredModel: 'gemini-3.5-flash-lite' },
  ];

  const forHelium = orderKeysForTier(entries, 'gemini-helium', 0, () => true);
  assert.deepEqual(
    forHelium.map((e) => e.key),
    ['k-gen-1', 'k-lite-1', 'k-lite-2']
  );

  const forLiteRotated = orderKeysForTier(entries, 'gemini-3.5-flash-lite', 1, () => true);
  assert.deepEqual(
    forLiteRotated.map((e) => e.key),
    ['k-lite-2', 'k-lite-1', 'k-gen-1']
  );
});

test('classifyGeminiFailure quarantines invalid/403 keys for failover instead of failing request', () => {
  const badKey = classifyGeminiFailure(403, 'PERMISSION_DENIED: API key expired');
  assert.equal(badKey.retryable, true);
  assert.equal(badKey.kind, 'auth_invalid');

  const daily = classifyGeminiFailure(429, 'RESOURCE_EXHAUSTED: Requests per day exceeded');
  assert.equal(daily.retryable, true);
  assert.equal(daily.kind, 'quota_daily');
});
