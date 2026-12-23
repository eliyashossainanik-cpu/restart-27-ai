import {
  SKETCH_CANVAS_HEIGHT,
  SKETCH_CANVAS_WIDTH,
  type LiveSketchLesson,
  type SketchPrimitive,
  type SketchPrimitiveKind,
  type SketchStep,
} from '../types/liveSketch';
import type { Language } from '../types/studio';

const VALID_KINDS = new Set<SketchPrimitiveKind>([
  'line',
  'arrow',
  'rect',
  'circle',
  'ellipse',
  'polyline',
  'polygon',
  'curve',
  'path',
  'label',
]);

const DEFAULT_INK = '#1D4ED8';
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.max(min, Math.min(max, n));
}

function safeColor(value: unknown, fallback = DEFAULT_INK): string {
  if (typeof value === 'string' && HEX_COLOR_RE.test(value.trim())) return value.trim();
  return fallback;
}

function safePoints(raw: unknown): [number, number][] {
  if (!Array.isArray(raw)) return [];
  const out: [number, number][] = [];
  for (const pt of raw) {
    if (Array.isArray(pt) && pt.length >= 2) {
      out.push([
        clampNum(pt[0], 14, SKETCH_CANVAS_WIDTH - 14, 300),
        clampNum(pt[1], 14, SKETCH_CANVAS_HEIGHT - 14, 220),
      ]);
    }
  }
  return out.slice(0, 24);
}

const LABEL_KIND_ALIASES = new Set([
  'label',
  'text',
  'caption',
  'heading',
  'annotation',
  'badge',
  'title',
]);

function cleanShortLabel(rawTitle: string): string {
  const stripped = rawTitle.replace(/^[০-৯0-9]+[.)]\s*/, '').trim();
  if (!stripped) return '';
  const words = stripped.split(/\s+/);
  let out = '';
  for (const w of words) {
    const next = out ? `${out} ${w}` : w;
    if (next.length > 26 && out) break;
    out = next;
  }
  // Drop dangling conjunctions / separators (e.g. "আধুনিক ট্রেনের ইঞ্জিন ও" -> "আধুনিক ট্রেনের ইঞ্জিন")
  return out.replace(/\s+(?:ও|এবং|আর|বা|and|or|of|to|for|the|in|on|with|by)$/i, '').replace(/[:;,—–-]+$/, '').trim();
}

interface BBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function getPrimitiveBodyBox(p: SketchPrimitive): BBox | null {
  if (p.kind === 'rect') {
    const w = p.width ?? 0;
    const h = p.height ?? 0;
    if (w < 60 && h < 45) return null; // ignore tiny windows/badges
    const x1 = p.x ?? 0;
    const y1 = p.y ?? 0;
    return { x1, y1, x2: x1 + w, y2: y1 + h };
  }
  if (p.kind === 'circle') {
    const r = p.r ?? 0;
    if (r < 30) return null;
    const cx = p.cx ?? 0;
    const cy = p.cy ?? 0;
    return { x1: cx - r, y1: cy - r, x2: cx + r, y2: cy + r };
  }
  if (p.kind === 'ellipse') {
    const rx = p.r ?? 0;
    const ry = p.ry ?? rx;
    if (rx < 35 && ry < 35) return null;
    const cx = p.cx ?? 0;
    const cy = p.cy ?? 0;
    return { x1: cx - rx, y1: cy - ry, x2: cx + rx, y2: cy + ry };
  }
  if (p.kind === 'path' && p.d) {
    const nums = p.d.match(/-?\d+(?:\.\d+)?/g);
    if (!nums || nums.length < 4) return null;
    let x1 = Infinity;
    let y1 = Infinity;
    let x2 = -Infinity;
    let y2 = -Infinity;
    for (let i = 0; i + 1 < nums.length; i += 2) {
      const x = Number(nums[i]);
      const y = Number(nums[i + 1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (x < 0 || x > SKETCH_CANVAS_WIDTH || y < 0 || y > SKETCH_CANVAS_HEIGHT) continue;
      if (x < x1) x1 = x;
      if (y < y1) y1 = y;
      if (x > x2) x2 = x;
      if (y > y2) y2 = y;
    }
    if (!Number.isFinite(x1) || x2 - x1 < 70 || y2 - y1 < 35) return null;
    return { x1, y1, x2, y2 };
  }
  if ((p.kind === 'polygon' || p.kind === 'polyline') && p.points && p.points.length >= 3) {
    let x1 = Infinity;
    let y1 = Infinity;
    let x2 = -Infinity;
    let y2 = -Infinity;
    for (const [x, y] of p.points) {
      if (x < x1) x1 = x;
      if (y < y1) y1 = y;
      if (x > x2) x2 = x;
      if (y > y2) y2 = y;
    }
    if (x2 - x1 < 65 || y2 - y1 < 35) return null;
    return { x1, y1, x2, y2 };
  }
  return null;
}

function getLargestBodyBox(strokes: SketchPrimitive[]): BBox | null {
  let best: BBox | null = null;
  let bestArea = 0;
  for (const s of strokes) {
    const box = getPrimitiveBodyBox(s);
    if (!box) continue;
    const area = Math.max(0, box.x2 - box.x1) * Math.max(0, box.y2 - box.y1);
    if (area > bestArea) {
      bestArea = area;
      best = box;
    }
  }
  return best;
}

function boxOverlapRatio(a: BBox, b: BBox): number {
  const ix = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1));
  const iy = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  const inter = ix * iy;
  if (inter <= 0) return 0;
  const areaA = Math.max(1, (a.x2 - a.x1) * (a.y2 - a.y1));
  const areaB = Math.max(1, (b.x2 - b.x1) * (b.y2 - b.y1));
  return inter / Math.min(areaA, areaB);
}

/**
 * Prevents distinct AI-drawn objects from piling on top of each other in the center
 * (e.g. drawing a yellow bus directly over a blue train when clearPrevious was omitted).
 */
