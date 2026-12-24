import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bookmark,
  BookOpen,
  Clock,
  Layers,
  LogIn,
  Play,
  RefreshCw,
  Shield,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  updateDoc,
  where,
  serverTimestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';
import { PWAInstallButton } from './PWAInstallButton';

interface CloudLessonRow {
  id: string;
  title: string;
  subjectTag: string;
  language: 'bn' | 'en';
  summary: string;
  stepCount: number;
  bookmarked: boolean;
}

interface QuotaSnapshot {
  dailyLimit: number | null;
  used: number;
  remaining: number;
  dailyResetAt: number;
  aiBurstUsed: number;
  aiBurstLimit: number;
  aiBurstRemaining: number;
  aiResetAt: number | null;
  ttsBurstUsed: number;
  ttsBurstLimit: number;
  ttsBurstRemaining: number;
  ttsResetAt: number | null;
  geminiTtsLimitedUntil: number | null;
  serverNow: number;
}

interface StudentDashboardProps {
  language: 'bn' | 'en';
  onOpenTopic: (topic: string) => void;
  cachedCount: number;
  onOpenAdmin?: () => void;
  onSignIn?: () => void;
}

function formatDurationLeft(ms: number, lang: 'bn' | 'en'): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  if (totalSec < 60) {
    return lang === 'bn' ? `${totalSec} সেকেন্ড` : `${totalSec}s`;
  }
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (mins < 60) {
    return lang === 'bn'
      ? secs > 0
        ? `${mins} মি. ${secs} সে.`
        : `${mins} মিনিট`
      : secs > 0
        ? `${mins}m ${secs}s`
        : `${mins}m`;
  }
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return lang === 'bn'
    ? remMins > 0
      ? `${hrs} ঘণ্টা ${remMins} মি.`
      : `${hrs} ঘণ্টা`
    : remMins > 0
      ? `${hrs}h ${remMins}m`
      : `${hrs}h`;
}

