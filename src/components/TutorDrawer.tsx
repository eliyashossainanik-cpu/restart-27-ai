import { useState } from 'react';
import { FileText, Send, Volume2, VolumeX, X } from 'lucide-react';
import type { ChatMessage, Language } from '../types/studio';

interface TutorDrawerProps {
  open: boolean;
  onClose: () => void;
  language: Language;
  messages: ChatMessage[];
  isThinking: boolean;
  errorText: string | null;
  speechEnabled: boolean;
  onToggleSpeech: () => void;
  studyContext: string;
  onStudyContextChange: (val: string) => void;
  onSubmitPrompt: (prompt: string) => void;
}

const SAMPLE_PROMPTS = {
  en: [
    'Explain DNA double helix base pairing step by step',
    'Draw double circulation of the human heart on the board',
    'Show the asteroid belt and explain Kepler’s 3rd law',
    'Summarize Bohr atomic shell formula 2n² with flashcards',
  ],
  bn: [
    'DNA দ্বিসূত্রক গঠন ধাপে ধাপে বুঝিয়ে দাও',
    'বোর্ডে মানব হৃৎপিণ্ডের দ্বৈত রক্ত সঞ্চালন আঁকো',
    'সৌরজগতের গ্রহাণুপুঞ্জ ও কেপলারের সূত্র দেখাও',
    'বোর পরমাণু মডেলের 2n² সূত্র ও নোট তৈরি করো',
  ],
};

export function TutorDrawer({
  open,
  onClose,
  language,
  messages,
  isThinking,
  errorText,
  speechEnabled,
  onToggleSpeech,
  studyContext,
  onStudyContextChange,
  onSubmitPrompt,
}: TutorDrawerProps) {
  const [input, setInput] = useState('');
  const [showContext, setShowContext] = useState(false);

  if (!open) return null;

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = input.trim();
    if (!clean || isThinking) return;
    onSubmitPrompt(clean);
    setInput('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={language === 'bn' ? 'RESTART AI টিউটর চ্যাট' : 'RESTART AI Tutor Drawer'}
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-[var(--border-hairline)] bg-[var(--paper-bg)] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--surface)] px-5 py-4">
          <div>
            <h2 className="font-display text-base font-bold text-[var(--ink)]">
              {language === 'bn' ? 'টিউটরকে জিজ্ঞাসা করুন' : 'Ask RESTART AI'}
            </h2>
            <p className="text-xs text-[var(--ink-muted)]">
              {language === 'bn'
                ? 'হোয়াইটবোর্ড চিত্র ও নোট একসাথে আপডেট হবে'
                : 'Updates the whiteboard diagram and study notes live'}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleSpeech}
              aria-label={speechEnabled ? 'Mute voice replies' : 'Enable voice replies'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              {speechEnabled ? <Volume2 className="h-4 w-4 text-[var(--crimson)]" /> : <VolumeX className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close tutor panel"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Optional Study Material Paste */}
        <div className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-5 py-2.5">
          <button
            type="button"
            onClick={() => setShowContext((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--crimson)] hover:underline"
          >
            <FileText className="h-3.5 w-3.5" />
            <span>
              {showContext
                ? language === 'bn'
                  ? 'পাঠ্যবইয়ের টেক্সট লুকান'
                  : 'Hide textbook context'
                : language === 'bn'
                  ? 'বই বা পিডিএফ টেক্সট পেস্ট করুন'
                  : 'Paste textbook or notes context'}
            </span>
          </button>
          {showContext && (
            <textarea
              rows={3}
              value={studyContext}
              onChange={(e) => onStudyContextChange(e.target.value)}
              placeholder={
                language === 'bn'
                  ? 'যে অংশটি বুঝতে চান তা এখানে পেস্ট করুন...'
                  : 'Paste a textbook paragraph, formula, or lecture excerpt...'
              }
              className="mt-2 w-full resize-none rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] p-2.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--crimson)] focus:outline-none"
            />
          )}
        </div>

        {/* Conversation */}
        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {messages.length === 0 && (
            <div className="space-y-2">
              <p className="font-mono text-[11px] font-bold uppercase tracking-wide text-[var(--ink-faint)]">
                {language === 'bn' ? 'একটি উদাহরণ নির্বাচন করুন:' : 'Try asking:'}
              </p>
              {SAMPLE_PROMPTS[language].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => onSubmitPrompt(sample)}
                  className="block w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface)] px-3.5 py-2.5 text-left text-xs font-medium text-[var(--ink)] hover:border-[var(--crimson-border)] hover:bg-[var(--crimson-soft)] transition-colors"
                >
                  {sample}
                </button>
              ))}
            </div>
          )}

          {messages.map((m) => (
            <div
              key={m.id}
              className={`rounded-xl px-4 py-3 text-sm leading-relaxed ${
                m.role === 'user'
                  ? 'ml-8 bg-[var(--ink)] text-[var(--surface)]'
                  : 'mr-4 border border-[var(--border-hairline)] bg-[var(--surface)] text-[var(--ink)]'
              }`}
            >
              <div>{m.text}</div>
              <div
                className={`mt-1 font-mono text-[10px] tabular-nums ${
                  m.role === 'user' ? 'opacity-70' : 'text-[var(--ink-faint)]'
                }`}
              >
                {m.timestamp}
              </div>
            </div>
          ))}

          {isThinking && (
            <div className="mr-8 rounded-xl border border-[var(--caption-border)] bg-[var(--caption-bg)] px-4 py-3 text-xs font-medium text-[var(--caption-ink)]">
              {language === 'bn'
                ? 'টিউটর ২ডি বোর্ড ও নোট প্রস্তুত করছে...'
                : 'Preparing your whiteboard diagram and notes...'}
            </div>
          )}

          {errorText && (
            <div className="rounded-xl border border-[var(--crimson-border)] bg-[var(--crimson-soft)] px-3.5 py-2.5 text-xs font-medium text-[var(--crimson)]">
              {errorText}
            </div>
          )}
        </div>

        {/* Input */}
        <form onSubmit={handleSend} className="border-t border-[var(--border-hairline)] bg-[var(--surface)] p-4">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                language === 'bn'
                  ? 'যেকোনো প্রশ্ন লিখুন...'
                  : 'Ask any study question...'
              }
              className="flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--crimson)] focus:bg-[var(--surface)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={isThinking || !input.trim()}
              aria-label="Send question"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-teal-500 text-white hover:from-blue-500 hover:to-teal-400 disabled:bg-none disabled:bg-[var(--surface-muted)] disabled:text-[var(--ink-faint)] transition-all"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
