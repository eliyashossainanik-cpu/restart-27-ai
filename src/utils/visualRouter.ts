import type { LiveSketchLesson, SketchStep } from '../types/liveSketch';

export type RichDiagramId =
  | 'train_vs_plane'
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
  | {
      mode: 'slide';
      slideKind: 'comparison' | 'formula' | 'concept';
      reason: 'conceptual' | 'empty_fallback' | 'low_quality_fallback';
    };

// Unicode-safe standalone token boundary for Bengali & Latin text
// (JS \b only understands ASCII [A-Za-z0-9_], so Bengali words need explicit boundaries.)
const BOUNDARY_CHAR = String.raw`[\s,.;:!?'"()\[\]{}\/\\|—–\-+]`;

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasExactTerm(text: string, terms: string[]): boolean {
  if (!text) return false;
  const pattern = terms
    .map((t) => {
      const escaped = escapeRe(t);
      return `(?:^|${BOUNDARY_CHAR})${escaped}(?=$|${BOUNDARY_CHAR})`;
    })
    .join('|');
  return new RegExp(pattern, 'iu').test(text);
}

// Abstract / strictly non-physical topics that should ALWAYS use crisp Teacher Lecture Slides.
// Careful NOT to match physics/biology words like "আইনস্টাইন" (Einstein) or "অস্থিসন্ধি" (bone joint).
const STRICTLY_ABSTRACT_BN = [
  'সংবিধান',
  'আইন',
  'আইনের',
  'আইনসভা',
  'মুক্তিযুদ্ধ',
  'ইতিহাস',
  'সমাজবিজ্ঞান',
  'অর্থনীতি',
  'ব্যাকরণ',
  'সাহিত্য',
  'কবিতা',
  'উপন্যাস',
  'প্রবন্ধ',
  'রচনা',
  'ভাষা আন্দোলন',
  'মানবাধিকার',
  'গণতন্ত্র',
  'সংসদ',
  'রাষ্ট্র',
  'রাষ্ট্রবিজ্ঞান',
  'পৌরনীতি',
  'অধিকার',
  'নৈতিকতা',
  'দর্শন',
  'নীতিমালা',
  'রাজনীতি',
  'সমাস',
  'সন্ধি',
  'সন্ধি বিচ্ছেদ',
  'কারক',
  'বাক্য',
];

const STRICTLY_ABSTRACT_EN_RE =
  /\b(?:constitution|law|laws|legal|history|historical|economics|economic|economy|grammar|literature|poetry|essay|democracy|parliament|human rights|philosophy|psychology|politics|political|verb|verbs|tense|tenses|article|articles|clause|clauses)\b/i;

const COMPARISON_RE =
  /বনাম|\bvs\.?\b|\bversus\b|তুলনা|পার্থক্য|\bdifference\b|\bcompare\b|কোনটি বেশি|কোন বাহন|কোনটি দ্রুত|ভালো কোনটি/i;

const EXCLUDE_SPACE_RE =
  /স্যাটেলাইট|উপগ্রহ|রকেট|\bsatellite\b|\brocket\b|\bspacecraft\b|\biss\b|\bmissile\b/i;

const EXCLUDE_VEHICLE_RE =
  /ট্রেন|রেল|বাস|প্লেন|বিমান|জেট|গাড়ি|গাড়ি|বাইক|জাহাজ|নৌকা|\btrain\b|\bbus\b|\bplane\b|\bairplane\b|\baeroplane\b|\bjet\b|\bcar\b|\bbike\b|\bship\b|\bvehicle\b|\bengine\b/i;

const EXCLUDE_MEDICAL_RESISTANCE_RE =
  /প্রতিরোধ|রোগ|ভাইরাস|ব্যাকটেরিয়া|ব্যাকটেরিয়া|ভ্যাকসিন|টিকা|ইমিউন|\bimmune\b|\bdisease\b|\bvirus\b|\bbacteria\b/i;

interface DiagramRule {
  id: RichDiagramId;
  match: (text: string) => boolean;
  exclude?: (text: string) => boolean;
}

const HAS_TRAIN = (t: string) =>
  hasExactTerm(t, ['ট্রেন', 'ট্রেনের', 'বুলেট ট্রেন', 'রেলগাড়ি', 'রেলগাড়ি', 'রেললাইন', 'রেল']) ||
  /\b(?:train|trains|rail|railway|bullet train|locomotive|metro)\b/i.test(t);