export function autoSeparateOverlappingFrames(steps: SketchStep[]): SketchStep[] {
  const result = steps.map((s) => ({ ...s }));
  let activeBodyBoxes: BBox[] = [];
  let activeGeometryCount = 0;

  for (let i = 0; i < result.length; i++) {
    const step = result[i];
    if (step.visualMode === 'slide' || step.strokes.length === 0) continue;

    const stepGeometryCount = step.strokes.filter((s) => s.kind !== 'label').length;

    if (step.clearPrevious) {
      activeBodyBoxes = [];
      activeGeometryCount = 0;
    } else if (activeBodyBoxes.length > 0) {
      const stepMainBox = getLargestBodyBox(step.strokes);
      const stepBodyCount = step.strokes.filter((s) => getPrimitiveBodyBox(s) !== null).length;
      const stepMainArea = stepMainBox
        ? (stepMainBox.x2 - stepMainBox.x1) * (stepMainBox.y2 - stepMainBox.y1)
        : 0;

      // Clear automatically if:
      // 1) Step introduces a large new container shape (e.g. GPU card over Motherboard) overlapping an active body box >= 35%
      // 2) Step introduces 2+ body shapes colliding >= 40% with an active body box (e.g. yellow bus over blue train)
      // 3) Frame is already crowded (>= 10 active shapes) and this step draws another distinct body shape
      const maxOverlap = stepMainBox
        ? Math.max(...activeBodyBoxes.map((prevBox) => boxOverlapRatio(stepMainBox, prevBox)))
        : 0;
      const largeContainerCollision = stepMainArea >= 18000 && maxOverlap >= 0.35;
      const multiBodyCollision = stepBodyCount >= 2 && maxOverlap >= 0.4;
      const crowdedBoardReset = activeGeometryCount >= 10 && stepBodyCount >= 1;

      if (largeContainerCollision || multiBodyCollision || crowdedBoardReset) {
        step.clearPrevious = true;
        activeBodyBoxes = [];
        activeGeometryCount = 0;
      }
    }

    const nextBox = getLargestBodyBox(step.strokes);
    if (nextBox) activeBodyBoxes.push(nextBox);
    activeGeometryCount += stepGeometryCount;
  }

  return result;
}

export function sanitizePrimitive(raw: unknown, idx: number): SketchPrimitive | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawKind = typeof obj.kind === 'string' ? obj.kind.trim().toLowerCase() : '';
  const normalizedKind = LABEL_KIND_ALIASES.has(rawKind) ? 'label' : rawKind;
  const kind = VALID_KINDS.has(normalizedKind as SketchPrimitiveKind)
    ? (normalizedKind as SketchPrimitiveKind)
    : null;
  if (!kind) return null;

  const base: SketchPrimitive = {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `p-${idx}`,
    kind,
    color: safeColor(obj.color, kind === 'label' ? '#1E293B' : DEFAULT_INK),
    strokeWidth: clampNum(obj.strokeWidth, 1.2, 6, 2.6),
    dashed: Boolean(obj.dashed),
    flow: Boolean(obj.flow),
    durationMs: clampNum(obj.durationMs, 160, 1600, kind === 'label' ? 280 : 520),
  };

  if (typeof obj.fill === 'string' && obj.fill.trim()) {
    const f = obj.fill.trim();
    if (HEX_COLOR_RE.test(f) || f.startsWith('rgba(')) {
      base.fill = f;
    }
  }

  switch (kind) {
    case 'line':
    case 'arrow':
      base.x1 = clampNum(obj.x1, 14, SKETCH_CANVAS_WIDTH - 14, 240);
      base.y1 = clampNum(obj.y1, 14, SKETCH_CANVAS_HEIGHT - 14, 290);
      base.x2 = clampNum(obj.x2, 14, SKETCH_CANVAS_WIDTH - 14, 620);
      base.y2 = clampNum(obj.y2, 14, SKETCH_CANVAS_HEIGHT - 14, 290);
      return base;
    case 'curve':
      base.x1 = clampNum(obj.x1, 14, SKETCH_CANVAS_WIDTH - 14, 260);
      base.y1 = clampNum(obj.y1, 14, SKETCH_CANVAS_HEIGHT - 14, 320);
      base.cx = clampNum(obj.cx, 14, SKETCH_CANVAS_WIDTH - 14, 450);
      base.cy = clampNum(obj.cy, 14, SKETCH_CANVAS_HEIGHT - 14, 200);
      base.x2 = clampNum(obj.x2, 14, SKETCH_CANVAS_WIDTH - 14, 640);
      base.y2 = clampNum(obj.y2, 14, SKETCH_CANVAS_HEIGHT - 14, 320);
      return base;
    case 'rect':
      base.x = clampNum(obj.x, 14, SKETCH_CANVAS_WIDTH - 40, 360);
      base.y = clampNum(obj.y, 14, SKETCH_CANVAS_HEIGHT - 40, 200);
      base.width = clampNum(obj.width, 16, SKETCH_CANVAS_WIDTH - 40, 140);
      base.height = clampNum(obj.height, 14, SKETCH_CANVAS_HEIGHT - 40, 80);
      base.rx = clampNum(obj.rx, 0, 24, 6);
      return base;
    case 'circle':
      base.cx = clampNum(obj.cx, 24, SKETCH_CANVAS_WIDTH - 24, 450);
      base.cy = clampNum(obj.cy, 24, SKETCH_CANVAS_HEIGHT - 24, 290);
      base.r = clampNum(obj.r, 6, 220, 60);
      return base;
    case 'ellipse':
      base.cx = clampNum(obj.cx, 24, SKETCH_CANVAS_WIDTH - 24, 450);
      base.cy = clampNum(obj.cy, 24, SKETCH_CANVAS_HEIGHT - 24, 290);
      base.r = clampNum(obj.r, 8, 340, 120);
      base.ry = clampNum(obj.ry, 8, 220, 72);
      return base;
    case 'polyline':
    case 'polygon': {
      const pts = safePoints(obj.points);
      if (pts.length < 2) return null;
      base.points = pts;
      return base;
    }
    case 'path': {
      const rawD = typeof obj.d === 'string' ? obj.d.trim().slice(0, 1200) : '';
      if (!rawD || !/^[MLCQZHVSTmlcqzhvst0-9.,\s+-]+$/.test(rawD)) return null;
      base.d = rawD;
      return base;
    }
    case 'label': {
      const rawText =
        typeof obj.text === 'string'
          ? obj.text
          : typeof obj.label === 'string'
            ? obj.label
            : typeof obj.name === 'string'
              ? obj.name
              : '';
      const text = rawText.trim().slice(0, 64);
      if (!text) return null;
      base.text = text;
      const lx = typeof obj.x === 'number' ? obj.x : typeof obj.cx === 'number' ? obj.cx : 450;
      const ly = typeof obj.y === 'number' ? obj.y : typeof obj.cy === 'number' ? obj.cy : 290;
      base.x = clampNum(lx, 18, SKETCH_CANVAS_WIDTH - 18, 450);
      base.y = clampNum(ly, 24, SKETCH_CANVAS_HEIGHT - 20, 290);
      base.fontSize = clampNum(obj.fontSize, 13, 28, 16);
      base.align =
        obj.align === 'left' || obj.align === 'right' || obj.align === 'center'
          ? obj.align
          : 'center';
      return base;
    }
  }
}

