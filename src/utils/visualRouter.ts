import type { LiveSketchLesson, SketchStep } from '../types/liveSketch';

export type RichDiagramId =
  | 'train_vs_bus'
  | 'cricket_bat_ball'
  | 'airplane_lift'
  | 'electric_circuit'
  | 'optics_lens'
  | 'solar_system'
  | 'pendulum_motion'
  | 'human_heart'
  | 'water_cycle'
  | 'atom_bohr';

export type StepVisualDecision =
  | { mode: 'rich_diagram'; diagramId: RichDiagramId; reason: 'matched_topic' }
  | { mode: 'canvas_diagram'; reason: 'quality_sketch' }
  | { mode: 'slide'; slideKind: 'comparison' | 'formula' | 'concept'; reason: 'conceptual' | 'empty_fallback' | 'low_quality_fallback' };

// Abstract / strictly non-physical topics that should ALWAYS use crisp Teacher Lecture Slides
const STRICTLY_ABSTRACT_RE =
  /সংবিধান|constitution|আইন|law\b|মুক্তিযুদ্ধ|ইতিহাস|history|সমাজ|অর্থনীতি|econom|ব্যাকরণ|grammar|সাহিত্য|কবিতা|উপন্যাস|প্রবন্ধ|রচনা|ভাষা আন্দোলন|মানবাধিকার|গণতন্ত্র|democracy|সংসদ|রাষ্ট্র|অধিকার|নৈতিকতা|দর্শন|philosophy|psychology|নীতিমালা|রাজনীতি|politics|সমাস|সন্ধি|কারক|বাক্য|verb|tense|article|clause/i;

const COMPARISON_RE =
  /বনাম|\bvs\.?\b|versus|তুলনা|পার্থক্য|difference|compare|কোনটি বেশি|কোন বাহন|ভালো কোনটি/i;

const DIAGRAM_MATCHERS: { id: RichDiagramId; re: RegExp }[] = [
  {
    id: 'train_vs_bus',
    re: /(ট্রেন|রেল|train|rail).*(বাস|bus|সড়ক|রাস্তা)|(বাস|bus).*(ট্রেন|রেল|train)/i,
  },
  {
    id: 'cricket_bat_ball',
    re: /ক্রিকেট|cricket|ব্যাট ও বল|bat.*ball|সুইং বল|swing bowling|sweet spot|সুইট স্পট/i,
  },
  {
    id: 'airplane_lift',
    re: /বিমান|উড়োজাহাজ|উড়োজাহাজ|এরোপ্লেন|airplane|aeroplane|aircraft|airfoil|ডানা|বার্নৌলি|bernoulli/i,
  },
  {
    id: 'electric_circuit',
    re: /সার্কিট|বর্তনী|circuit|ওহমের সূত্র|ohm'?s? law|রেজিস্টর|resistor|রোধ|ব্যাটারি.*বাল্ব|তড়িৎ প্রবাহ|তড়িৎ প্রবাহ/i,
  },
  {
    id: 'optics_lens',
    re: /লেন্স|উত্তল|অবতল|প্রতিসরণ|দর্পণ|lens|refraction|focal|ফোকাস|optics|আলোর/i,
  },
  {
    id: 'solar_system',
    re: /সৌরজগৎ|সৌর জগত|গ্রহ|solar system|planet|শনি|মঙ্গল|বৃহস্পতি|সূর্যের চারদিকে/i,
  },
  {
    id: 'pendulum_motion',
    re: /পেন্ডুলাম|দোলক|সরল দোলক|pendulum|দোলন|simple harmonic|ছন্দিত গতি/i,
  },
  {
    id: 'human_heart',
    re: /হৃৎপিণ্ড|হৃদপিণ্ড|হার্ট|heart|রক্ত সঞ্চালন|blood circulation|অলিন্দ|নিলয়|নিলয়/i,
  },
  {
    id: 'water_cycle',
    re: /বৃষ্টি|পানিচক্র|জলচক্র|water cycle|বাষ্পীভবন|ঘনীভবন|মেঘ কীভাবে|rain/i,
  },
  {
    id: 'atom_bohr',
    re: /পরমাণু|বোর মডেল|atom|bohr|ইলেকট্রন|প্রোটন|নিউট্রন|নিউক্লিয়াস|নিউক্লিয়াস|কক্ষপথ/i,
  },
];

/**
 * Checks whether a question/lesson is strictly abstract/conceptual (like a constitution,
 * history, grammar, or economics lecture) where drawing shapes would feel silly.
 */
export function isStrictlyConceptualTopic(text: string): boolean {
  return STRICTLY_ABSTRACT_RE.test(text);
}

/**
 * Matches a lesson/step against our high-craft textbook vector illustration library.
 */
export function matchRichDiagram(
  lessonQuestion: string,
  lessonTitle = '',
  stepTitle = ''
): RichDiagramId | null {
  const combined = `${lessonQuestion} ${lessonTitle} ${stepTitle}`.trim();
  if (!combined) return null;

  // Prefer step-level specificity first, then whole-lesson context
  for (const m of DIAGRAM_MATCHERS) {
    if (stepTitle && m.re.test(stepTitle)) return m.id;
  }
  for (const m of DIAGRAM_MATCHERS) {
    if (m.re.test(combined)) return m.id;
  }
  return null;
}

