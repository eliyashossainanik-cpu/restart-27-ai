import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decideStepVisual,
  isQualityCanvasDiagram,
  isStrictlyConceptualTopic,
  matchRichDiagram,
} from './visualRouter.ts';

test('isStrictlyConceptualTopic detects constitution, law, history, and grammar without false positives', () => {
  assert.equal(isStrictlyConceptualTopic('বাংলাদেশের সংবিধান বুঝিয়ে দাও'), true);
  assert.equal(isStrictlyConceptualTopic('Explain English grammar tense rules'), true);
  assert.equal(isStrictlyConceptualTopic('ট্রেন না বাস: কোন বাহন বেশি দ্রুতগামী?'), false);
  // Word-boundary safety (English + Bengali)
  assert.equal(isStrictlyConceptualTopic('The biggest flaw in battery cooling'), false);
  assert.equal(isStrictlyConceptualTopic('আইনস্টাইনের আপেক্ষিকতা তত্ত্ব বুঝিয়ে দাও'), false);
  assert.equal(isStrictlyConceptualTopic('মানবদেহের অস্থিসন্ধি কীভাবে কাজ করে?'), false);
});

test('matchRichDiagram prevents ALL English and Bengali substring collisions', () => {
  // User screenshot bug: "train" MUST match train_vs_plane, NEVER water_cycle!
  assert.equal(
    matchRichDiagram(
      'ট্রেন নাকি প্লেন: কোনটি দ্রুতগামী?',
      'ট্রেন নাকি প্লেন: কোনটি দ্রুতগামী?',
      '১. আধুনিক দ্রুতগতির ট্রেন (Bullet Train)'
    ),
    'train_vs_plane'
  );
  assert.equal(
    matchRichDiagram(
      'ট্রেন নাকি প্লেন: কোনটি দ্রুতগামী?',
      'ট্রেন নাকি প্লেন: কোনটি দ্রুতগামী?',
      '২. আধুনিক জেট বিমান (Commercial Jet Plane)'
    ),
    'train_vs_plane'
  );

  // English substring traps
  assert.equal(matchRichDiagram('Train speed and kinetic energy', '', 'Bullet Train'), null);
  assert.equal(matchRichDiagram('Brain anatomy and neurons', '', 'Human Brain'), null);
  assert.equal(matchRichDiagram('Drainage system of Dhaka', '', 'Storm Drain'), null);
  assert.equal(matchRichDiagram('Grain storage methods', '', ''), null);
  assert.equal(matchRichDiagram('Human anatomy overview', '', ''), null);
  assert.equal(matchRichDiagram('Silence of sound waves', '', ''), null);
  assert.equal(matchRichDiagram('Debate ethics', '', ''), null);

  // Bengali substring traps
  assert.equal(matchRichDiagram('ডেটা সংগ্রহ ও আগ্রহ তৈরি', '', ''), null); // সংগ্রহ/আগ্রহ ≠ গ্রহ
  assert.equal(matchRichDiagram('রোগ প্রতিরোধ ক্ষমতা কীভাবে কাজ করে?', '', ''), null); // প্রতিরোধ ≠ রোধ
  assert.equal(matchRichDiagram('স্যাটেলাইটের কক্ষপথ ও গতি', '', ''), null); // কক্ষপথ ≠ atom_bohr
  assert.equal(matchRichDiagram('আলোর গতি কত?', '', ''), null); // আলোর গতি ≠ optics_lens
  assert.equal(matchRichDiagram('কানাডার ভূগোল', '', ''), null); // কানাডা ≠ ডানা

  // True positives still work cleanly
  assert.equal(matchRichDiagram('How does rain form?', '', ''), 'water_cycle');
  assert.equal(matchRichDiagram('বৃষ্টি কীভাবে হয়?', '', ''), 'water_cycle');
  assert.equal(matchRichDiagram('Bohr atom model', '', ''), 'atom_bohr');
  assert.equal(matchRichDiagram('পরমাণুর বোর মডেল', '', ''), 'atom_bohr');
  assert.equal(matchRichDiagram('উত্তল লেন্সে প্রতিবিম্ব', '', ''), 'optics_lens');
  assert.equal(matchRichDiagram('ওহমের সূত্র ও বর্তনী', '', ''), 'electric_circuit');
  assert.equal(matchRichDiagram('সৌরজগৎ কীভাবে কাজ করে?', '', ''), 'solar_system');
});