export function sanitizeLiveSketchLesson(
  raw: unknown,
  fallbackQuestion: string,
  language: Language
): LiveSketchLesson {
  const data = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawSteps = Array.isArray(data.steps) ? data.steps : [];

  const steps: SketchStep[] = [];
  rawSteps.slice(0, 8).forEach((stepRaw, sIdx) => {
    if (!stepRaw || typeof stepRaw !== 'object') return;
    const sObj = stepRaw as Record<string, unknown>;
    const rawStrokes = Array.isArray(sObj.strokes) ? sObj.strokes : [];
    const strokes: SketchPrimitive[] = [];
    rawStrokes.slice(0, 28).forEach((st, pIdx) => {
      const clean = sanitizePrimitive(st, pIdx);
      if (clean) strokes.push(clean);
    });

    const beats = Array.isArray(sObj.captionBeats)
      ? sObj.captionBeats
          .filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
          .map((b) => b.trim())
          .slice(0, 4)
      : [];

    if (beats.length === 0 && typeof sObj.caption === 'string' && sObj.caption.trim()) {
      beats.push(sObj.caption.trim());
    }

    const rawTitle =
      typeof sObj.stepTitle === 'string' && sObj.stepTitle.trim()
        ? sObj.stepTitle.trim()
        : language === 'bn'
          ? `ধাপ ${sIdx + 1}`
          : `Step ${sIdx + 1}`;

    const visualMode: 'diagram' | 'slide' =
      sObj.visualMode === 'slide' ? 'slide' : 'diagram';
    const slideSubtitle =
      typeof sObj.slideSubtitle === 'string' && sObj.slideSubtitle.trim()
        ? sObj.slideSubtitle.trim().slice(0, 180)
        : undefined;
    const slidePoints = Array.isArray(sObj.slidePoints)
      ? sObj.slidePoints
          .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
          .map((p) => p.trim().slice(0, 220))
          .slice(0, 6)
      : undefined;
    const slideHighlight =
      typeof sObj.slideHighlight === 'string' && sObj.slideHighlight.trim()
        ? sObj.slideHighlight.trim().slice(0, 200)
        : undefined;

    // Safety net: if a diagram step drew shapes/arrows but omitted every `label`, add a neat margin label + leader arrow
    const hasDiagramGeometry =
      visualMode === 'diagram' &&
      strokes.some(
        (st) =>
          st.kind === 'circle' ||
          st.kind === 'ellipse' ||
          st.kind === 'rect' ||
          st.kind === 'path' ||
          st.kind === 'arrow'
      );
    if (hasDiagramGeometry && !strokes.some((st) => st.kind === 'label')) {
      const shortLabel = cleanShortLabel(rawTitle);
      const firstArrow = strokes.find((st) => st.kind === 'arrow');
      if (shortLabel) {
        if (firstArrow && typeof firstArrow.x1 === 'number' && typeof firstArrow.y1 === 'number') {
          const isLeft = firstArrow.x1 < SKETCH_CANVAS_WIDTH / 2;
          strokes.push({
            id: `auto-lbl-${sIdx + 1}`,
            kind: 'label',
            text: shortLabel,
            x: isLeft ? Math.max(24, firstArrow.x1 - 12) : Math.min(SKETCH_CANVAS_WIDTH - 24, firstArrow.x1 + 12),
            y: clampNum(firstArrow.y1, 44, SKETCH_CANVAS_HEIGHT - 44, 180),
            color: firstArrow.color || '#1E293B',
            fontSize: 15,
            align: isLeft ? 'right' : 'left',
            durationMs: 280,
          });
        } else {
          const primary = strokes.find(
            (st) => st.kind === 'circle' || st.kind === 'ellipse' || st.kind === 'rect'
          );
          const targetX =
            primary?.kind === 'rect'
              ? (primary.x ?? 380) + (primary.width ?? 80) / 2
              : (primary?.cx ?? 450);
          const targetY =
            primary?.kind === 'rect'
              ? (primary.y ?? 240) + (primary.height ?? 60) / 2
              : (primary?.cy ?? 260);
          const placeLeft = sIdx % 2 === 0;
          const tailY = clampNum(120 + (sIdx % 4) * 76, 84, 430, 180);
          const color = primary?.color || DEFAULT_INK;
          strokes.push({
            id: `auto-ptr-${sIdx + 1}`,
            kind: 'arrow',
            x1: placeLeft ? 222 : 678,
            y1: tailY,
            x2: clampNum(targetX + (placeLeft ? -36 : 36), 260, 640, targetX),
            y2: clampNum(targetY, 72, 470, targetY),
            color,
            strokeWidth: 2,
            durationMs: 360,
          });
          strokes.push({
            id: `auto-lbl-${sIdx + 1}`,
            kind: 'label',
            text: shortLabel,
            x: placeLeft ? 208 : 692,
            y: tailY,
            color,
            fontSize: 15,
            align: placeLeft ? 'right' : 'left',
            durationMs: 280,
          });
        }
      }
    }

    steps.push({
      id: typeof sObj.id === 'string' && sObj.id.trim() ? sObj.id.trim() : `step-${sIdx + 1}`,
      stepTitle: rawTitle,
      captionBeats:
        beats.length > 0
          ? beats
          : [
              language === 'bn'
                ? 'এই ধাপটি মনোযোগ দিয়ে লক্ষ্য করো।'
                : 'Observe this step carefully on the board.',
            ],
      noteText: typeof sObj.noteText === 'string' ? sObj.noteText.trim() : undefined,
      keyConcept: typeof sObj.keyConcept === 'string' ? sObj.keyConcept.trim() : undefined,
      detailText: typeof sObj.detailText === 'string' ? sObj.detailText.trim() : undefined,
      exampleText: typeof sObj.exampleText === 'string' ? sObj.exampleText.trim() : undefined,
      formula: typeof sObj.formula === 'string' ? sObj.formula.trim() : undefined,
      teacherTip: typeof sObj.teacherTip === 'string' ? sObj.teacherTip.trim() : undefined,
      durationSec:
        typeof sObj.durationSec === 'number' && Number.isFinite(sObj.durationSec)
          ? Math.max(4, Math.min(20, Math.round(sObj.durationSec)))
          : undefined,
      clearPrevious: Boolean(sObj.clearPrevious),
      visualMode,
      slideSubtitle,
      slidePoints: slidePoints && slidePoints.length > 0 ? slidePoints : undefined,
      slideHighlight,
      strokes,
    });
  });

  if (steps.length === 0) {
    steps.push({
      id: 'step-1',
      stepTitle: language === 'bn' ? 'মূল ধারণা' : 'Core Idea',
      captionBeats: [
        language === 'bn'
          ? `${fallbackQuestion} — ধাপে ধাপে বোঝানো হচ্ছে।`
          : `Breaking down "${fallbackQuestion}" step by step.`,
      ],
      strokes: [
        { id: 'fb-box', kind: 'rect', x: 180, y: 150, width: 240, height: 110, rx: 10, color: '#1D4ED8' },
        {
          id: 'fb-lbl',
          kind: 'label',
          x: 300,
          y: 210,
          text: fallbackQuestion.slice(0, 28),
          color: '#1E293B',
          fontSize: 18,
          align: 'center',
        },
      ],
    });
  }

  const separatedSteps = autoSeparateOverlappingFrames(steps);
  const cleanSteps = resolveLessonLabelCollisions(separatedSteps);

  return {
    id: `sketch-${Date.now()}`,
    question: fallbackQuestion.trim(),
    title:
      typeof data.title === 'string' && data.title.trim()
        ? data.title.trim()
        : fallbackQuestion.trim(),
    subjectTag:
      typeof data.subjectTag === 'string' && data.subjectTag.trim()
        ? data.subjectTag.trim()
        : language === 'bn'
          ? 'প্রশ্ন ও উত্তর'
          : 'Q & A',
    language,
    summary: typeof data.summary === 'string' ? data.summary.trim() : '',
    steps: cleanSteps,
    noteBullets: Array.isArray(data.noteBullets)
      ? data.noteBullets.filter((b): b is string => typeof b === 'string' && b.trim().length > 0).slice(0, 8)
      : [],
    formulas: Array.isArray(data.formulas)
      ? data.formulas
          .filter(
            (f): f is { expression: string; meaning: string } =>
              Boolean(f && typeof f === 'object' && typeof (f as Record<string, unknown>).expression === 'string')
          )
          .slice(0, 5)
      : [],
    flashcards: Array.isArray(data.flashcards)
      ? data.flashcards
          .filter(
            (c): c is { front: string; back: string } =>
              Boolean(c && typeof c === 'object' && typeof (c as Record<string, unknown>).front === 'string')
          )
          .slice(0, 6)
      : [],
  };
}