/**
 * Evaluates whether AI-generated canvas strokes look like a genuine textbook diagram
 * rather than an empty grid or 2-3 crude placeholder rectangles.
 */
export function isQualityCanvasDiagram(step: SketchStep): boolean {
  if (!step.strokes || step.strokes.length === 0) return false;
  const geometry = step.strokes.filter((s) => s.kind !== 'label');
  const labels = step.strokes.filter((s) => s.kind === 'label' && Boolean(s.text?.trim()));
  const complexShapes = geometry.filter(
    (s) =>
      s.kind === 'path' ||
      s.kind === 'curve' ||
      s.kind === 'polygon' ||
      s.kind === 'polyline' ||
      s.kind === 'ellipse' ||
      s.kind === 'circle' ||
      s.kind === 'arrow'
  );

  // Need enough geometry AND at least one label (or rich multi-part vector shapes)
  if (geometry.length < 3) return false;
  if (labels.length === 0 && complexShapes.length < 5) return false;

  // Reject bare stacked rectangles with zero curved paths/arrows/circles/labels (e.g. broken "train" box!)
  const rectOnly = geometry.every((s) => s.kind === 'rect' || s.kind === 'line');
  if (rectOnly && labels.length === 0) return false;

  return true;
}

export function inferSlideKind(step: SketchStep, lessonTitle = ''): 'comparison' | 'formula' | 'concept' {
  const text = `${step.stepTitle} ${step.detailText ?? ''} ${step.slideSubtitle ?? ''} ${lessonTitle}`;
  if (COMPARISON_RE.test(text)) return 'comparison';
  if (step.formula && step.formula.trim().length > 0 && (step.slidePoints?.length ?? 0) <= 3) {
    return 'formula';
  }
  return 'concept';
}

/**
 * Smart Per-Step Visual Decision Engine:
 * Guarantees ZERO blank black grids and ZERO ugly placeholder boxes.
 * 1. Strictly conceptual topics (constitution, law, history, grammar) -> Teacher Lecture Slide.
 * 2. Explicitly requested slide steps -> Teacher Lecture Slide.
 * 3. Steps with genuine rich canvas strokes -> Animated 2D Whiteboard Canvas.
 * 4. Visual topics where AI omitted strokes or drew crude bare boxes -> High-craft textbook SVG illustration (on hero/visual steps) OR structured Teacher Lecture Slide (comparison/formula/concept).
 */
export function decideStepVisual(
  lesson: Pick<LiveSketchLesson, 'question' | 'title' | 'subjectTag'> & { id?: string },
  step: SketchStep,
  stepIndex: number
): StepVisualDecision {
  const fullTopic = `${lesson.question} ${lesson.title} ${lesson.subjectTag}`;
  const isConceptual = isStrictlyConceptualTopic(fullTopic);
  const slideKind = inferSlideKind(step, lesson.title);

  // Strictly abstract subjects (e.g., Constitution of Bangladesh) always render as clean lecture slides
  if (isConceptual) {
    return { mode: 'slide', slideKind, reason: 'conceptual' };
  }

  // Check if we have a rich textbook-grade vector illustration for this topic.
  // For AI-generated lessons on matched topics, ALWAYS prefer the collision-free textbook SVG
  // on visual steps (steps 1–3 or non-formula/conclusion steps) over raw LLM shape guesses.
  const matchedDiagram = matchRichDiagram(lesson.question, lesson.title, step.stepTitle);
  const CURATED_SAMPLE_IDS = new Set([
    'satellite-bn',
    'rocket-bn',
    'water-cycle-bn',
    'photosynthesis-en',
  ]);
  const isCuratedSample = Boolean(lesson.id && CURATED_SAMPLE_IDS.has(lesson.id));

  if (matchedDiagram && !isCuratedSample) {
    const isExplicitConclusionOrFormula =
      stepIndex >= 3 &&
      (step.visualMode === 'slide' ||
        /উপসংহার|সারাংশ|সূত্র|তুলনা|সীমাবদ্ধতা|সিদ্ধান্ত|conclusion|summary|formula/i.test(step.stepTitle));
    if (!isExplicitConclusionOrFormula) {
      return { mode: 'rich_diagram', diagramId: matchedDiagram, reason: 'matched_topic' };
    }
  }

  // If the step already has a genuine quality canvas sketch, honor it!
  const hasGoodCanvas = step.visualMode !== 'slide' && isQualityCanvasDiagram(step);
  if (hasGoodCanvas) {
    return { mode: 'canvas_diagram', reason: 'quality_sketch' };
  }

  // Explicit slide or fallback: NEVER leave the board blank!
  if (step.visualMode === 'slide') {
    return { mode: 'slide', slideKind, reason: 'conceptual' };
  }
  if (!step.strokes || step.strokes.length === 0) {
    return { mode: 'slide', slideKind, reason: 'empty_fallback' };
  }
  return { mode: 'slide', slideKind, reason: 'low_quality_fallback' };
}
