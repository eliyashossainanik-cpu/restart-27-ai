export interface MathSegment {
  type: 'text' | 'math';
  value: string;
  display: boolean;
}

const GREEK_WORDS: Record<string, string> = {
  alpha: '\\alpha',
  beta: '\\beta',
  gamma: '\\gamma',
  delta: '\\delta',
  epsilon: '\\epsilon',
  theta: '\\theta',
  lambda: '\\lambda',
  omega: '\\omega',
  sigma: '\\sigma',
  rho: '\\rho',
  phi: '\\phi',
  psi: '\\psi',
  tau: '\\tau',
  mu: '\\mu',
  pi: '\\pi',
  Delta: '\\Delta',
  Sigma: '\\Sigma',
  Omega: '\\Omega',
  Lambda: '\\Lambda',
  Theta: '\\Theta',
  Pi: '\\Pi',
};

const UNICODE_LATEX_MAP: [RegExp, string][] = [
  [/Σ/g, '\\Sigma '],
  [/Δ/g, '\\Delta '],
  [/Ω/g, '\\Omega '],
  [/λ/g, '\\lambda '],
  [/μ/g, '\\mu '],
  [/ρ/g, '\\rho '],
  [/θ/g, '\\theta '],
  [/ω/g, '\\omega '],
  [/α/g, '\\alpha '],
  [/β/g, '\\beta '],
  [/γ/g, '\\gamma '],
  [/π/g, '\\pi '],
  [/φ/g, '\\phi '],
  [/τ/g, '\\tau '],
  [/×/g, ' \\times '],
  [/÷/g, ' \\div '],
  [/·/g, ' \\cdot '],
  [/±/g, ' \\pm '],
  [/≠/g, ' \\neq '],
  [/≤/g, ' \\leq '],
  [/≥/g, ' \\geq '],
  [/≈/g, ' \\approx '],
  [/∝/g, ' \\propto '],
  [/∞/g, ' \\infty '],
  [/→/g, ' \\rightarrow '],
  [/⇒/g, ' \\Rightarrow '],
  [/↔/g, ' \\leftrightarrow '],
  [/√\(([^)]+)\)/g, '\\sqrt{$1}'],
  [/√([A-Za-z0-9]+)/g, '\\sqrt{$1}'],
  [/²/g, '^{2}'],
  [/³/g, '^{3}'],
  [/⁴/g, '^{4}'],
  [/⁻/g, '^{-}'],
  [/⁰/g, '^{0}'],
  [/¹/g, '^{1}'],
  [/₀/g, '_{0}'],
  [/₁/g, '_{1}'],
  [/₂/g, '_{2}'],
  [/₃/g, '_{3}'],
  [/₄/g, '_{4}'],
  [/₅/g, '_{5}'],
  [/₆/g, '_{6}'],
  [/₇/g, '_{7}'],
  [/₈/g, '_{8}'],
  [/₉/g, '_{9}'],
];

/**
 * Wraps Bengali Unicode runs in `\text{...}` so KaTeX renders mixed
 * Bengali/English textbook formulas cleanly without parse errors.
 */
function wrapBengaliInText(input: string): string {
  return input.replace(/([\u0980-\u09FF]+(?:\s+[\u0980-\u09FF]+)*)/g, (match, _g, offset: number, whole: string) => {
    const before = whole.slice(0, offset);
    if (/\\text\{[^}]*$/.test(before)) {
      return match;
    }
    return `\\text{${match}}`;
  });
}

/**
 * Repairs common JSON-unescaped LaTeX control sequences created when an LLM
 * outputs a single backslash inside JSON (e.g. "\text" -> TAB+"ext", "\frac" -> FF+"rac", "\rho" -> CR+"ho").
 */