test('decideStepVisual ALWAYS prefers live animated pen-sketch canvas when strokes are valid', () => {
  const lesson = {
    question: 'পরমাণুর বোর মডেল কীভাবে কাজ করে?',
    title: 'পরমাণুর বোর মডেল',
    subjectTag: 'রসায়ন',
  };
  const validSketchStep = {
    id: 's1',
    stepTitle: '১. নিউক্লিয়াস ও ইলেকট্রন কক্ষপথ',
    captionBeats: ['মাঝে নিউক্লিয়াস, বাইরে কক্ষপথ।'],
    strokes: [
      { id: 'c1', kind: 'circle' as const, x: 450, y: 240, radius: 22, color: '#EF4444' },
      { id: 'c2', kind: 'circle' as const, x: 450, y: 240, radius: 90, color: '#3B82F6' },
      { id: 'c3', kind: 'circle' as const, x: 540, y: 240, radius: 8, color: '#10B981' },
      { id: 'l1', kind: 'label' as const, x: 450, y: 205, text: 'নিউক্লিয়াস', color: '#E2E8F0' },
    ],
  };
  assert.equal(isQualityCanvasDiagram(validSketchStep), true);
  const decision = decideStepVisual(lesson, validSketchStep, 0);
  assert.equal(decision.mode, 'canvas_diagram');
  assert.equal(decision.reason, 'quality_sketch');
});

test('decideStepVisual upgrades broken unlabeled boxes to verified textbook illustration and empty conclusions to slide', () => {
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

test('decideStepVisual prefers 2D canvas and matched diagrams over visualMode "slide" on non-conceptual lessons', () => {
  const tidesLesson = {
    question: 'জোয়ার-ভাটা কীভাবে হয়?',
    title: 'জোয়ার-ভাটা: চন্দ্র ও সূর্যের মহাকর্ষীয় প্রভাব',
    subjectTag: 'ভূগোল ও পরিবেশ',
  };
  const misTaggedSketchStep = {
    id: 's2',
    stepTitle: 'সূর্যের প্রভাব ও জোয়ারের প্রকারভেদ',
    captionBeats: ['সূর্য, পৃথিবী ও চাঁদ এক সরলরেখায় থাকলে ভরা কোটাল হয়।'],
    visualMode: 'slide' as const,
    strokes: [
      { id: 'sun', kind: 'circle' as const, x: 290, y: 280, radius: 42, color: '#B45309' },
      { id: 'earth', kind: 'circle' as const, x: 470, y: 280, radius: 34, color: '#15803D' },
      { id: 'moon', kind: 'circle' as const, x: 590, y: 280, radius: 16, color: '#64748B' },
      { id: 'l1', kind: 'label' as const, x: 206, y: 280, text: 'সূর্য', color: '#B45309' },
    ],
  };
  const sketchDecision = decideStepVisual(tidesLesson, misTaggedSketchStep, 1);
  assert.equal(sketchDecision.mode, 'canvas_diagram');
  assert.equal(sketchDecision.reason, 'quality_sketch');

  const compareLesson = {
    question: 'ট্রেন নাকি প্লেন: কোনটি দ্রুতগামী?',
    title: 'ট্রেন নাকি প্লেন',
    subjectTag: 'পদার্থবিজ্ঞান',
  };
  const misTaggedEmptySlide = {
    id: 's2',
    stepTitle: 'গতির তুলনা',
    captionBeats: ['প্লেনের গতি ট্রেনের চেয়ে বেশি।'],
    visualMode: 'slide' as const,
    strokes: [],
  };
  const fallbackDecision = decideStepVisual(compareLesson, misTaggedEmptySlide, 1);
  assert.equal(fallbackDecision.mode, 'rich_diagram');
  if (fallbackDecision.mode === 'rich_diagram') {
    assert.equal(fallbackDecision.diagramId, 'train_vs_plane');
  }

  // Rare truly non-visual slide step with no matching diagram still renders as slide
  const emptyTidesSlide = {
    id: 's5',
    stepTitle: 'জোয়ার-ভাটার গুরুত্ব',
    captionBeats: ['নৌ-চলাচল ও মৎস্য চাষে সহায়ক।'],
    visualMode: 'slide' as const,
    strokes: [],
  };
  const allowedSlide = decideStepVisual(tidesLesson, emptyTidesSlide, 4);
  assert.equal(allowedSlide.mode, 'slide');
});

