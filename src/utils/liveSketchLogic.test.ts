import test from 'node:test';
import assert from 'node:assert/strict';
import { SAMPLE_LIVE_SKETCHES } from '../data/sampleSketches.ts';
import {
  computeStepTimeline,
  estimateLabelBox,
  getActiveCaptionBeat,
  getCumulativeStaticStrokes,
  getPrimitiveLength,
  resolveLessonLabelCollisions,
  samplePrimitivePoint,
  sanitizeLiveSketchLesson,
} from './liveSketchLogic.ts';

test('sanitizeLiveSketchLesson clamps coordinates and builds safe fallback', () => {
  const out = sanitizeLiveSketchLesson(
    {
      title: 'Test Rocket',
      steps: [
        {
          stepTitle: 'Frame',
          captionBeats: ['Draws the fuselage.'],
          strokes: [
            { id: 's1', kind: 'line', x1: -100, y1: 100, x2: 999, y2: 200, color: 'badcolor' },
            { id: 'bad', kind: 'invalid_shape', color: '#000' },
          ],
        },
      ],
    },
    'How do rockets fly?',
    'en'
  );

  assert.equal(out.title, 'Test Rocket');
  assert.equal(out.steps.length, 1);
  assert.equal(out.steps[0].strokes.length, 1);
  assert.equal(out.steps[0].strokes[0].x1, 14);
  assert.equal(out.steps[0].strokes[0].x2, 886);
  assert.equal(out.steps[0].strokes[0].color, '#1D4ED8');
});

test('getCumulativeStaticStrokes respects clearPrevious flag', () => {
  const lesson = sanitizeLiveSketchLesson(
    {
      title: 'Multi',
      steps: [
        { stepTitle: 'A', captionBeats: ['a'], strokes: [{ id: 'a1', kind: 'line', x1: 20, y1: 20, x2: 50, y2: 50, color: '#1D4ED8' }] },
        { stepTitle: 'B', captionBeats: ['b'], strokes: [{ id: 'b1', kind: 'line', x1: 60, y1: 20, x2: 90, y2: 50, color: '#B45309' }] },
        { stepTitle: 'C', clearPrevious: true, captionBeats: ['c'], strokes: [{ id: 'c1', kind: 'circle', cx: 300, cy: 260, r: 30, color: '#15803D' }] },
        { stepTitle: 'D', captionBeats: ['d'], strokes: [{ id: 'd1', kind: 'label', x: 300, y: 340, text: 'hi', color: '#18181B' }] },
      ],
    },
    'Multi',
    'en'
  );

  assert.equal(getCumulativeStaticStrokes(lesson, 0).length, 0);
  assert.equal(getCumulativeStaticStrokes(lesson, 1).length, 1);
  assert.equal(getCumulativeStaticStrokes(lesson, 2).length, 0);
  assert.equal(getCumulativeStaticStrokes(lesson, 3).length, 3);
  assert.equal(getCumulativeStaticStrokes(lesson, 3)[0].id, 'c1');
});

test('samplePrimitivePoint and computeStepTimeline produce smooth progressive timing', () => {
  const line = { id: 'l', kind: 'line' as const, x1: 100, y1: 100, x2: 300, y2: 100, color: '#1D4ED8', durationMs: 500 };
  assert.equal(getPrimitiveLength(line), 200);
  assert.deepEqual(samplePrimitivePoint(line, 0.5), { x: 200, y: 100 });

  const tl = computeStepTimeline({
    id: 's1',
    stepTitle: 'Step 1',
    captionBeats: ['First sentence.', 'Second sentence here.'],
    strokes: [line],
  });
  assert.ok(tl.totalDurationMs >= tl.totalDrawMs);
  assert.equal(getActiveCaptionBeat(tl, 100), 'First sentence.');
  assert.equal(getActiveCaptionBeat(tl, tl.totalDurationMs - 10), 'Second sentence here.');
});