function repairJsonEscapedLatex(input: string): string {
  return input
    .replace(/\t(ext|imes|au|heta|o|an|riangle)/g, '\\t$1')
    .replace(/\f(rac|orall|lat)/g, '\\f$1')
    .replace(/\r(ho|ightarrow|ight|angle|m)/g, '\\r$1')
    .replace(/[\u0008](eta|ar|egin|inom)/g, '\\b$1')
    .replace(/(\{)\s+ext\{/g, '$1\\text{')
    .replace(/(\s|^)ext\{/g, '$1\\text{');
}

/**
 * Converts either raw LaTeX or plain ASCII/Unicode AI formulas (like
 * `P + (1/2)*rho*v^2 = ধ্রুবক` or `m1*v1 + m2*v2 = m1*v1' + m2*v2'`)
 * into clean KaTeX-compatible LaTeX.
 */
export function formulaToLatex(raw: string): string {
  const repaired = repairJsonEscapedLatex(raw).replace(/"/g, '');
  const trimmed = repaired.trim().replace(/^\$\$?|\$\$?$/g, '').trim();
  if (!trimmed) return '';

  // Already contains LaTeX commands: normalize Unicode symbols & wrap Bengali words
  if (/\\[a-zA-Z]+/.test(trimmed)) {
    let s = trimmed;
    for (const [re, rep] of UNICODE_LATEX_MAP) {
      s = s.replace(re, rep);
    }
    return wrapBengaliInText(s).replace(/\s+/g, ' ').trim();
  }

  let s = trimmed;

  // Replace Unicode math symbols and super/subscripts
  for (const [re, rep] of UNICODE_LATEX_MAP) {
    s = s.replace(re, rep);
  }

  // Convert simple parenthesized fractions: (1/2) -> \frac{1}{2}, (a/b) -> \frac{a}{b}
  s = s.replace(/\(([A-Za-z0-9]+)\s*\/\s*([A-Za-z0-9]+)\)/g, '\\frac{$1}{$2}');

  // Convert standalone numeric fractions like 1/2
  s = s.replace(/(?<![A-Za-z0-9_])(\d+)\s*\/\s*(\d+)(?![A-Za-z0-9_])/g, '\\frac{$1}{$2}');

  // Convert sqrt(...)
  s = s.replace(/\bsqrt\(([^)]+)\)/gi, '\\sqrt{$1}');

  // Convert plain Greek variable names used as standalone tokens (skip existing \commands)
  s = s.replace(/(?<!\\)\b(alpha|beta|gamma|delta|epsilon|theta|lambda|omega|sigma|rho|phi|psi|tau|mu|pi|Delta|Sigma|Omega|Lambda|Theta|Pi)\b/g, (word) => {
    return GREEK_WORDS[word] ?? word;
  });

  // Convert multi-char word subscripts like p_initial -> p_{\text{initial}}
  s = s.replace(/([A-Za-z])_([A-Za-z]{2,})/g, '$1_{\\text{$2}}');

  // Convert simple variable-digit notation like m1, v2, F1, C6, H2, O2 (avoid touching LaTeX commands)
  s = s.replace(/(?<!\\)\b([A-Za-z])(\d+)(?=\b|'|\\|\*|\s|[+\-=)/])/g, '$1_{$2}');

  // Convert ASCII multiplication `*` -> `\cdot`
  s = s.replace(/\s*\*\s*/g, ' \\cdot ');

  // Convert bare exponents like v^2, x^n, 10^-3 -> v^{2}, x^{n}, 10^{-3}
  s = s.replace(/\^(-?[A-Za-z0-9]+)/g, '^{$1}');

  // Merge adjacent subscript/superscript tokens cleanly and wrap Bengali words
  s = wrapBengaliInText(s);

  return s.replace(/\s+/g, ' ').trim();
}

/**
 * Splits mixed prose containing `$...$` or `$$...$$` inline/display math
 * into safe renderable segments.
 */
export function splitInlineMath(input: string): MathSegment[] {
  if (!input) return [];
  const segments: MathSegment[] = [];
  const re = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(input)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        type: 'text',
        value: input.slice(lastIndex, match.index),
        display: false,
      });
    }
    const isDisplay = match[1] !== undefined;
    const rawMath = (isDisplay ? match[1] : match[2] || '').trim();
    if (rawMath) {
      segments.push({
        type: 'math',
        value: rawMath,
        display: isDisplay,
      });
    }
    lastIndex = re.lastIndex;
  }

  if (lastIndex < input.length) {
    segments.push({
      type: 'text',
      value: input.slice(lastIndex),
      display: false,
    });
  }

  return segments.length > 0 ? segments : [{ type: 'text', value: input, display: false }];
}
