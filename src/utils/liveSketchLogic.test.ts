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
  assert.equal(getCumulativeStaticStrokes(lesson, 3).length, 1);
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