test('resolveLessonLabelCollisions separates stacked labels and keeps them inside 900x580 bounds', () => {
  const resolved = resolveLessonLabelCollisions([
    {
      id: 's1',
      stepTitle: 'Crowded',
      captionBeats: ['Crowded labels test.'],
      teacherTip: 'Remember this trick!',
      strokes: [
        { id: 'l1', kind: 'label', x: 450, y: 290, text: 'পৃথিবী', color: '#1E3A8A', fontSize: 16, align: 'center' },
        { id: 'l2', kind: 'label', x: 450, y: 292, text: 'অভিকর্ষ (Fg)', color: '#DC2626', fontSize: 16, align: 'center' },
        { id: 'l3', kind: 'label', x: 455, y: 295, text: 'রেডিও সিগন্যাল', color: '#0369A1', fontSize: 15, align: 'center' },
      ],
    },
  ]);

  const labels = resolved[0].strokes;
  const boxes = labels.map((l) => estimateLabelBox(l));
  for (let i = 0; i < boxes.length; i += 1) {
    assert.ok(boxes[i].x1 >= 10 && boxes[i].x2 <= 890, `label ${i} horizontal bound`);
    assert.ok(boxes[i].y1 >= 10 && boxes[i].y2 <= 570, `label ${i} vertical bound`);
    for (let j = i + 1; j < boxes.length; j += 1) {
      const overlaps = !(
        boxes[i].x2 <= boxes[j].x1 ||
        boxes[j].x2 <= boxes[i].x1 ||
        boxes[i].y2 <= boxes[j].y1 ||
        boxes[j].y2 <= boxes[i].y1
      );
      assert.equal(overlaps, false, `labels ${i} and ${j} should not overlap`);
    }
  }
});

test('resolveLessonLabelCollisions snaps detached train/diagram labels back to matching leader & motion arrows', () => {
  const resolved = resolveLessonLabelCollisions([
    {
      id: 'train-step',
      stepTitle: 'বিদ্যুৎ ও বগি',
      captionBeats: ['বগি ও বিদ্যুৎ লাইন।'],
      strokes: [
        { id: 'bogie-box', kind: 'rect', x: 250, y: 280, width: 200, height: 90, color: '#1D4ED8', fill: 'rgba(29,78,216,0.12)' },
        { id: 'eng-box', kind: 'rect', x: 470, y: 270, width: 175, height: 100, color: '#1D4ED8', fill: 'rgba(29,78,216,0.12)' },
        { id: 'wire-ptr', kind: 'arrow', x1: 730, y1: 180, x2: 635, y2: 180, color: '#0284C7' },
        { id: 'bogie-ptr', kind: 'arrow', x1: 215, y1: 325, x2: 255, y2: 325, color: '#1D4ED8' },
        { id: 'motion-arrow', kind: 'arrow', x1: 290, y1: 115, x2: 610, y2: 115, color: '#15803D' },
        // Broken Gemini placement: labels dumped in the center on top of shapes!
        { id: 'wire-lbl', kind: 'label', x: 495, y: 230, text: 'বিদ্যুৎ লাইন', color: '#0284C7', fontSize: 15, align: 'center' },
        { id: 'bogie-lbl', kind: 'label', x: 430, y: 390, text: 'যাত্রীবাহী বগি', color: '#1D4ED8', fontSize: 15, align: 'center' },
        { id: 'motion-lbl', kind: 'label', x: 450, y: 325, text: 'v = s / t (গতির সূত্র)', color: '#15803D', fontSize: 15, align: 'center' },
      ],
    },
  ]);

  const byId = new Map(resolved[0].strokes.map((s) => [s.id, s]));
  const wireLbl = byId.get('wire-lbl')!;
  const bogieLbl = byId.get('bogie-lbl')!;
  const motionLbl = byId.get('motion-lbl')!;
  const wirePtr = byId.get('wire-ptr')!;
  const bogiePtr = byId.get('bogie-ptr')!;

  assert.equal(wireLbl.align, 'left');
  assert.ok((wireLbl.x ?? 0) >= (wirePtr.x1 ?? 0), 'wire label snapped right of right arrow tail');
  assert.equal(wireLbl.y, wirePtr.y1);

  assert.equal(bogieLbl.align, 'right');
  assert.ok((bogieLbl.x ?? 999) <= (bogiePtr.x1 ?? 0), 'bogie label snapped left of left arrow tail');
  assert.equal(bogieLbl.y, bogiePtr.y1);

  assert.equal(motionLbl.align, 'center');
  assert.ok((motionLbl.y ?? 999) < 115, 'velocity label moved cleanly above green motion arrow, off train shapes');

  // Re-running must be strictly idempotent
  const twice = resolveLessonLabelCollisions(resolved);
  assert.deepEqual(twice, resolved);
});

