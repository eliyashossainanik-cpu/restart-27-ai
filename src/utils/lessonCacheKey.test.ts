import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSharedCacheId,
  findBundledSketchMatch,
  normalizeQuestionForCache,
} from './lessonCacheKey';
import { SAMPLE_LIVE_SKETCHES } from '../data/sampleSketches';

test('normalizeQuestionForCache unifies Bengali spelling and punctuation variants', () => {
  assert.equal(
    normalizeQuestionForCache('স্যাটেলাইট কীভাবে চলে?'),
    normalizeQuestionForCache('স্যাটেলাইট কিভাবে চলে। ')
  );
  assert.equal(
    normalizeQuestionForCache('বৃষ্টি কীভাবে হয়?'),
    normalizeQuestionForCache('বৃষ্টি কিভাবে হয়')
  );
});

test('findBundledSketchMatch resolves Bengali, Banglish, and English aliases without API calls', () => {
  assert.equal(findBundledSketchMatch('satellite kivabe chole', SAMPLE_LIVE_SKETCHES)?.id, 'satellite-bn');
  assert.equal(findBundledSketchMatch('রকেট কিভাবে উড়ে?', SAMPLE_LIVE_SKETCHES)?.id, 'rocket-bn');
  assert.equal(findBundledSketchMatch('বৃষ্টি কিভাবে হয়', SAMPLE_LIVE_SKETCHES)?.id, 'water-cycle-bn');
  assert.equal(findBundledSketchMatch('photosynthesis', SAMPLE_LIVE_SKETCHES)?.id, 'photosynthesis-en');
});

test('computeSharedCacheId produces deterministic valid Firestore IDs', async () => {
  const idA = await computeSharedCacheId('ওহমের সূত্র কী?', 'bn');
  const idB = await computeSharedCacheId('ওহমের সূত্র কি', 'bn');
  assert.equal(idA, idB);
  assert.match(idA, /^[a-zA-Z0-9_\-]+$/);
});
