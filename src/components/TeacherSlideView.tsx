import { BookOpen, Lightbulb, Sparkles } from 'lucide-react';
import type { SketchStep } from '../types/liveSketch';
import type { Language } from '../types/studio';
import { FormulaMath, MathInline } from './MathText';

interface TeacherSlideViewProps {
  step: SketchStep;
  stepIndex: number;
  totalSteps: number;
  subjectTag: string;
  language: Language;
  isExpanded: boolean;
  slideKind?: 'comparison' | 'formula' | 'concept';
}

export function TeacherSlideView({
  step,
  stepIndex,
  totalSteps,
  subjectTag,
  language,
  isExpanded,
  slideKind = 'concept',
}: TeacherSlideViewProps) {
  const rawPoints =
    step.slidePoints && step.slidePoints.length > 0
      ? step.slidePoints
      : [
          step.keyConcept,
          ...(step.detailText
            ? step.detailText
                .split(/(?<=[।.!?])\s+/)
                .map((s) => s.trim())
                .filter(Boolean)
            : []),
        ].filter((p): p is string => Boolean(p && p.trim()));

  const uniquePoints = Array.from(new Set(rawPoints.map((p) => p.trim()))).slice(0, 5);
  const highlightText = step.slideHighlight || step.keyConcept;

  return (
    <div
      className={`relative flex w-full flex-col justify-between overflow-hidden bg-[var(--board-bg)] p-5 sm:p-7 lg:p-9 ${
        isExpanded
          ? 'min-h-[480px] sm:min-h-[580px] lg:min-h-[660px]'
          : 'min-h-[420px] sm:min-h-[520px] lg:min-h-[580px] xl:min-h-[620px]'
      }`}
    >
      {/* Subtle architectural slide frame accent */}
      <div
        className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-[var(--crimson)]"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute right-0 top-0 h-32 w-32 rounded-bl-full bg-[var(--crimson-soft)]/50"
        aria-hidden="true"
      />

      {/* Top Slide Header */}
      <div className="relative z-10 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--crimson)]">
            <BookOpen className="h-3.5 w-3.5" />
            <span>
              {slideKind === 'comparison'
                ? language === 'bn'
                  ? 'তুলনামূলক বিশ্লেষণ'
                  : 'Comparison Slide'
                : slideKind === 'formula'
                  ? language === 'bn'
                    ? 'সূত্র ও ব্যাখ্যা'
                    : 'Formula Breakdown'
                  : language === 'bn'
                    ? 'লেকচার স্লাইড'
                    : 'Lecture Slide'}
            </span>
            {subjectTag ? (
              <>
                <span className="text-[var(--ink-faint)]">·</span>
                <span className="text-[var(--ink-muted)]">{subjectTag}</span>
              </>
            ) : null}
          </div>
          <span className="font-mono text-[11px] font-semibold text-[var(--ink-faint)] tabular-nums">
            {String(stepIndex + 1).padStart(2, '0')} / {String(totalSteps).padStart(2, '0')}
          </span>
        </div>

        <div className="pt-1">
          <h2 className="font-display text-xl font-bold leading-snug tracking-tight text-[var(--ink)] sm:text-2xl lg:text-[26px]">
            {step.stepTitle}
          </h2>
          {step.slideSubtitle ? (
            <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-[var(--ink-muted)]">
              <MathInline text={step.slideSubtitle} />
            </p>
          ) : null}
        </div>
      </div>

      {/* Main Slide Body */}
      <div className="relative z-10 my-5 flex flex-1 flex-col justify-center gap-4">
        {/* Highlighted Formula Card */}
        {step.formula ? (
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface)] px-5 py-4 shadow-sm">
            <p className="mb-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-faint)]">
              {language === 'bn' ? 'মূল সূত্র' : 'Key Formula'}
            </p>
            <div className="overflow-x-auto text-center text-base font-semibold text-blue-700 sm:text-lg dark:text-blue-400">
              <FormulaMath expression={step.formula} displayMode />
            </div>
          </div>
        ) : null}

        {/* Structured Key Points */}
        {uniquePoints.length > 0 ? (
          <ul className="space-y-2.5">
            {uniquePoints.map((pt, i) => (
              <li
                key={i}
                className="flex items-start gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface)]/85 px-4 py-3 text-sm leading-relaxed text-[var(--ink)] sm:text-[15px]"
              >
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--crimson-soft)] font-mono text-xs font-bold text-[var(--crimson)] tabular-nums">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <MathInline text={pt} />
                </span>
              </li>
            ))}
          </ul>
        ) : null}

        {/* Optional Key Takeaway / Highlight */}
        {highlightText && !uniquePoints.includes(highlightText.trim()) ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-xs leading-relaxed text-[var(--ink)] sm:text-[13px]">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              <MathInline text={highlightText} />
            </span>
          </div>
        ) : null}
      </div>

      {/* Footer Example / Teacher Tip */}
      {(step.exampleText || step.teacherTip) && (
        <div className="relative z-10 grid gap-2.5 border-t border-[var(--border-hairline)] pt-3.5 sm:grid-cols-2">
          {step.exampleText ? (
            <div className="rounded-lg bg-[var(--surface)]/75 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              <span className="font-semibold text-[var(--ink)]">
                {language === 'bn' ? 'উদাহরণ: ' : 'Example: '}
              </span>
              <MathInline text={step.exampleText} />
            </div>
          ) : null}
          {step.teacherTip ? (
            <div className="flex items-start gap-2 rounded-lg bg-[var(--sage-soft)]/70 px-3.5 py-2.5 text-xs leading-relaxed text-[var(--ink)]">
              <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--sage)]" />
              <span>
                <MathInline text={step.teacherTip} />
              </span>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