test('all SAMPLE_LIVE_SKETCHES remain well-anchored and overlap-free under resolveLessonLabelCollisions', () => {
  for (const sample of SAMPLE_LIVE_SKETCHES) {
    const resolved = resolveLessonLabelCollisions(sample.steps);
    assert.equal(resolved.length, sample.steps.length, `${sample.id} step count`);
    sample.steps.forEach((origStep, idx) => {
      const origLabels = origStep.strokes.filter((s) => s.kind === 'label');
      const newLabels = resolved[idx].strokes.filter((s) => s.kind === 'label');
      assert.equal(newLabels.length, origLabels.length);
      origLabels.forEach((ol, li) => {
        assert.ok(Math.abs((newLabels[li].x ?? 0) - (ol.x ?? 0)) <= 20, `${sample.id} step ${idx} label ${ol.id} stays near x`);
        assert.equal(newLabels[li].y, ol.y, `${sample.id} step ${idx} label ${ol.id} y preserved`);
      });
    });
    assert.deepEqual(resolveLessonLabelCollisions(resolved), resolved, `${sample.id} idempotent`);
  }
});

test('sanitizeLiveSketchLesson normalizes label aliases and auto-labels unlabeled diagram steps', () => {
  const lesson = sanitizeLiveSketchLesson(
    {
      title: 'ক্রিকেট ব্যাট ও বল',
      steps: [
        {
          stepTitle: '১. ব্যাট ও বলের সংঘর্ষ',
          captionBeats: ['ব্যাট বলে আঘাত করে।'],
          strokes: [
            { id: 'bat', kind: 'rect', x: 420, y: 210, width: 32, height: 150, color: '#B45309' },
            { id: 'lbl', kind: 'text', cx: 520, cy: 240, label: 'ব্যাট', color: '#B45309' },
          ],
        },
        {
          stepTitle: '২. বলের গতিপথ',
          captionBeats: ['বল দ্রুত ছুটে যায়।'],
          strokes: [
            { id: 'ball', kind: 'circle', cx: 360, cy: 280, r: 22, color: '#15803D' },
          ],
        },
      ],
    },
    'ক্রিকেট ব্যাট ও বল',
    'bn'
  );

  // Alias `kind: 'text'` + `label` + `cx/cy` normalizes cleanly to `kind: 'label'`
  const aliased = lesson.steps[0].strokes.find((s) => s.id === 'lbl');
  assert.ok(aliased);
  assert.equal(aliased.kind, 'label');
  assert.equal(aliased.text, 'ব্যাট');
  assert.equal(aliased.x, 520);
  assert.equal(aliased.y, 240);

  // Unlabeled diagram step automatically gets a margin label + leader arrow
  const step2 = lesson.steps[1];
  const autoLabels = step2.strokes.filter((s) => s.kind === 'label');
  const autoArrows = step2.strokes.filter((s) => s.kind === 'arrow');
  assert.equal(autoLabels.length, 1);
  assert.equal(autoLabels[0].text, 'বলের গতিপথ');
  assert.equal(autoArrows.length, 1);
});