export interface StepTimingEntry {
  primitive: SketchPrimitive;
  startMs: number;
  endMs: number;
}

export interface StepTimeline {
  entries: StepTimingEntry[];
  totalDrawMs: number;
  totalDurationMs: number;
  beatRanges: { text: string; startMs: number; endMs: number }[];
}

export function computeStepTimeline(step: SketchStep): StepTimeline {
  let cursor = 150;
  const entries: StepTimingEntry[] = [];
  for (const primitive of step.strokes) {
    const dur = primitive.durationMs ?? (primitive.kind === 'label' ? 320 : 620);
    entries.push({
      primitive,
      startMs: cursor,
      endMs: cursor + dur,
    });
    cursor += dur + (primitive.kind === 'label' ? 90 : 120);
  }
  const totalDrawMs = cursor;

  // Reading pace: allow generous time so voiceover + caption feel calm and clear
  const minBeatReadMs = step.captionBeats.reduce(
    (sum, beat) => sum + Math.max(2400, beat.length * 68),
    0
  );
  const totalDurationMs = Math.max(totalDrawMs + 950, minBeatReadMs);

  const totalChars = step.captionBeats.reduce((acc, b) => acc + Math.max(10, b.length), 0);
  let beatCursor = 0;
  const beatRanges = step.captionBeats.map((text, idx) => {
    const share = Math.max(10, text.length) / Math.max(1, totalChars);
    const startMs = beatCursor;
    const endMs =
      idx === step.captionBeats.length - 1
        ? totalDurationMs
        : Math.round(beatCursor + share * totalDurationMs);
    beatCursor = endMs;
    return { text, startMs, endMs };
  });

  return { entries, totalDrawMs, totalDurationMs, beatRanges };
}

export function getActiveCaptionBeat(timeline: StepTimeline, elapsedMs: number): string {
  for (const range of timeline.beatRanges) {
    if (elapsedMs >= range.startMs && elapsedMs < range.endMs) {
      return range.text;
    }
  }
  return timeline.beatRanges[timeline.beatRanges.length - 1]?.text ?? '';
}

export function getCumulativeStaticStrokes(
  lesson: LiveSketchLesson,
  stepIndex: number
): SketchPrimitive[] {
  const safeIdx = Math.max(0, Math.min(lesson.steps.length - 1, stepIndex));
  if (lesson.steps[safeIdx]?.clearPrevious) return [];

  let start = 0;
  for (let i = safeIdx; i >= 0; i--) {
    if (lesson.steps[i]?.clearPrevious) {
      start = i;
      break;
    }
  }

  const out: SketchPrimitive[] = [];
  for (let i = start; i < safeIdx; i++) {
    out.push(...lesson.steps[i].strokes);
  }
  return out;
}

export function getPrimitiveLength(p: SketchPrimitive): number {
  switch (p.kind) {
    case 'line':
    case 'arrow':
      return Math.hypot((p.x2 ?? 0) - (p.x1 ?? 0), (p.y2 ?? 0) - (p.y1 ?? 0));
    case 'rect':
      return 2 * ((p.width ?? 0) + (p.height ?? 0));
    case 'circle':
      return 2 * Math.PI * (p.r ?? 0);
    case 'ellipse': {
      const a = p.r ?? 0;
      const b = p.ry ?? a;
      return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
    }
    case 'curve': {
      const x1 = p.x1 ?? 0;
      const y1 = p.y1 ?? 0;
      const cx = p.cx ?? 0;
      const cy = p.cy ?? 0;
      const x2 = p.x2 ?? 0;
      const y2 = p.y2 ?? 0;
      return Math.hypot(cx - x1, cy - y1) + Math.hypot(x2 - cx, y2 - cy);
    }
    case 'polyline':
    case 'polygon': {
      const pts = p.points ?? [];
      if (pts.length < 2) return 0;
      let total = 0;
      for (let i = 1; i < pts.length; i++) {
        total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      }
      if (p.kind === 'polygon' && pts.length > 2) {
        total += Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]);
      }
      return total;
    }
    case 'path':
      return Math.max(80, (p.d?.length ?? 0) * 3);
    case 'label':
      return (p.text?.length ?? 0) * 8;
  }
}

