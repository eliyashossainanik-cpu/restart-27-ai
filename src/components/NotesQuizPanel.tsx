import { useState } from 'react';
import { BookOpen, CheckCircle2, Copy, Download, Plus, RotateCw, Trash2 } from 'lucide-react';
import type { CustomSavedNote, Language, LessonDefinition } from '../types/studio';
import { calculateQuizScore, formatLessonAsMarkdown } from '../utils/lessonLogic';
import { FormulaMath, MathInline } from './MathText';

interface NotesQuizPanelProps {
  lesson: LessonDefinition;
  language: Language;
  customNotes: CustomSavedNote[];
  aiNoteBullets: string[];
  aiFormulas: { expression: string; meaning: string }[];
  aiFlashcards: { front: string; back: string }[];
  onAddNote: (title: string, content: string) => void;
  onDeleteNote: (id: string) => void;
}

type InnerTab = 'notes' | 'flashcards' | 'quiz';

export function NotesQuizPanel({
  lesson,
  language,
  customNotes,
  aiNoteBullets,
  aiFormulas,
  aiFlashcards,
  onAddNote,
  onDeleteNote,
}: NotesQuizPanelProps) {
  const [innerTab, setInnerTab] = useState<InnerTab>('notes');
  const [flippedMap, setFlippedMap] = useState<Record<string, boolean>>({});
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [copied, setCopied] = useState(false);

  const allFlashcards = [
    ...lesson.flashcards.map((fc) => ({
      id: fc.id,
      front: fc.front[language],
      back: fc.back[language],
    })),
    ...aiFlashcards.map((fc, idx) => ({
      id: `ai-fc-${idx}`,
      front: fc.front,
      back: fc.back,
    })),
  ];

  const quizScore = calculateQuizScore(
    lesson.quiz.map((q) => q.correctIndex),
    answers
  );

  const handleSaveNote = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = newTitle.trim();
    const cleanBody = newContent.trim();
    if (!cleanTitle || !cleanBody) return;
    onAddNote(cleanTitle, cleanBody);
    setNewTitle('');
    setNewContent('');
  };

  const handleExportMd = () => {
    const md = formatLessonAsMarkdown(lesson, language, customNotes);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${lesson.id}-notes.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyMd = async () => {
    const md = formatLessonAsMarkdown(lesson, language, customNotes);
    await navigator.clipboard?.writeText(md);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Sub-navigation + Export */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
        <div className="flex items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-muted)] p-1" role="tablist">
          {([
            ['notes', language === 'bn' ? 'অটো নোট' : 'Auto Notes'],
            ['flashcards', language === 'bn' ? 'ফ্ল্যাশকার্ড' : 'Flashcards'],
            ['quiz', language === 'bn' ? 'কুইজ' : 'Quick Quiz'],
          ] as [InnerTab, string][]).map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={innerTab === tab}
              onClick={() => setInnerTab(tab)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                innerTab === tab
                  ? 'bg-[var(--surface)] text-[var(--crimson)] shadow-sm border border-[var(--border-hairline)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)] border border-transparent'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyMd}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--crimson-border)] hover:text-[var(--crimson)] whitespace-nowrap shrink-0 transition-colors"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>{copied ? (language === 'bn' ? 'কপি হয়েছে' : 'Copied') : language === 'bn' ? 'কপি' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={handleExportMd}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--ink)] px-3 py-1.5 text-xs font-semibold text-[var(--surface)] hover:opacity-90 whitespace-nowrap shrink-0 transition-opacity"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{language === 'bn' ? 'ডাউনলোড .md' : 'Export .md'}</span>
          </button>
        </div>
      </div>

      {/* NOTES VIEW */}
      {innerTab === 'notes' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-6 shadow-xs">
              <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-faint)]">
                <BookOpen className="h-3.5 w-3.5 text-[var(--crimson)]" />
                <span>{lesson.category[language]} · {language === 'bn' ? 'স্বয়ংক্রিয় সারাংশ' : 'Auto Summary'}</span>
              </div>
              <h2 className="mt-2 font-display text-2xl font-bold text-[var(--ink)]">
                {lesson.title[language]}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-[var(--ink-muted)]">
                {lesson.notes.summary[language]}
              </p>

              <div className="mt-5 border-t border-[var(--border-hairline)] pt-4">
                <h3 className="text-sm font-bold text-[var(--ink)]">
                  {language === 'bn' ? 'মূল পয়েন্টসমূহ' : 'Key Takeaways'}
                </h3>
                <ul className="mt-3 space-y-2 text-sm text-[var(--ink-muted)]">
                  {lesson.notes.keyPoints.map((pt, i) => (
                    <li key={i} className="flex items-start gap-2.5">
                      <span className="mt-2 h-1.5 w-1.5 rounded-full bg-[var(--crimson)] shrink-0" />
                      <MathInline text={pt[language]} />
                    </li>
                  ))}
                  {aiNoteBullets.map((pt, i) => (
                    <li key={`ai-${i}`} className="flex items-start gap-2.5">
                      <span className="mt-2 h-1.5 w-1.5 rounded-full bg-[var(--sage)] shrink-0" />
                      <MathInline text={pt} />
                    </li>
                  ))}
                </ul>
              </div>

              {(lesson.notes.formulas.length > 0 || aiFormulas.length > 0) && (
                <div className="mt-5 border-t border-[var(--border-hairline)] pt-4">
                  <h3 className="text-sm font-bold text-[var(--ink)]">
                    {language === 'bn' ? 'গুরুত্বপূর্ণ সূত্র' : 'Key Formulas'}
                  </h3>
                  <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                    {lesson.notes.formulas.map((f, i) => (
                      <div key={i} className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-3">
                        <div className="overflow-x-auto text-sm font-bold text-[var(--crimson)]">
                          <FormulaMath expression={f.expression} />
                        </div>
                        <div className="mt-1 text-xs text-[var(--ink-muted)]">{f.meaning[language]}</div>
                      </div>
                    ))}
                    {aiFormulas.map((f, i) => (
                      <div key={`af-${i}`} className="rounded-xl border border-[var(--caption-border)] bg-[var(--caption-bg)] p-3">
                        <div className="overflow-x-auto text-sm font-bold text-[var(--crimson)]">
                          <FormulaMath expression={f.expression} />
                        </div>
                        <div className="mt-1 text-xs text-[var(--caption-ink)] opacity-85">{f.meaning}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-5 rounded-xl border border-[var(--caption-border)] bg-[var(--caption-bg)] p-4 text-xs leading-relaxed text-[var(--caption-ink)]">
                <strong className="font-bold">
                  {language === 'bn' ? 'পরীক্ষার টিপস: ' : 'Exam Tip: '}
                </strong>
                {lesson.notes.examTip[language]}
              </div>
            </section>

            {/* Saved custom notes list */}
            <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-6 shadow-xs">
              <h3 className="text-base font-bold text-[var(--ink)]">
                {language === 'bn' ? 'আমার সংরক্ষিত নোট' : 'My Saved Notes'} ({customNotes.length})
              </h3>
              {customNotes.length === 0 ? (
                <p className="mt-2 text-sm text-[var(--ink-faint)]">
                  {language === 'bn'
                    ? 'এখনো কোনো নিজস্ব নোট সংরক্ষণ করা হয়নি। ডানপাশের ফর্ম থেকে যোগ করুন।'
                    : 'No custom notes saved yet. Add one using the notebook form.'}
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {customNotes.map((note) => (
                    <div
                      key={note.id}
                      className="flex items-start justify-between gap-3 border-b border-[var(--border-hairline)] pb-3 last:border-b-0 last:pb-0"
                    >
                      <div>
                        <div className="text-sm font-bold text-[var(--ink)]">{note.title}</div>
                        <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)] whitespace-pre-wrap">
                          {note.content}
                        </p>
                        <div className="mt-1 font-mono text-[11px] text-[var(--ink-faint)] tabular-nums">{note.createdAt}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteNote(note.id)}
                        aria-label={`Delete note ${note.title}`}
                        className="rounded-lg p-1.5 text-[var(--ink-faint)] hover:bg-[var(--crimson-soft)] hover:text-[var(--crimson)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Add Custom Note Form */}
          <form
            onSubmit={handleSaveNote}
            className="h-fit space-y-3.5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-5 shadow-xs"
          >
            <h3 className="text-sm font-bold text-[var(--ink)]">
              {language === 'bn' ? 'নতুন নোট যোগ করুন' : 'Add Study Note'}
            </h3>
            <div>
              <label htmlFor="note-title" className="block text-xs font-semibold text-[var(--ink-muted)]">
                {language === 'bn' ? 'শিরোনাম' : 'Title'}
              </label>
              <input
                id="note-title"
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={language === 'bn' ? 'যেমন: নিউটনের মহাকর্ষ সূত্র' : 'e.g. Kepler 3rd Law'}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--crimson)] focus:bg-[var(--surface)] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="note-body" className="block text-xs font-semibold text-[var(--ink-muted)]">
                {language === 'bn' ? 'বিস্তারিত' : 'Note details'}
              </label>
              <textarea
                id="note-body"
                required
                rows={4}
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder={language === 'bn' ? 'গুরুত্বপূর্ণ তথ্য লিখুন...' : 'Write key facts to remember...'}
                className="mt-1 w-full resize-none rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--crimson)] focus:bg-[var(--surface)] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-teal-500 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:from-blue-500 hover:to-teal-400 transition-all"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{language === 'bn' ? 'নোট সংরক্ষণ করুন' : 'Save Note'}</span>
            </button>
          </form>
        </div>
      )}

      {/* FLASHCARDS VIEW */}
      {innerTab === 'flashcards' && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {allFlashcards.map((fc) => {
            const flipped = Boolean(flippedMap[fc.id]);
            return (
              <button
                key={fc.id}
                type="button"
                onClick={() => setFlippedMap((prev) => ({ ...prev, [fc.id]: !prev[fc.id] }))}
                className={`flex min-h-[168px] flex-col justify-between rounded-2xl border p-5 text-left transition-all shadow-xs ${
                  flipped
                    ? 'border-[var(--caption-border)] bg-[var(--caption-bg)]'
                    : 'border-[var(--border-hairline)] bg-[var(--surface)] hover:border-[var(--crimson-border)]'
                }`}
              >
                <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase tracking-wide text-[var(--ink-faint)]">
                  <span className={flipped ? 'text-[var(--crimson)]' : ''}>
                    {flipped
                      ? language === 'bn'
                        ? 'উত্তর'
                        : 'Answer'
                      : language === 'bn'
                        ? 'প্রশ্ন'
                        : 'Question'}
                  </span>
                  <RotateCw className="h-3.5 w-3.5" />
                </div>
                <div className="mt-3 text-sm font-semibold leading-relaxed text-[var(--ink)]">
                  {flipped ? fc.back : fc.front}
                </div>
                <div className="mt-4 text-[11px] text-[var(--ink-faint)]">
                  {language === 'bn' ? 'উল্টাতে ক্লিক করুন' : 'Click to flip'}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* QUIZ VIEW */}
      {innerTab === 'quiz' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] px-5 py-4 shadow-xs">
            <div>
              <div className="font-mono text-[11px] uppercase tracking-wide text-[var(--ink-faint)]">
                {language === 'bn' ? 'বর্তমান ফলাফল' : 'Live Quiz Score'}
              </div>
              <div className="mt-0.5 font-mono text-xl font-bold text-[var(--ink)] tabular-nums">
                {quizScore.correct} / {quizScore.total} <span className="text-[var(--crimson)]">({quizScore.percent}%)</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAnswers({})}
              className="rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--crimson-border)] hover:text-[var(--crimson)]"
            >
              {language === 'bn' ? 'আবার শুরু করুন' : 'Reset Quiz'}
            </button>
          </div>

          {lesson.quiz.map((q, qIdx) => {
            const chosen = answers[qIdx];
            const isAnswered = chosen !== undefined;
            const isCorrect = chosen === q.correctIndex;
            return (
              <div key={q.id} className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-5 shadow-xs">
                <h3 className="text-sm font-bold text-[var(--ink)]">
                  {qIdx + 1}. {q.question[language]}
                </h3>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {q.options.map((opt, oIdx) => {
                    const picked = chosen === oIdx;
                    let cls =
                      'border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--ink)] hover:border-[var(--crimson-border)]';
                    if (isAnswered) {
                      if (oIdx === q.correctIndex) {
                        cls = 'border-[var(--sage)] bg-[var(--sage-soft)] text-[var(--sage-badge-ink)]';
                      } else if (picked) {
                        cls = 'border-[var(--crimson)] bg-[var(--crimson-soft)] text-[var(--crimson)]';
                      }
                    }
                    return (
                      <button
                        key={oIdx}
                        type="button"
                        onClick={() => setAnswers((prev) => ({ ...prev, [qIdx]: oIdx }))}
                        className={`rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-colors ${cls}`}
                      >
                        {opt[language]}
                      </button>
                    );
                  })}
                </div>
                {isAnswered && (
                  <div className="mt-3 flex items-start gap-2 rounded-xl border border-[var(--caption-border)] bg-[var(--caption-bg)] p-3 text-xs text-[var(--caption-ink)]">
                    <CheckCircle2
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        isCorrect ? 'text-[var(--sage)]' : 'text-[var(--crimson)]'
                      }`}
                    />
                    <span>
                      <strong>
                        {isCorrect
                          ? language === 'bn'
                            ? 'সঠিক! '
                            : 'Correct! '
                          : language === 'bn'
                            ? 'আবার দেখুন: '
                            : 'Review: '}
                      </strong>
                      {q.explanation[language]}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
