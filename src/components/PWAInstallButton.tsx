import { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  language: 'bn' | 'en';
  variant?: 'header' | 'card' | 'footer' | 'sidebar';
}

export function PWAInstallButton({ language, variant = 'header' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const label = language === 'bn' ? 'অ্যাপ ইনস্টল' : 'Install App';

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  const buttonClass =
    variant === 'footer'
      ? 'inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--crimson)] transition-colors'
      : variant === 'sidebar'
        ? 'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] transition-colors'
        : variant === 'card'
          ? 'inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--crimson-border)] bg-[var(--crimson-soft)] px-4 py-2 text-sm font-semibold text-[var(--crimson)] hover:border-transparent hover:bg-gradient-to-r hover:from-blue-600 hover:to-teal-500 hover:text-white transition-all'
          : 'hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink-muted)] hover:border-[var(--crimson-border)] hover:text-[var(--crimson)] transition-colors whitespace-nowrap shrink-0';

  return (
    <>
      <button type="button" onClick={handleClick} className={buttonClass}>
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>{label}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label={language === 'bn' ? 'RESTART AI অ্যাপ ইনস্টল গাইড' : 'Install RESTART AI App'}
        >
          <div className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="RESTART AI"
                  className="h-12 w-12 rounded-xl border border-[var(--border-hairline)] shadow-sm"
                />
                <div>
                  <h3 className="font-display text-base font-bold text-[var(--ink)]">
                    {language === 'bn' ? 'RESTART AI ইনস্টল করুন' : 'Install RESTART AI'}
                  </h3>
                  <p className="text-xs text-[var(--ink-muted)]">
                    {language === 'bn'
                      ? 'হোম স্ক্রিনে রাখুন, দ্রুত ও অফলাইনে পড়ুন'
                      : 'Fast app launch & offline cached lessons'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded-lg p-1.5 text-[var(--ink-faint)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-muted)] p-4 text-sm text-[var(--ink-muted)]">
              {isIOS ? (
                <>
                  <p className="flex items-center gap-2 font-semibold text-[var(--ink)]">
                    <Smartphone className="h-4 w-4 text-[var(--crimson)]" />
                    {language === 'bn' ? 'iPhone / iPad (Safari):' : 'iPhone / iPad (Safari):'}
                  </p>
                  <ol className="list-inside list-decimal space-y-1 text-[var(--ink-muted)]">
                    <li>
                      {language === 'bn'
                        ? 'Safari-এর নিচের Share আইকনে ট্যাপ করুন।'
                        : 'Tap the Share icon in Safari.'}
                    </li>
                    <li>
                      {language === 'bn'
                        ? '“Add to Home Screen” নির্বাচন করে Add চাপুন।'
                        : 'Choose “Add to Home Screen” and tap Add.'}
                    </li>
                  </ol>
                </>
              ) : (
                <>
                  <p className="font-semibold text-[var(--ink)]">
                    {language === 'bn' ? 'Android বা কম্পিউটার (Chrome / Edge):' : 'Android / Desktop (Chrome / Edge):'}
                  </p>
                  <ol className="list-inside list-decimal space-y-1 text-[var(--ink-muted)]">
                    <li>
                      {language === 'bn'
                        ? 'ব্রাউজারের অ্যাড্রেস বারের ডানদিকে Install আইকন বা মেনু (⋮) খুলুন।'
                        : 'Open the Install icon in the address bar or browser menu (⋮).'}
                    </li>
                    <li>
                      {language === 'bn'
                        ? '“Install app” / “Add to Home screen” ক্লিক করুন।'
                        : 'Select “Install app” or “Add to Home screen”.'}
                    </li>
                  </ol>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full rounded-lg bg-[var(--ink)] py-2.5 text-sm font-semibold text-[var(--surface)] hover:opacity-90 transition-opacity"
            >
              {language === 'bn' ? 'বুঝেছি' : 'Got it'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineBanner({ language }: { language: 'bn' | 'en' }) {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-lg border border-[var(--caption-border)] bg-[var(--caption-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--caption-ink)] shadow-lg">
      <WifiOff className="h-3.5 w-3.5 text-[var(--crimson)]" />
      <span>
        {language === 'bn'
          ? 'অফলাইন মোড — সংরক্ষিত লেসন চালু আছে'
          : 'Offline mode — showing cached lessons'}
      </span>
    </div>
  );
}