export function samplePrimitivePoint(
  p: SketchPrimitive,
  progress: number
): { x: number; y: number } | null {
  const t = Math.max(0, Math.min(1, progress));
  switch (p.kind) {
    case 'line':
    case 'arrow':
      return {
        x: (p.x1 ?? 0) + ((p.x2 ?? 0) - (p.x1 ?? 0)) * t,
        y: (p.y1 ?? 0) + ((p.y2 ?? 0) - (p.y1 ?? 0)) * t,
      };
    case 'curve': {
      const u = 1 - t;
      return {
        x: u * u * (p.x1 ?? 0) + 2 * u * t * (p.cx ?? 0) + t * t * (p.x2 ?? 0),
        y: u * u * (p.y1 ?? 0) + 2 * u * t * (p.cy ?? 0) + t * t * (p.y2 ?? 0),
      };
    }
    case 'circle': {
      const angle = -Math.PI / 2 + t * Math.PI * 2;
      return {
        x: (p.cx ?? 0) + Math.cos(angle) * (p.r ?? 0),
        y: (p.cy ?? 0) + Math.sin(angle) * (p.r ?? 0),
      };
    }
    case 'ellipse': {
      const angle = -Math.PI / 2 + t * Math.PI * 2;
      return {
        x: (p.cx ?? 0) + Math.cos(angle) * (p.r ?? 0),
        y: (p.cy ?? 0) + Math.sin(angle) * (p.ry ?? p.r ?? 0),
      };
    }
    case 'rect': {
      const x = p.x ?? 0;
      const y = p.y ?? 0;
      const w = p.width ?? 0;
      const h = p.height ?? 0;
      const perim = 2 * (w + h);
      let d = t * perim;
      if (d <= w) return { x: x + d, y };
      d -= w;
      if (d <= h) return { x: x + w, y: y + d };
      d -= h;
      if (d <= w) return { x: x + w - d, y: y + h };
      d -= w;
      return { x, y: y + h - d };
    }
    case 'polyline':
    case 'polygon': {
      const pts = p.points ?? [];
      if (pts.length === 0) return null;
      const seq = p.kind === 'polygon' && pts.length > 2 ? [...pts, pts[0]] : pts;
      const segLengths: number[] = [];
      let total = 0;
      for (let i = 1; i < seq.length; i++) {
        const len = Math.hypot(seq[i][0] - seq[i - 1][0], seq[i][1] - seq[i - 1][1]);
        segLengths.push(len);
        total += len;
      }
      if (total <= 0) return { x: seq[0][0], y: seq[0][1] };
      let dist = t * total;
      for (let i = 0; i < segLengths.length; i++) {
        if (dist <= segLengths[i] || i === segLengths.length - 1) {
          const frac = segLengths[i] > 0 ? dist / segLengths[i] : 1;
          return {
            x: seq[i][0] + (seq[i + 1][0] - seq[i][0]) * frac,
            y: seq[i][1] + (seq[i + 1][1] - seq[i][1]) * frac,
          };
        }
        dist -= segLengths[i];
      }
      return { x: seq[seq.length - 1][0], y: seq[seq.length - 1][1] };
    }
    case 'path':
    case 'label':
      return null;
  }
}

export interface LabelBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export function estimateLabelBox(p: SketchPrimitive): LabelBox {
  const text = p.text ?? '';
  const fsize = p.fontSize ?? 16;
  const hasBengali = /[\u0980-\u09FF]/.test(text);
  const avgCharW = fsize * (hasBengali ? 0.72 : 0.62);
  const textW = Math.max(28, text.length * avgCharW);
  const padX = 11;
  const boxW = textW + padX * 2;
  const boxH = fsize + 14;
  const x = p.x ?? SKETCH_CANVAS_WIDTH / 2;
  const y = p.y ?? SKETCH_CANVAS_HEIGHT / 2;
  const align = p.align ?? 'center';
  const x1 = align === 'left' ? x - padX : align === 'right' ? x - textW - padX : x - boxW / 2;
  return {
    x1,
    y1: y - boxH / 2,
    x2: x1 + boxW,
    y2: y + boxH / 2,
  };
}

function boxesOverlap(a: LabelBox, b: LabelBox, gapX = 18, gapY = 14): boolean {
  return !(
    a.x2 + gapX <= b.x1 ||
    b.x2 + gapX <= a.x1 ||
    a.y2 + gapY <= b.y1 ||
    b.y2 + gapY <= a.y1
  );
}

function extractSvgPathBounds(d: string): LabelBox | null {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens || tokens.length === 0) return null;

  let cmd = '';
  let i = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const mark = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  const nextNum = (): number | null => {
    if (i >= tokens.length || /^[a-zA-Z]$/.test(tokens[i])) return null;
    const v = Number(tokens[i++]);
    return Number.isFinite(v) ? v : null;
  };

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      cmd = tokens[i++];
      if (cmd === 'Z' || cmd === 'z') {
        cx = sx;
        cy = sy;
        continue;
      }
    }
    if (!cmd) {
      i += 1;
      continue;
    }

    const rel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    if (upper === 'M' || upper === 'L' || upper === 'T') {
      const x = nextNum();
      const y = nextNum();
      if (x === null || y === null) break;
      cx = rel ? cx + x : x;
      cy = rel ? cy + y : y;
      if (upper === 'M') {
        sx = cx;
        sy = cy;
        cmd = rel ? 'l' : 'L';
      }
      mark(cx, cy);
    } else if (upper === 'H') {
      const x = nextNum();
      if (x === null) break;
      cx = rel ? cx + x : x;
      mark(cx, cy);
    } else if (upper === 'V') {
      const y = nextNum();
      if (y === null) break;
      cy = rel ? cy + y : y;
      mark(cx, cy);
    } else if (upper === 'Q' || upper === 'S') {
      const x1 = nextNum();
      const y1 = nextNum();
      const x2 = nextNum();
      const y2 = nextNum();
      if (x1 === null || y1 === null || x2 === null || y2 === null) break;
      mark(rel ? cx + x1 : x1, rel ? cy + y1 : y1);
      cx = rel ? cx + x2 : x2;
      cy = rel ? cy + y2 : y2;
      mark(cx, cy);
    } else if (upper === 'C') {
      const x1 = nextNum();
      const y1 = nextNum();
      const x2 = nextNum();
      const y2 = nextNum();
      const x3 = nextNum();
      const y3 = nextNum();
      if (x1 === null || y1 === null || x2 === null || y2 === null || x3 === null || y3 === null) break;
      mark(rel ? cx + x1 : x1, rel ? cy + y1 : y1);
      mark(rel ? cx + x2 : x2, rel ? cy + y2 : y2);
      cx = rel ? cx + x3 : x3;
      cy = rel ? cy + y3 : y3;
      mark(cx, cy);
    } else if (upper === 'A') {
      const rx = nextNum();
      const ry = nextNum();
      const rot = nextNum();
      const large = nextNum();
      const sweep = nextNum();
      const x = nextNum();
      const y = nextNum();
      if (rx === null || ry === null || rot === null || large === null || sweep === null || x === null || y === null) {
        break;
      }
      cx = rel ? cx + x : x;
      cy = rel ? cy + y : y;
      mark(cx, cy);
    } else {
      i += 1;
    }
  }

  if (!Number.isFinite(minX) || !Number.isFinite(maxX)) return null;
  return { x1: minX, y1: minY, x2: maxX, y2: maxY };
}

function isFormulaContainerRect(p: SketchPrimitive): boolean {
  if (p.kind !== 'rect') return false;
  const w = p.width ?? 0;
  const h = p.height ?? 0;
  const x = p.x ?? 0;
  if (/(eq|law|formula)/i.test(p.id)) return true;
  return w >= 120 && h >= 40 && h <= 96 && (x <= 95 || x + w >= 640);
}

