import type { LiveSketchLesson } from '../types/liveSketch';
import type { Language } from '../types/studio';

/**
 * Normalizes Bengali, Banglish, and English questions so minor spelling/punctuation
 * differences (e.g. কীভাবে vs কিভাবে, হয় vs হয়, trailing ?) hit the shared cache.
 */
export function normalizeQuestionForCache(raw: string): string {
  return raw
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/কীভাবে/g, 'কিভাবে')
    .replace(/কী/g, 'কি')
    .replace(/হয়/g, 'হয়')
    .replace(/যায়/g, 'যায়')
    .replace(/রয়েছে/g, 'রয়েছে')
    .replace(/তৈরী/g, 'তৈরি')
    .replace(/[?।!.,;:'"()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const BUNDLED_ALIASES: { sampleId: string; patterns: RegExp }[] = [
  {
    sampleId: 'satellite-bn',
    patterns: /^(স্যাটেলাইট কিভাবে চলে|satellite kivabe chole|satellite kemne chole|how do satellites orbit|how do satellites stay in orbit|কৃত্রিম উপগ্রহ কিভাবে চলে)$/i,
  },
  {
    sampleId: 'rocket-bn',
    patterns: /^(রকেট কিভাবে উড়ে|রকেট কিভাবে উড়ে|rocket kivabe ure|rocket kemne ure|how do rockets launch|how does a rocket launch)$/i,
  },
  {
    sampleId: 'water-cycle-bn',
    patterns: /^(বৃষ্টি কিভাবে হয়|বৃষ্টি কিভাবে হয়|bristi kivabe hoy|bristi kemne hoy|how does rain form|পানি চক্র|পানিচক্র)$/i,
  },
  {
    sampleId: 'photosynthesis-en',
    patterns: /^(সালোকসংশ্লেষণ কিভাবে হয়|সালোকসংশ্লেষণ|photosynthesis|how does photosynthesis work)$/i,
  },
];

export function findBundledSketchMatch(
  question: string,
  library: LiveSketchLesson[]
): LiveSketchLesson | undefined {
  const norm = normalizeQuestionForCache(question);
  if (!norm) return undefined;

  const direct = library.find(
    (s) =>
      normalizeQuestionForCache(s.question) === norm ||
      normalizeQuestionForCache(s.title) === norm
  );
  if (direct) return direct;

  const alias = BUNDLED_ALIASES.find((a) => a.patterns.test(norm));
  if (alias) {
    return library.find((s) => s.id === alias.sampleId);
  }
  return undefined;
}

/**
 * Computes a deterministic Firestore-safe document ID (^[a-zA-Z0-9_\-]+$)
 * from normalized question + language using Web Crypto SHA-256.
 */
export async function computeSharedCacheId(
  question: string,
  language: Language
): Promise<string> {
  const norm = normalizeQuestionForCache(question);
  const input = `${language}:${norm}`;
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const bytes = new TextEncoder().encode(input);
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const hex = Array.from(new Uint8Array(digest))
        .slice(0, 20)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return `${language}_${hex}`;
    }
  } catch {
    // Fallback deterministic FNV-1a hex hash for restricted test environments
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${language}_${hex1}${hex2}`;
}
