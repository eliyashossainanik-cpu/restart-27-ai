import test from 'node:test';
import assert from 'node:assert/strict';
import { decideStepVisual, isQualityCanvasDiagram, isStrictlyConceptualTopic } from './visualRouter.ts';

test('isStrictlyConceptualTopic detects constitution, law, history, and grammar topics', () => {
  assert.equal(isStrictlyConceptualTopic('বাংলাদেশের সংবিধান বুঝিয়ে দাও'), true);
  assert.equal(isStrictlyConceptualTopic('Explain English grammar tense rules'), true);
  assert.equal(isStrictlyConceptualTopic('ট্রেন না বাস: কোন বাহন বেশি দ্রুতগামী?'), false);
});

test('decideStepVisual routes train vs bus crude rectangles to rich textbook illustration and conclusion to slide', () => {
  const lesson = {
    question: 'ট্রেন না বাস: কোন বাহন বেশি দ্রুতগামী?',
    title: 'ট্রেন না বাস: কোন বাহন বেশি দ্রুতগামী?',
    subjectTag: 'পদার্থবিজ্ঞান',
  };

  // Step 2: crude 3 unlabeled rectangles -> MUST upgrade to rich train_vs_bus illustration!
  const step2 = {
    id: 's2',
    stepTitle: '২. ট্রেনের উচ্চ গতি ও রেললাইন ডিজাইন',
    captionBeats: ['ট্রেনের ঘর্ষণ কম।'],
    strokes: [
      { id: 'r1', kind: 'rect' as const, x: 260, y: 310, width: 280, height: 60, color: '#1D4ED8' },
      { id: 'r2', kind: 'rect' as const, x: 280, y: 295, width: 240, height: 15, color: '#1D4ED8' },
      { id: 'r3', kind: 'rect' as const, x: 290, y: 325, width: 40, height: 24, color: '#1D4ED8' },
    ],
  };
  assert.equal(isQualityCanvasDiagram(step2), false);
  const d2 = decideStepVisual(lesson, step2, 1);
  assert.equal(d2.mode, 'rich_diagram');
  if (d2.mode === 'rich_diagram') {
    assert.equal(d2.diagramId, 'train_vs_bus');
  }

  // Step 5: empty conclusion -> MUST render as Teacher Lecture Slide (never blank grid!)
  const step5 = {
    id: 's5',
    stepTitle: '৫. উপসংহার: ট্রেন কেন বেশি দ্রুত?',
    captionBeats: ['ট্রেনই বেশি দ্রুত।'],
    strokes: [],
  };
  const d5 = decideStepVisual(lesson, step5, 4);
  assert.equal(d5.mode, 'slide');
});

test('decideStepVisual routes strictly conceptual topics (constitution) directly to lecture slides', () => {
  const lesson = {
    question: 'বাংলাদেশের সংবিধান বুঝিয়ে দাও',
    title: 'বাংলাদেশের সংবিধান',
    subjectTag: 'পৌরনীতি',
  };
  const step = {
    id: 's1',
    stepTitle: '১. সংবিধানের মূলনীতি',
    captionBeats: ['বাংলাদেশের সংবিধানের চারটি মূলনীতি রয়েছে।'],
    strokes: [],
  };
  const decision = decideStepVisual(lesson, step, 0);
  assert.equal(decision.mode, 'slide');
  assert.equal(decision.reason, 'conceptual');
});