function extractSolidShapeBox(p: SketchPrimitive): LabelBox | null {
  switch (p.kind) {
    case 'rect': {
      const x1 = p.x ?? 0;
      const y1 = p.y ?? 0;
      const w = p.width ?? 0;
      const h = p.height ?? 0;
      if (w > 460 || h > 340) return null;
      return { x1, y1, x2: x1 + w, y2: y1 + h };
    }
    case 'circle': {
      const r = p.r ?? 0;
      if (r >= 115) return null;
      const cx = p.cx ?? 0;
      const cy = p.cy ?? 0;
      return { x1: cx - r, y1: cy - r, x2: cx + r, y2: cy + r };
    }
    case 'ellipse': {
      const rx = p.r ?? 0;
      const ry = p.ry ?? rx;
      if (rx >= 150 || ry >= 120) return null;
      const cx = p.cx ?? 0;
      const cy = p.cy ?? 0;
      return { x1: cx - rx, y1: cy - ry, x2: cx + rx, y2: cy + ry };
    }
    case 'polygon': {
      const pts = p.points ?? [];
      if (pts.length < 3) return null;
      let x1 = Infinity;
      let y1 = Infinity;
      let x2 = -Infinity;
      let y2 = -Infinity;
      for (const [px, py] of pts) {
        if (px < x1) x1 = px;
        if (py < y1) y1 = py;
        if (px > x2) x2 = px;
        if (py > y2) y2 = py;
      }
      if (x2 - x1 > 460 || y2 - y1 > 340) return null;
      return { x1, y1, x2, y2 };
    }
    case 'path': {
      if (!p.d) return null;
      const bounds = extractSvgPathBounds(p.d);
      if (!bounds) return null;
      const w = bounds.x2 - bounds.x1;
      const h = bounds.y2 - bounds.y1;
      if (w > 440 || h > 320) return null;
      return bounds;
    }
    case 'arrow': {
      const x1 = p.x1 ?? 0;
      const y1 = p.y1 ?? 0;
      const x2 = p.x2 ?? 0;
      const y2 = p.y2 ?? 0;
      const minX = Math.min(x1, x2);
      const maxX = Math.max(x1, x2);
      if (Math.abs(y2 - y1) <= 16 && maxX - minX >= 140 && minX >= 255 && maxX <= 645 && minX < 420 && maxX > 480) {
        return {
          x1: minX,
          y1: Math.min(y1, y2) - 8,
          x2: maxX,
          y2: Math.max(y1, y2) + 8,
        };
      }
      return null;
    }
    default:
      return null;
  }
}

type HueFamily =
  | 'royal-blue'
  | 'sky-blue'
  | 'amber-brown'
  | 'green'
  | 'red'
  | 'pink'
  | 'purple'
  | 'slate';

function getHueFamily(hex: string | undefined): HueFamily {
  const c = (hex ?? '').trim().toLowerCase();
  if (c === '#0284c7' || c === '#0369a1' || c === '#0ea5e9' || c === '#0f766e') return 'sky-blue';
  if (c === '#1d4ed8' || c === '#1e3a8a' || c === '#1e40af' || c === '#2563eb' || c === '#4f46e5' || c === '#312e81') {
    return 'royal-blue';
  }
  if (c === '#b45309' || c === '#92400e' || c === '#d97706' || c === '#ea580c' || c === '#f59e0b') {
    return 'amber-brown';
  }
  if (c === '#15803d' || c === '#14532d' || c === '#166534') return 'green';
  if (c === '#dc2626' || c === '#b91c1c' || c === '#991b1b') return 'red';
  if (c === '#9d174d' || c === '#db2777') return 'pink';
  if (c === '#7c3aed' || c === '#6d28d9') return 'purple';
  if (c === '#1e293b' || c === '#1c1917' || c === '#334155' || c === '#475569' || c === '#64748b') return 'slate';

  const clean = c.replace('#', '');
  if (clean.length !== 6) return 'slate';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Math.max(r, g, b) - Math.min(r, g, b) < 28) return 'slate';
  if (b >= r && b >= g) {
    if (g >= 115 && r < 60) return 'sky-blue';
    if (r >= 95 && r < b - 20) return 'purple';
    return 'royal-blue';
  }
  if (g >= r && g >= b) return 'green';
  if (r >= g && r >= b) {
    if (g >= 70 && b < 80) return 'amber-brown';
    if (b >= 65) return 'pink';
    return 'red';
  }
  return 'slate';
}

interface PointerAnchor {
  stroke: SketchPrimitive;
  side: 'left' | 'right' | 'center-arrow';
  tailEnd: 'start' | 'end' | 'center';
  anchorX: number;
  anchorY: number;
  align: 'left' | 'right' | 'center';
  targetX: number;
  targetY: number;
}

function classifyPointerStroke(p: SketchPrimitive): PointerAnchor | null {
  const x1 = p.x1 ?? 0;
  const y1 = p.y1 ?? 0;
  const x2 = p.x2 ?? 0;
  const y2 = p.y2 ?? 0;
  const isDashedPointerLine =
    p.kind === 'line' && Boolean(p.dashed) && Math.abs(y2 - y1) <= 16 && Math.abs(x2 - x1) >= 45;
  if (p.kind !== 'arrow' && !isDashedPointerLine) return null;

  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);

  // 1) Standalone horizontal motion/vector arrow spanning the center diagram -> label sits centered directly above/below it
  if (
    p.kind === 'arrow' &&
    Math.abs(y2 - y1) <= 16 &&
    maxX - minX >= 140 &&
    minX >= 255 &&
    maxX <= 645 &&
    minX < 420 &&
    maxX > 480
  ) {
    return {
      stroke: p,
      side: 'center-arrow',
      tailEnd: 'center',
      anchorX: (x1 + x2) / 2,
      anchorY: y1 > 78 ? y1 - 24 : y1 + 24,
      align: 'center',
      targetX: (x1 + x2) / 2,
      targetY: y1,
    };
  }
  // Animated flow streams/rays/waves are physical motion effects, not static margin leader pointers
  if (p.flow) return null;

  // 2) Left margin inward leader arrow -> label sits at tail (x1 - 12, y1) right-aligned
  if (x1 <= 285 && x2 > x1 + 30) {
    return {
      stroke: p,
      side: 'left',
      tailEnd: 'start',
      anchorX: x1 - 12,
      anchorY: y1,
      align: 'right',
      targetX: x2,
      targetY: y2,
    };
  }
  // 3) Right margin inward leader arrow -> label sits at tail (x1 + 12, y1) left-aligned
  if (x1 >= 615 && x2 < x1 - 30) {
    return {
      stroke: p,
      side: 'right',
      tailEnd: 'start',
      anchorX: x1 + 12,
      anchorY: y1,
      align: 'left',
      targetX: x2,
      targetY: y2,
    };
  }
  // 4) Outward right arrow -> label sits past tip (x2 + 12, y2) left-aligned
  if (x2 >= 645 && x2 > x1 + 35) {
    return {
      stroke: p,
      side: 'right',
      tailEnd: 'end',
      anchorX: x2 + 12,
      anchorY: y2,
      align: 'left',
      targetX: x1,
      targetY: y1,
    };
  }
  // 5) Outward left arrow -> label sits past tip (x2 - 12, y2) right-aligned
  if (x2 <= 255 && x2 < x1 - 35) {
    return {
      stroke: p,
      side: 'left',
      tailEnd: 'end',
      anchorX: x2 - 12,
      anchorY: y2,
      align: 'right',
      targetX: x1,
      targetY: y1,
    };
  }
  return null;
}