const HAS_PLANE = (t: string) =>
  hasExactTerm(t, ['প্লেন', 'প্লেনের', 'বিমান', 'বিমানের', 'উড়োজাহাজ', 'উড়োজাহাজ', 'এরোপ্লেন', 'জেট', 'জেট বিমান']) ||
  /\b(?:plane|planes|airplane|airplanes|aeroplane|aircraft|jet|airliner)\b/i.test(t);

const HAS_BUS = (t: string) =>
  hasExactTerm(t, ['বাস', 'বাসের', 'বাসে']) || /\b(?:bus|buses|coach)\b/i.test(t);

const LESSON_COMPARISON_RULES: DiagramRule[] = [
  {
    id: 'train_vs_plane',
    match: (t) => HAS_TRAIN(t) && HAS_PLANE(t),
  },
  {
    id: 'train_vs_bus',
    match: (t) => HAS_TRAIN(t) && HAS_BUS(t),
  },
];

const DIAGRAM_RULES: DiagramRule[] = [
  ...LESSON_COMPARISON_RULES,
  {
    id: 'cricket_bat_ball',
    match: (t) =>
      hasExactTerm(t, ['ক্রিকেট', 'ক্রিকেটের', 'ক্রিকেট ব্যাট', 'সুইং বল', 'সুইট স্পট']) ||
      /\b(?:cricket|swing bowling|sweet spot)\b/i.test(t) ||
      (/\bbat\b/i.test(t) && /\bball\b/i.test(t)),
  },
  {
    id: 'airplane_lift',
    match: (t) =>
      (hasExactTerm(t, ['বিমানের ডানা', 'এরোপ্লেন', 'উড়োজাহাজ', 'উড়োজাহাজ', 'বার্নৌলি', 'লিফট বল']) ||
        /\b(?:airfoil|bernoulli|aerodynamic lift|airplane wing)\b/i.test(t) ||
        (HAS_PLANE(t) && /ডানা|উড়ে|উড়ে|উড়তে|উড়তে|\bwing\b|\bfly\b|\bflying\b|\blift\b/i.test(t))) &&
      !HAS_TRAIN(t),
  },
  {
    id: 'electric_circuit',
    match: (t) =>
      hasExactTerm(t, ['সার্কিট', 'বর্তনী', 'তড়িৎ বর্তনী', 'তড়িৎ বর্তনী', 'ওহমের সূত্র', 'রেজিস্টর', 'রোধক', 'বৈদ্যুতিক রোধ', 'তড়িৎ প্রবাহ', 'তড়িৎ প্রবাহ']) ||
      /\b(?:electric circuit|circuit|ohm'?s? law|resistor|ammeter|voltmeter)\b/i.test(t) ||
      (hasExactTerm(t, ['রোধ']) && /বিভব|ভোল্ট|অ্যাম্পিয়ার|অ্যাম্পিয়ার|ব্যাটারি|বর্তনী|সার্কিট|কারেন্ট|\bvoltage\b|\bcurrent\b/i.test(t)),
    exclude: (t) => EXCLUDE_MEDICAL_RESISTANCE_RE.test(t) && !/সার্কিট|বর্তনী|\bcircuit\b|ওহম|\bohm\b/i.test(t),
  },
  {
    id: 'optics_lens',
    match: (t) =>
      hasExactTerm(t, ['লেন্স', 'উত্তল লেন্স', 'অবতল লেন্স', 'প্রতিসরণ', 'দর্পণ', 'ফোকাস দূরত্ব', 'প্রতিবিম্ব']) ||
      /\b(?:convex lens|concave lens|optics|refraction|focal length)\b/i.test(t) ||
      (/\blens\b/i.test(t) && !/\bcamera lens\b|\bcontact lens\b/i.test(t)),
  },
  {
    id: 'solar_system',
    match: (t) =>
      hasExactTerm(t, ['সৌরজগৎ', 'সৌর জগত', 'সৌরমণ্ডল', 'গ্রহমণ্ডল', 'সূর্যের চারদিকে', 'শনি গ্রহ', 'মঙ্গল গ্রহ', 'বৃহস্পতি গ্রহ']) ||
      /\b(?:solar system|planets orbit|planetary system)\b/i.test(t),
  },
  {
    id: 'pendulum_motion',
    match: (t) =>
      hasExactTerm(t, ['পেন্ডুলাম', 'দোলক', 'সরল দোলক', 'সরল ছন্দিত গতি']) ||
      /\b(?:pendulum|simple harmonic motion)\b/i.test(t),
  },
  {
    id: 'human_heart',
    match: (t) =>
      hasExactTerm(t, ['হৃৎপিণ্ড', 'হৃদপিণ্ড', 'হৃৎপিণ্ডের', 'হৃদপিণ্ডের', 'রক্ত সঞ্চালন', 'অলিন্দ', 'নিলয়', 'নিলয়']) ||
      /\b(?:human heart|blood circulation|heart chambers|cardiac cycle)\b/i.test(t),
  },
  {
    id: 'water_cycle',
    match: (t) =>
      hasExactTerm(t, ['বৃষ্টি', 'বৃষ্টিপাত', 'পানিচক্র', 'জলচক্র', 'বাষ্পীভবন', 'ঘনীভবন', 'মেঘ কীভাবে']) ||
      /\b(?:water cycle|hydrologic cycle|rainfall|evaporation|condensation|how does rain form)\b/i.test(t),
    exclude: (t) =>
      EXCLUDE_VEHICLE_RE.test(t) &&
      !hasExactTerm(t, ['পানিচক্র', 'জলচক্র', 'বৃষ্টি', 'বৃষ্টিপাত']) &&
      !/\bwater cycle\b/i.test(t),
  },
  {
    id: 'atom_bohr',
    match: (t) =>
      hasExactTerm(t, ['পরমাণু', 'পরমাণুর', 'বোর মডেল', 'পরমাণু মডেল', 'প্রোটন', 'নিউট্রন', 'নিউক্লিয়াস', 'নিউক্লিয়াস']) ||
      /\b(?:bohr model|atomic model|atomic structure|bohr atom|proton|neutron)\b/i.test(t) ||
      (/\batom\b/i.test(t) && !/\banatomy\b/i.test(t)),
    exclude: (t) => EXCLUDE_SPACE_RE.test(t),
  },
];

/**
 * Checks whether a question/lesson is strictly abstract/conceptual (like a constitution,
 * history, grammar, or economics lecture) where drawing shapes would feel silly.
 */
export function isStrictlyConceptualTopic(text: string): boolean {
  if (!text) return false;
  // Never classify physics/relativity/Einstein lessons as abstract legal topics
  if (/আইনস্টাইন|\beinstein\b/i.test(text) && !hasExactTerm(text, ['সংবিধান', 'আইন', 'ইতিহাস'])) {
    return false;
  }
  return hasExactTerm(text, STRICTLY_ABSTRACT_BN) || STRICTLY_ABSTRACT_EN_RE.test(text);
}

/**
 * Matches a lesson/step strictly against our fallback textbook vector illustration library.
 * Uses Unicode-safe word boundaries and domain exclusion guards so zero unrelated topics
 * ever receive a wrong diagram.
 */
export function matchRichDiagram(
  lessonQuestion: string,
  lessonTitle = '',
  stepTitle = ''
): RichDiagramId | null {
  const lessonOnly = `${lessonQuestion} ${lessonTitle}`.trim();
  const combined = `${lessonOnly} ${stepTitle}`.trim();
  if (!combined) return null;

  const tryRules = (rules: DiagramRule[], target: string): RichDiagramId | null => {
    for (const rule of rules) {
      if (rule.match(target) && !(rule.exclude && rule.exclude(combined))) {
        return rule.id;
      }
    }
    return null;
  };

  // 1. Keep multi-subject comparison scenes consistent across a comparison lesson
  if (lessonOnly) {
    const compMatch = tryRules(LESSON_COMPARISON_RULES, lessonOnly);
    if (compMatch) return compMatch;
  }

  // 2. Whole-lesson exact topic match first (prevents one step's side word from hijacking the topic)
  if (lessonOnly) {
    const lessonMatch = tryRules(DIAGRAM_RULES, lessonOnly);
    if (lessonMatch) return lessonMatch;
  }

  // 3. Step-level exact topic match only if whole lesson had no match
  if (stepTitle) {
    const stepMatch = tryRules(DIAGRAM_RULES, stepTitle);
    if (stepMatch) return stepMatch;
  }

  return null;
}

/**
 * Evaluates whether AI-generated canvas strokes look like a genuine live-drawn sketch
 * rather than an empty grid or 1-2 crude placeholder rectangles.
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
  if (labels.length === 0 && complexShapes.length < 4) return false;

  // Reject bare unlabeled stacked rectangles/lines with zero curves, arrows, circles, or labels
  const rectOnly = geometry.every((s) => s.kind === 'rect' || s.kind === 'line');
  if (rectOnly && labels.length === 0) return false;

  return true;
}

export function inferSlideKind(
  step: SketchStep,
  lessonTitle = ''
): 'comparison' | 'formula' | 'concept' {
  const text = `${step.stepTitle} ${step.detailText ?? ''} ${step.slideSubtitle ?? ''} ${lessonTitle}`;
  if (COMPARISON_RE.test(text)) return 'comparison';
  if (step.formula && step.formula.trim().length > 0 && (step.slidePoints?.length ?? 0) <= 3) {
    return 'formula';
  }
  return 'concept';
}

/**
 * Smart Per-Step Visual Decision Engine (2D Live Pen-Sketch FIRST!):
 * 1. Strictly conceptual topics (constitution, law, history, grammar) -> Teacher Lecture Slide.
 * 2. Steps with genuine live AI whiteboard strokes -> ALWAYS animate the live pen-sketch canvas
 *    (even if visualMode was accidentally tagged "slide"!).
 * 3. Non-conceptual steps with NO strokes, slide tag, or crude unlabeled boxes:
 *    - If non-conclusion step matches a verified, conflict-free textbook diagram -> animated SVG fallback.
 *    - Otherwise (or if explicitly marked "slide" with no diagram) -> crisp Teacher Lecture Slide.
 */
export function decideStepVisual(
  lesson: Pick<LiveSketchLesson, 'question' | 'title' | 'subjectTag'> & { id?: string },
  step: SketchStep,
  stepIndex: number
): StepVisualDecision {
  const fullTopic = `${lesson.question} ${lesson.title} ${lesson.subjectTag}`;
  const isConceptual = isStrictlyConceptualTopic(fullTopic);
  const slideKind = inferSlideKind(step, lesson.title);

  // 1. Strictly abstract subjects (e.g., Constitution of Bangladesh) always render as clean lecture slides
  if (isConceptual) {
    return { mode: 'slide', slideKind, reason: 'conceptual' };
  }

  // 2. Honor live AI pen-sketch FIRST! Watching the pen draw stroke-by-stroke is the signature 2D UX,
  //    even if a visual science/geography step was mistakenly tagged visualMode: "slide".
  if (isQualityCanvasDiagram(step)) {
    return { mode: 'canvas_diagram', reason: 'quality_sketch' };
  }

  // 3. Fallback when AI omitted strokes, tagged "slide" on a visual topic, or drew crude unlabeled boxes:
  const isExplicitConclusionOrFormula =
    stepIndex >= 3 &&
    /উপসংহার|সারাংশ|সূত্র|তুলনা|সীমাবদ্ধতা|সিদ্ধান্ত|conclusion|summary|formula/i.test(step.stepTitle);

  const CURATED_SAMPLE_IDS = new Set([
    'satellite-bn',
    'rocket-bn',
    'water-cycle-bn',
    'photosynthesis-en',
  ]);
  const isCuratedSample = Boolean(lesson.id && CURATED_SAMPLE_IDS.has(lesson.id));

  if (!isExplicitConclusionOrFormula && !isCuratedSample) {
    const matchedDiagram = matchRichDiagram(lesson.question, lesson.title, step.stepTitle);
    if (matchedDiagram) {
      return { mode: 'rich_diagram', diagramId: matchedDiagram, reason: 'matched_topic' };
    }
  }

  // 4. Explicitly marked slide step (only when no valid strokes or matched diagram exist)
  if (step.visualMode === 'slide') {
    return { mode: 'slide', slideKind, reason: 'conceptual' };
  }

  // 5. Never leave the board blank — render a structured Teacher Lecture Slide
  if (!step.strokes || step.strokes.length === 0) {
    return { mode: 'slide', slideKind, reason: 'empty_fallback' };
  }
  return { mode: 'slide', slideKind, reason: 'low_quality_fallback' };
}