test('sanitizeLiveSketchLesson preserves teacher slide mode fields without auto-adding strokes', () => {
  const lesson = sanitizeLiveSketchLesson(
    {
      title: 'নিউটনের গতিসূত্র',
      steps: [
        {
          stepTitle: 'ভরবেগ সংরক্ষণ সূত্র',
          visualMode: 'slide',
          slideSubtitle: 'বাহ্যিক বল শূন্য হলে মোট ভরবেগ অপরিবর্তিত থাকে',
          slidePoints: ['প্রাথমিক ভরবেগ = শেষ ভরবেগ', 'm1*v1 + m2*v2 = m1*v1\' + m2*v2\''],
          slideHighlight: 'রকেট ও বন্দুকের পশ্চাৎবেগ এই সূত্র মেনে চলে',
          captionBeats: ['এবার স্লাইড থেকে মূল সূত্রটি বুঝে নিই।'],
          strokes: [],
        },
      ],
    },
    'নিউটনের গতিসূত্র',
    'bn'
  );

  const slide = lesson.steps[0];
  assert.equal(slide.visualMode, 'slide');
  assert.equal(slide.strokes.length, 0);
  assert.equal(slide.slideSubtitle, 'বাহ্যিক বল শূন্য হলে মোট ভরবেগ অপরিবর্তিত থাকে');
  assert.equal(slide.slidePoints?.length, 2);
  assert.equal(slide.slideHighlight, 'রকেট ও বন্দুকের পশ্চাৎবেগ এই সূত্র মেনে চলে');
});

test('sanitizeLiveSketchLesson auto-clears colliding objects into separate clean frames and trims dangling conjunctions', () => {
  const lesson = sanitizeLiveSketchLesson(
    {
      title: 'ট্রেন বনাম বাস',
      steps: [
        {
          stepTitle: '২. আধুনিক ট্রেনের ইঞ্জিন ও গতি',
          captionBeats: ['ট্রেনের বডি।'],
          strokes: [
            { id: 'tr-body', kind: 'rect', x: 280, y: 260, width: 320, height: 100, color: '#1D4ED8' },
            { id: 'tr-win', kind: 'rect', x: 310, y: 280, width: 100, height: 48, color: '#0284C7' },
          ],
        },
        {
          stepTitle: '৩. বাসের গতি ও সীমাবদ্ধতা',
          captionBeats: ['বাসের বডি।'],
          // AI forgot clearPrevious: true and painted yellow bus right on top of blue train!
          strokes: [
            { id: 'bs-body', kind: 'rect', x: 295, y: 255, width: 290, height: 95, color: '#B45309' },
            { id: 'bs-win', kind: 'rect', x: 325, y: 272, width: 110, height: 50, color: '#0284C7' },
          ],
        },
      ],
    },
    'ট্রেন বনাম বাস',
    'bn'
  );

  // Overlapping bus step MUST auto-clear the previous train frame!
  assert.equal(lesson.steps[0].clearPrevious, false);
  assert.equal(lesson.steps[1].clearPrevious, true);

  // Auto-label must NOT leave a dangling "ও" at the end
  const trainAutoLbl = lesson.steps[0].strokes.find((s) => s.kind === 'label');
  assert.ok(trainAutoLbl?.text);
  assert.equal(trainAutoLbl.text.endsWith(' ও'), false);
});

test('sanitizeLiveSketchLesson auto-clears large GPU PCB container overlapping Desktop Motherboard frame', () => {
  const lesson = sanitizeLiveSketchLesson(
    {
      title: 'GPU ও ডেস্কটপ কম্পিউটার',
      steps: [
        {
          stepTitle: '১. ডেস্কটপ কম্পিউটারের মূল কাঠামো',
          captionBeats: ['কেস ও মাদারবোর্ড।'],
          strokes: [
            { id: 'case', kind: 'rect', x: 290, y: 120, width: 320, height: 360, color: '#1D4ED8' },
            { id: 'mobo', kind: 'rect', x: 318, y: 155, width: 264, height: 290, color: '#15803D' },
          ],
        },
        {
          stepTitle: '৩. জিপিইউ-এর অভ্যন্তরীণ আর্কিটেকচার',
          captionBeats: ['জিপিইউ পিসিবি।'],
          // Single large GPU container drawn smack over Motherboard!
          strokes: [
            { id: 'gpu-pcb', kind: 'rect', x: 270, y: 205, width: 360, height: 190, color: '#10B981' },
            { id: 'gpu-die', kind: 'rect', x: 420, y: 265, width: 62, height: 62, color: '#EC4899' },
          ],
        },
      ],
    },
    'GPU ও ডেস্কটপ',
    'bn'
  );

  assert.equal(lesson.steps[0].clearPrevious, false);
  assert.equal(lesson.steps[1].clearPrevious, true);
});