function getIdTokens(id: string): Set<string> {
  const stop = new Set(['lbl', 'label', 'txt', 'text', 'ptr', 'arrow', 'line', 'box', 'step']);
  const parts = id
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !stop.has(t));
  // Ignore leading short lesson prefixes like "sat-", "rk-", "wc-", "ph-" when part tokens exist
  const specific = parts.length > 1 && parts[0].length <= 3 ? parts.slice(1) : parts;
  return new Set(specific);
}

function syncPointerToMovedLabel(ptr: PointerAnchor, label: SketchPrimitive, box: LabelBox): void {
  if (ptr.tailEnd === 'center') return;
  const clampedY = clampNum(label.y ?? ptr.anchorY, 28, SKETCH_CANVAS_HEIGHT - 24, ptr.anchorY);
  if (ptr.tailEnd === 'start') {
    ptr.stroke.y1 = clampedY;
    if (ptr.side === 'left' && box.x2 + 6 > (ptr.stroke.x1 ?? 0) && (ptr.stroke.x2 ?? 0) > box.x2 + 28) {
      ptr.stroke.x1 = box.x2 + 10;
    } else if (ptr.side === 'right' && box.x1 - 6 < (ptr.stroke.x1 ?? 900) && (ptr.stroke.x2 ?? 900) < box.x1 - 28) {
      ptr.stroke.x1 = box.x1 - 10;
    }
  } else if (ptr.tailEnd === 'end') {
    ptr.stroke.y2 = clampedY;
  }
  ptr.anchorY = clampedY;
}

/**
 * Prevents "hizbizi" overlapping or mis-anchored labels across cumulative whiteboard layers:
 * 1) Pairs detached center labels back to their matching-color/stem leader or motion arrows in margins.
 * 2) Keeps every label inside safe canvas margins without overlapping solid illustration shapes or other labels.
 * 3) Synchronizes leader-arrow tails whenever collision shifting adjusts a paired label vertically.
 */