export function StudentDashboard({
  language,
  onOpenTopic,
  cachedCount,
  onOpenAdmin,
  onSignIn,
}: StudentDashboardProps) {
  const {
    user,
    profile,
    isAdmin,
    signingIn,
    signInWithGoogle,
    effectiveDailyUsed,
    effectiveDailyLimit,
    curatedTopics,
    getIdToken,
  } = useAuth();

  const [savedLessons, setSavedLessons] = useState<CloudLessonRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [quota, setQuota] = useState<QuotaSnapshot | null>(null);
  const [quotaLoading, setQuotaLoading] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const fetchQuota = useCallback(async () => {
    setQuotaLoading(true);
    try {
      const token = await getIdToken();
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch('/api/quota', { headers });
      if (res.ok) {
        const data = (await res.json()) as QuotaSnapshot;
        setQuota(data);
        setNowMs(Date.now());
      }
    } catch {
      // ignore transient network errors
    } finally {
      setQuotaLoading(false);
    }
  }, [getIdToken]);

  useEffect(() => {
    void fetchQuota();
  }, [fetchQuota, user]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!user) {
      setSavedLessons([]);
      return;
    }
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const q = query(
          collection(db, 'saved_lessons'),
          where('ownerId', '==', user.uid),
          orderBy('updatedAt', 'desc'),
          limit(24)
        );
        const snap = await getDocs(q);
        if (!active) return;
        setSavedLessons(
          snap.docs.map((d) => {
            const x = d.data();
            return {
              id: d.id,
              title: String(x.title || ''),
              subjectTag: String(x.subjectTag || 'General'),
              language: x.language === 'en' ? 'en' : 'bn',
              summary: String(x.summary || ''),
              stepCount: Number(x.stepCount || 5),
              bookmarked: Boolean(x.bookmarked),
            };
          })
        );
      } catch (err) {
        // Fallback without orderBy index if index isn't ready yet
        try {
          const fallbackQ = query(
            collection(db, 'saved_lessons'),
            where('ownerId', '==', user.uid),
            limit(24)
          );
          const snap = await getDocs(fallbackQ);
          if (!active) return;
          setSavedLessons(
            snap.docs.map((d) => {
              const x = d.data();
              return {
                id: d.id,
                title: String(x.title || ''),
                subjectTag: String(x.subjectTag || 'General'),
                language: x.language === 'en' ? 'en' : 'bn',
                summary: String(x.summary || ''),
                stepCount: Number(x.stepCount || 5),
                bookmarked: Boolean(x.bookmarked),
              };
            })
          );
        } catch (fallbackErr) {
          handleFirestoreError(fallbackErr, OperationType.LIST, 'saved_lessons');
        }
        console.warn('Index fallback used for saved_lessons:', err);
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [user]);

  const toggleBookmark = async (row: CloudLessonRow) => {
    try {
      await updateDoc(doc(db, 'saved_lessons', row.id), {
        bookmarked: !row.bookmarked,
        updatedAt: serverTimestamp(),
      });
      setSavedLessons((prev) =>
        prev.map((item) => (item.id === row.id ? { ...item, bookmarked: !row.bookmarked } : item))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `saved_lessons/${row.id}`);
    }
  };

  const removeLesson = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'saved_lessons', id));
      setSavedLessons((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `saved_lessons/${id}`);
    }
  };

  const totalStudied = Math.max(profile?.totalLessons ?? 0, effectiveDailyUsed);
  const activeDailyCap =
    quota?.dailyLimit ?? (effectiveDailyLimit > 0 ? effectiveDailyLimit : null);
  const todayUsedCount = Math.max(effectiveDailyUsed, quota?.used ?? 0);

  const aiBurstActive = Boolean(quota?.aiResetAt && quota.aiResetAt > nowMs);
  const aiBurstUsed = aiBurstActive ? quota?.aiBurstUsed ?? 0 : 0;
  const aiBurstLimit = quota?.aiBurstLimit ?? 24;
  const aiResetLeftMs = aiBurstActive && quota?.aiResetAt ? quota.aiResetAt - nowMs : 0;

  const geminiTtsLimitedLeftMs =
    quota?.geminiTtsLimitedUntil && quota.geminiTtsLimitedUntil > nowMs
      ? quota.geminiTtsLimitedUntil - nowMs
      : 0;

  const nextLocalMidnightMs = (() => {
    const d = new Date(nowMs);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0).getTime();
  })();
  const dailyResetLeftMs = Math.max(0, (quota?.dailyResetAt ?? nextLocalMidnightMs) - nowMs);

  const fallbackRecommended =
    language === 'bn'
      ? [
          { title: 'রকেট কীভাবে উড়ে?', tag: 'গতিসূত্র' },
          { title: 'স্যাটেলাইট কীভাবে চলে?', tag: 'পদার্থবিজ্ঞান' },
          { title: 'বৃষ্টি কীভাবে হয়?', tag: 'পানিচক্র' },
          { title: 'বিদ্যুৎ কীভাবে তৈরি হয়?', tag: 'তড়িৎ বিজ্ঞান' },
          { title: 'হৃৎপিণ্ড কীভাবে কাজ করে?', tag: 'জীববিজ্ঞান' },
          { title: 'ওহমের সূত্র ও সার্কিট', tag: 'পদার্থবিজ্ঞান' },
        ]
      : [
          { title: 'How do satellites stay in orbit?', tag: 'Physics' },
          { title: 'How does photosynthesis work?', tag: 'Biology' },
          { title: 'How does a rocket launch?', tag: 'Mechanics' },
          { title: 'How is electricity generated?', tag: 'Energy' },
        ];

  const featuredFromAdmin = curatedTopics
    .filter((c) => c.featured && c.language === language)
    .map((c) => ({ title: c.title, tag: c.subjectTag }));
  const recommended = [
    ...featuredFromAdmin,
    ...fallbackRecommended.filter(
      (f) => !featuredFromAdmin.some((a) => a.title.toLowerCase() === f.title.toLowerCase())
    ),
  ].slice(0, 6);

  return (
    <div className="space-y-5">
      {/* Hero Profile Banner */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-6 shadow-sm">
        <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={profile?.displayName || 'Student'}
                className="h-14 w-14 rounded-xl border border-[var(--border-hairline)] object-cover"
              />
            ) : (
              <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-[var(--ink)] font-mono text-xl font-bold text-[var(--surface)]">
                {(profile?.displayName || 'S').charAt(0).toUpperCase()}
              </div>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-xl font-bold text-[var(--ink)]">
                  {user
                    ? language === 'bn'
                      ? `স্বাগতম, ${profile?.displayName || 'শিক্ষার্থী'}`
                      : `Welcome back, ${profile?.displayName || 'Student'}`
                    : language === 'bn'
                      ? 'স্টুডেন্ট ড্যাশবোর্ড'
                      : 'Student Dashboard'}
                </h1>
                {isAdmin && (
                  <span className="inline-flex items-center gap-1 rounded border border-[var(--crimson-border)] bg-[var(--crimson-soft)] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[var(--crimson)]">
                    <Shield className="h-3 w-3" />
                    Admin
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-sm text-[var(--ink-muted)]">
                {user
                  ? language === 'bn'
                    ? 'তোমার সব ক্লাসরুম লেসন, ব্যবহার হিসাব ও নোট এক জায়গায় সাজানো আছে।'
                    : 'Your classroom lessons, usage status, and study history are organized here.'
                  : language === 'bn'
                    ? 'ডিফল্ট লেসনগুলো এখনই অফলাইনে শিখতে পারো। ক্লাউডে সেভ করতে Google দিয়ে সাইন ইন করো।'
                    : 'Explore built-in lessons anytime, or sign in with Google to sync saved lessons across devices.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isAdmin && onOpenAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="inline-flex items-center gap-2 rounded-lg border border-blue-500/40 bg-gradient-to-r from-blue-600 to-teal-500 px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 hover:from-blue-500 hover:to-teal-400 transition-all"
              >
                <Shield className="h-4 w-4" />
                {language === 'bn' ? 'অ্যাডমিন প্যানেল খুলুন' : 'Open Admin Panel'}
              </button>
            )}
            <PWAInstallButton language={language} variant="card" />
            {!user && (
              <button
                type="button"
                onClick={() => void (onSignIn ? onSignIn() : signInWithGoogle())}
                disabled={signingIn}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--ink)] px-4 py-2 text-sm font-semibold text-[var(--surface)] hover:opacity-90 disabled:opacity-60 transition-opacity"
              >
                <LogIn className="h-4 w-4 text-[var(--crimson)]" />
                {language === 'bn' ? 'Google দিয়ে সাইন ইন' : 'Continue with Google'}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Metrics Grid */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-5 shadow-sm">
          <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--ink-faint)]">
            <span>{language === 'bn' ? 'মোট সম্পন্ন লেসন' : 'LESSONS STUDIED'}</span>
            <BookOpen className="h-4 w-4 text-[var(--crimson)]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[var(--ink)] tabular-nums">
            {totalStudied}
          </p>
          <p className="mt-1 text-xs text-[var(--ink-faint)]">
            {user
              ? language === 'bn' ? 'অ্যাকাউন্টে সংরক্ষিত হিসাব' : 'Synced with your account'
              : language === 'bn' ? 'এই ডিভাইসে সম্পন্ন লেসন' : 'Studied on this device'}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-5 shadow-sm">
          <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--ink-faint)]">
            <span>{language === 'bn' ? 'অফলাইন ক্যাশ' : 'OFFLINE CACHE'}</span>
            <Clock className="h-4 w-4 text-[#B45309] dark:text-[#FBBF24]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[var(--ink)] tabular-nums">{cachedCount}</p>
          <p className="mt-1 text-xs text-[var(--ink-faint)]">
            {language === 'bn' ? 'ইন্টারনেট ছাড়াও দ্রুত চালু হবে' : 'Ready for instant offline replay'}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-5 shadow-sm">
          <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--ink-faint)]">
            <span>{language === 'bn' ? 'ক্লাউডে সেভ করা' : 'SAVED LESSONS'}</span>
            <Layers className="h-4 w-4 text-[var(--sage)]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[var(--ink)] tabular-nums">
            {savedLessons.length}
          </p>
          <p className="mt-1 text-xs text-[var(--ink-faint)]">
            {language === 'bn' ? 'বুকমার্ক ও পুনরায় অনুশীলনযোগ্য' : 'Bookmarked & ready to review'}
          </p>
        </div>
      </section>

      {/* Live Usage & Reset Schedule */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-[var(--ink)]">
              <Activity className="h-4 w-4 text-[var(--crimson)]" />
              {language === 'bn' ? 'ব্যবহার ও রিসেট সময়সূচি' : 'Live Usage & Reset Schedule'}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              {language === 'bn'
                ? 'কতটুকু AI ব্যবহার হয়েছে এবং লিমিট পূর্ণ হলে কখন আবার চালু হবে তা এখানে লাইভ দেখা যাবে।'
                : 'See real-time AI usage and exact countdowns for when limits refresh.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void fetchQuota()}
            disabled={quotaLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${quotaLoading ? 'animate-spin' : ''}`} />
            <span>{language === 'bn' ? 'রিফ্রেশ' : 'Refresh'}</span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          {/* Today's AI Usage */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--ink-muted)]">
              <span>{language === 'bn' ? 'আজকের নতুন AI লেসন' : "Today's New AI Lessons"}</span>
              <Sparkles className="h-3.5 w-3.5 text-[var(--crimson)]" />
            </div>
            <p className="mt-2 font-mono text-xl font-bold text-[var(--ink)] tabular-nums">
              {activeDailyCap
                ? `${todayUsedCount} / ${activeDailyCap}`
                : language === 'bn'
                  ? `${todayUsedCount}টি · আনলিমিটেড`
                  : `${todayUsedCount} · Unlimited`}
            </p>
            <p className="mt-1.5 text-xs text-[var(--ink-muted)]">
              {activeDailyCap
                ? todayUsedCount >= activeDailyCap
                  ? language === 'bn'
                    ? `আজকের বরাদ্দ পূর্ণ · রিসেট হবে ${formatDurationLeft(dailyResetLeftMs, 'bn')} পর`
                    : `Daily limit reached · resets in ${formatDurationLeft(dailyResetLeftMs, 'en')}`
                  : language === 'bn'
                    ? `আরও ${Math.max(0, activeDailyCap - todayUsedCount)}টি বাকি · রিসেট ${formatDurationLeft(dailyResetLeftMs, 'bn')} পর`
                    : `${Math.max(0, activeDailyCap - todayUsedCount)} left · resets in ${formatDurationLeft(dailyResetLeftMs, 'en')}`
                : language === 'bn'
                  ? 'দৈনিক কোনো কড়া লিমিট নেই — সারাদিন পড়া যাবে'
                  : 'No daily cap — study freely all day'}
            </p>
          </div>

          {/* Per-Minute Rate Capacity */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--ink-muted)]">
              <span>{language === 'bn' ? 'প্রতি মিনিটে প্রশ্ন ক্ষমতা' : 'Per-Minute AI Capacity'}</span>
              <Clock className="h-3.5 w-3.5 text-[#B45309] dark:text-[#FBBF24]" />
            </div>
            <p className="mt-2 font-mono text-xl font-bold text-[var(--ink)] tabular-nums">
              {aiBurstUsed} / {aiBurstLimit}
            </p>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
              <div
                className={`h-full rounded-full transition-all ${
                  aiBurstUsed >= aiBurstLimit ? 'bg-[var(--crimson)]' : 'bg-[var(--sage)]'
                }`}
                style={{ width: `${Math.min(100, Math.round((aiBurstUsed / aiBurstLimit) * 100))}%` }}
              />
            </div>
            <p className="mt-1.5 text-xs text-[var(--ink-muted)]">
              {aiBurstUsed >= aiBurstLimit && aiResetLeftMs > 0
                ? language === 'bn'
                  ? `সাময়িক বিরতি · আবার প্রশ্ন করা যাবে ${formatDurationLeft(aiResetLeftMs, 'bn')} পর`
                  : `Cooldown active · ready again in ${formatDurationLeft(aiResetLeftMs, 'en')}`
                : aiBurstUsed > 0 && aiResetLeftMs > 0
                  ? language === 'bn'
                    ? `এই মিনিটে ${aiBurstLimit - aiBurstUsed}টি বাকি · রিসেট ${formatDurationLeft(aiResetLeftMs, 'bn')} পর`
                    : `${aiBurstLimit - aiBurstUsed} left this min · resets in ${formatDurationLeft(aiResetLeftMs, 'en')}`
                  : language === 'bn'
                    ? `প্রস্তুত — মিনিটে সর্বোচ্চ ${aiBurstLimit}টি নতুন AI প্রশ্ন`
                    : `Ready — up to ${aiBurstLimit} new AI prompts/min`}
            </p>
          </div>

          {/* Voice & Cache Status */}
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-[var(--ink-muted)]">
              <span>{language === 'bn' ? 'ভয়েস ও ক্যাশ অবস্থা' : 'Voice & Cache Status'}</span>
              <Volume2 className="h-3.5 w-3.5 text-[var(--sage)]" />
            </div>
            <p className="mt-2 text-sm font-bold text-[var(--ink)]">
              {geminiTtsLimitedLeftMs > 0
                ? language === 'bn'
                  ? 'নিরবচ্ছিন্ন MP3 ভয়েস চালু'
                  : 'Continuous MP3 Voice Active'
                : language === 'bn'
                  ? 'HD বাংলা ও ইংরেজি ভয়েস সক্রিয়'
                  : 'HD Bilingual Voice Active'}
            </p>
            <p className="mt-1.5 text-xs text-[var(--ink-muted)]">
              {geminiTtsLimitedLeftMs > 0
                ? language === 'bn'
                  ? `Gemini HD ভয়েস কোটা ${formatDurationLeft(geminiTtsLimitedLeftMs, 'bn')} পর রিসেট হবে; এখন MP3 ভয়েস চলবে।`
                  : `Gemini HD TTS resets in ${formatDurationLeft(geminiTtsLimitedLeftMs, 'en')}; MP3 voice continues seamlessly.`
                : language === 'bn'
                  ? 'তৈরি ও ক্যাশ করা লেসন দেখলে কোনো লিমিট বা কোটা কাটে না।'
                  : 'Replaying saved or cached lessons never uses your AI quota.'}
            </p>
          </div>
        </div>
      </section>

      {/* Recommended Quick Topics */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-6 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-[var(--ink)]">
            <Sparkles className="h-4 w-4 text-[var(--crimson)]" />
            {language === 'bn' ? 'জনপ্রিয় বিষয় শুরু করো' : 'Recommended Topics'}
          </h2>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {recommended.map((item) => (
            <button
              key={item.title}
              type="button"
              onClick={() => onOpenTopic(item.title)}
              className="group flex items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-4 py-3 text-left transition-all hover:border-[var(--crimson-border)] hover:bg-[var(--crimson-soft)]"
            >
              <div>
                <p className="text-sm font-semibold text-[var(--ink)] group-hover:text-[var(--crimson)]">
                  {item.title}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-[var(--ink-faint)]">{item.tag}</p>
              </div>
              <Play className="h-4 w-4 shrink-0 text-[var(--ink-faint)] group-hover:text-[var(--crimson)]" />
            </button>
          ))}
        </div>
      </section>

      {/* Saved Cloud Lessons */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-6 shadow-sm">
        <h2 className="font-display text-base font-bold text-[var(--ink)]">
          {language === 'bn' ? 'তোমার সংরক্ষিত লেসন' : 'Your Saved Lessons'}
        </h2>
        {!user ? (
          <p className="mt-2 text-sm text-[var(--ink-faint)]">
            {language === 'bn'
              ? 'সাইন ইন করলে তোমার সব লেসন এখানে সংরক্ষিত থাকবে।'
              : 'Sign in above to save and access your study history from any device.'}
          </p>
        ) : loading ? (
          <p className="mt-3 text-sm text-[var(--ink-faint)]">
            {language === 'bn' ? 'লোড হচ্ছে...' : 'Loading saved lessons...'}
          </p>
        ) : savedLessons.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--ink-faint)]">
            {language === 'bn'
              ? 'এখনো কোনো লেসন সংরক্ষিত নেই। স্টুডিও থেকে যেকোনো প্রশ্ন তৈরি করলেই এখানে যুক্ত হবে।'
              : 'No saved lessons yet. Generate any topic from the Studio to see it here.'}
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {savedLessons.map((row) => (
              <div
                key={row.id}
                className="flex items-start justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subtle)] p-4 hover:border-[var(--border-strong)]"
              >
                <button
                  type="button"
                  onClick={() => onOpenTopic(row.title)}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate text-sm font-semibold text-[var(--ink)] hover:text-[var(--crimson)]">
                    {row.title}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-[var(--ink-faint)]">
                    {row.subjectTag} · {row.stepCount} {language === 'bn' ? 'ধাপ' : 'steps'}
                  </p>
                  {row.summary && (
                    <p className="mt-1.5 line-clamp-2 text-xs text-[var(--ink-muted)]">{row.summary}</p>
                  )}
                </button>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void toggleBookmark(row)}
                    className={`rounded-lg p-1.5 transition-colors ${
                      row.bookmarked
                        ? 'bg-[var(--caption-bg)] text-[var(--crimson)]'
                        : 'text-[var(--ink-faint)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                    }`}
                    aria-label="Toggle bookmark"
                  >
                    <Bookmark className="h-4 w-4" fill={row.bookmarked ? 'currentColor' : 'none'} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeLesson(row.id)}
                    className="rounded-lg p-1.5 text-[var(--ink-faint)] hover:bg-[var(--crimson-soft)] hover:text-[var(--crimson)]"
                    aria-label="Delete saved lesson"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