export function resolveLessonLabelCollisions(steps: SketchStep[]): SketchStep[] {
  const placedBoxes: LabelBox[] = [];
  const formulaBoxes: LabelBox[] = [];
  const solidShapeBoxes: LabelBox[] = [];
  const unclaimedPointers: PointerAnchor[] = [];
  const MIN_X = 16;
  const MAX_X = SKETCH_CANVAS_WIDTH - 16;
  const MIN_Y = 28;
  const MAX_Y = SKETCH_CANVAS_HEIGHT - 24;

  return steps.map((step) => {
    if (step.clearPrevious) {
      placedBoxes.length = 0;
      formulaBoxes.length = 0;
      solidShapeBoxes.length = 0;
      unclaimedPointers.length = 0;
    }

    const strokes: SketchPrimitive[] = step.strokes.map((p) => ({
      ...p,
      ...(p.points ? { points: p.points.map((pt) => [...pt] as [number, number]) } : {}),
    }));

    const stepPointers: PointerAnchor[] = [];
    for (const s of strokes) {
      if (isFormulaContainerRect(s)) {
        formulaBoxes.push({
          x1: s.x ?? 0,
          y1: s.y ?? 0,
          x2: (s.x ?? 0) + (s.width ?? 0),
          y2: (s.y ?? 0) + (s.height ?? 0),
        });
      } else {
        const shapeBox = extractSolidShapeBox(s);
        if (shapeBox) solidShapeBoxes.push(shapeBox);
      }

      const ptr = classifyPointerStroke(s);
      if (ptr) stepPointers.push(ptr);
    }

    const allPointers = [...stepPointers, ...unclaimedPointers];
    const usedPointers = new Set<PointerAnchor>();
    const labelIdxToPointer = new Map<number, PointerAnchor>();
    const labelIndices: number[] = [];

    strokes.forEach((p, idx) => {
      if (p.kind === 'label') labelIndices.push(idx);
    });

    const isInsideFormula = (lbl: SketchPrimitive) => {
      const lx = lbl.x ?? 0;
      const ly = lbl.y ?? 0;
      return formulaBoxes.some((fb) => lx >= fb.x1 && lx <= fb.x2 && ly >= fb.y1 && ly <= fb.y2);
    };

    // Pass A: Recognize labels ALREADY anchored cleanly beside a pointer arrow
    for (const idx of labelIndices) {
      const lbl = strokes[idx];
      if (isInsideFormula(lbl)) continue;
      const lx = lbl.x ?? 0;
      const ly = lbl.y ?? 0;
      let bestPtr: PointerAnchor | null = null;
      let bestDist = Infinity;
      for (const ptr of allPointers) {
        if (usedPointers.has(ptr)) continue;
        const dx = Math.abs(lx - ptr.anchorX);
        const dy = Math.abs(ly - ptr.anchorY);
        const dist = Math.hypot(dx, dy);
        if ((dist <= 48 || (dx <= 56 && dy <= 22)) && dist < bestDist) {
          bestDist = dist;
          bestPtr = ptr;
        }
      }
      if (bestPtr) {
        usedPointers.add(bestPtr);
        labelIdxToPointer.set(idx, bestPtr);
      }
    }

    // Pass B: Pair misplaced labels (floating in center or far from matching leader arrows)
    for (const idx of labelIndices) {
      if (labelIdxToPointer.has(idx)) continue;
      const lbl = strokes[idx];
      if (isInsideFormula(lbl)) continue;

      const lblBox = estimateLabelBox(lbl);
      const overlapsShapeNow = solidShapeBoxes.some((sb) => boxesOverlap(lblBox, sb, 4, 4));
      const lblHue = getHueFamily(lbl.color);
      const lblTokens = getIdTokens(lbl.id);

      let bestPtr: PointerAnchor | null = null;
      let bestScore = -1;

      for (const ptr of allPointers) {
        if (usedPointers.has(ptr)) continue;
        const isCurrentStep = stepPointers.includes(ptr);
        const ptrHue = getHueFamily(ptr.stroke.color);
        const ptrTokens = getIdTokens(ptr.stroke.id);

        const exactColor = ptr.stroke.color.toLowerCase() === lbl.color.toLowerCase();
        const hueMatch = ptrHue === lblHue;
        let stemMatch = false;
        for (const t of lblTokens) {
          if (ptrTokens.has(t)) {
            stemMatch = true;
            break;
          }
        }

        // Cross-step pairing only allowed on strong hue+shape overlap match
        if (!isCurrentStep && !(hueMatch && overlapsShapeNow)) continue;

        let score = 0;
        if (exactColor) score += 130;
        else if (hueMatch) score += 95;
        if (stemMatch) score += 80;
        if (isCurrentStep) score += 25;

        const sameStepRemaining = stepPointers.filter((p) => !usedPointers.has(p)).length;
        const qualifies = exactColor || hueMatch || stemMatch || (sameStepRemaining === 1 && overlapsShapeNow);
        if (!qualifies) continue;

        if (score > bestScore) {
          bestScore = score;
          bestPtr = ptr;
        }
      }

      if (bestPtr) {
        usedPointers.add(bestPtr);
        labelIdxToPointer.set(idx, bestPtr);
        strokes[idx] = {
          ...lbl,
          x: bestPtr.anchorX,
          y: bestPtr.anchorY,
          align: bestPtr.align,
        };
      }
    }

    // Save unclaimed pointers from this step for future steps unless they already had labels
    unclaimedPointers.length = 0;
    for (const ptr of stepPointers) {
      if (!usedPointers.has(ptr)) unclaimedPointers.push(ptr);
    }

    // Pass C: Enforce canvas bounds, avoid overlapping labels AND avoid center shape occlusion
    for (const idx of labelIndices) {
      const p = strokes[idx];
      const pairedPtr = labelIdxToPointer.get(idx);
      const inFormula = isInsideFormula(p);
      let next: SketchPrimitive = { ...p };
      let box = estimateLabelBox(next);

      if (box.x1 < MIN_X) {
        const shiftR = MIN_X - box.x1;
        next = { ...next, x: (next.x ?? 0) + shiftR };
        box = estimateLabelBox(next);
      } else if (box.x2 > MAX_X) {
        const shiftL = box.x2 - MAX_X;
        next = { ...next, x: (next.x ?? 0) - shiftL };
        box = estimateLabelBox(next);
      }
      if (box.y1 < MIN_Y) {
        next = { ...next, y: (next.y ?? 0) + (MIN_Y - box.y1) };
        box = estimateLabelBox(next);
      } else if (box.y2 > MAX_Y) {
        next = { ...next, y: (next.y ?? 0) - (box.y2 - MAX_Y) };
        box = estimateLabelBox(next);
      }

      const collidesLabels = (candidate: LabelBox) =>
        placedBoxes.some((existing) => boxesOverlap(candidate, existing, 16, 12));

      const overlapsShapes = (candidate: LabelBox, pad = 0) => {
        if (inFormula) return false;
        return solidShapeBoxes.some((shape) => boxesOverlap(candidate, shape, pad, pad));
      };

      const hasConflict = (candidate: LabelBox, shapePad = 0) =>
        collidesLabels(candidate) || overlapsShapes(candidate, shapePad);

      if (hasConflict(box, 0)) {
        const origX = next.x ?? SKETCH_CANVAS_WIDTH / 2;
        const origY = next.y ?? SKETCH_CANVAS_HEIGHT / 2;
        const candidates: SketchPrimitive[] = [];

        // 1) Try clean vertical lane shifts at the same X first (keeps margin alignment & arrow angle tidy)
        for (let stepIdx = 1; stepIdx <= 12; stepIdx += 1) {
          const dy = stepIdx * 36;
          candidates.push({ ...next, x: origX, y: origY + dy }, { ...next, x: origX, y: origY - dy });
        }

        // 2) For center-arrow labels, also try opposite side of the arrow
        if (pairedPtr?.side === 'center-arrow') {
          candidates.unshift({
            ...next,
            x: pairedPtr.anchorX,
            y: pairedPtr.targetY > 78 ? pairedPtr.targetY - 26 : pairedPtr.targetY + 26,
            align: 'center',
          });
          candidates.push({
            ...next,
            x: pairedPtr.anchorX,
            y: pairedPtr.targetY + 28,
            align: 'center',
          });
        }

        // 3) Fallback: clean outer left/right margin lanes clear of center illustration shapes
        const sideOrder: ('left' | 'right')[] =
          origX >= SKETCH_CANVAS_WIDTH / 2 ? ['right', 'left'] : ['left', 'right'];
        for (const side of sideOrder) {
          const mx = side === 'left' ? 204 : 696;
          const malign = side === 'left' ? 'right' : 'left';
          for (const dy of [0, -38, 38, -76, 76, -114, 114, -152, 152]) {
            candidates.push({ ...next, x: mx, y: origY + dy, align: malign });
          }
        }

        let resolved = false;
        for (const trial of candidates) {
          const tb = estimateLabelBox(trial);
          if (tb.x1 < MIN_X || tb.x2 > MAX_X || tb.y1 < MIN_Y || tb.y2 > MAX_Y) continue;
          if (!hasConflict(tb, 4)) {
            next = trial;
            box = tb;
            resolved = true;
            break;
          }
        }

        // Soft fallback: guarantee zero label-on-label overlap even if board is extraordinarily dense
        if (!resolved) {
          for (const trial of candidates) {
            const tb = estimateLabelBox(trial);
            if (tb.x1 < MIN_X || tb.x2 > MAX_X || tb.y1 < MIN_Y || tb.y2 > MAX_Y) continue;
            if (!collidesLabels(tb)) {
              next = trial;
              box = tb;
              break;
            }
          }
        }
      }

      if (pairedPtr) {
        syncPointerToMovedLabel(pairedPtr, next, box);
      }

      placedBoxes.push(box);
      strokes[idx] = next;
    }

    return { ...step, strokes };
  });
}

export function formatLessonMarkdown(lesson: LiveSketchLesson): string {
  const lines: string[] = [`# ${lesson.title}`, ''];
  if (lesson.summary) {
    lines.push(lesson.summary, '');
  }
  lines.push(lesson.language === 'bn' ? '## ধাপে ধাপে ব্যাখ্যা' : '## Step-by-Step Breakdown');
  lesson.steps.forEach((step, idx) => {
    lines.push(`**${idx + 1}. ${step.stepTitle}**`);
    lines.push(step.detailText || step.noteText || step.captionBeats.join(' '));
    if (step.exampleText) {
      lines.push(`> ${lesson.language === 'bn' ? 'উদাহরণ' : 'Example'}: ${step.exampleText}`);
    }
    if (step.teacherTip) {
      lines.push(`> ${lesson.language === 'bn' ? 'টিপস' : 'Tip'}: ${step.teacherTip}`);
    }
    lines.push('');
  });
  if (lesson.formulas.length > 0) {
    lines.push(lesson.language === 'bn' ? '## সূত্রাবলি' : '## Key Formulas');
    lesson.formulas.forEach((f) => lines.push(`- \`${f.expression}\` — ${f.meaning}`));
  }
  return lines.join('\n');
}
