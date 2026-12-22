import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Ban,
  BookMarked,
  CheckCircle2,
  Database,
  FileText,
  Lock,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  Volume2,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  INITIAL_ADMIN_EMAIL,
  OperationType,
} from '../lib/firebase';
import { useAuth } from '../contexts/AuthContext';

interface AdminUserRow {
  uid: string;
  displayName: string;
  email: string | null;
  role: 'student' | 'admin';
  status: 'active' | 'suspended';
  dailyLimit: number;
  dailyUsed: number;
  usageDate: string;
  totalLessons: number;
}

interface UsageLogRow {
  id: string;
  ownerId: string;
  action: string;
  topic: string;
  cacheHit: boolean;
  dayKey: string;
}

interface CatalogRow {
  id: string;
  title: string;
  subjectTag: string;
  language: 'bn' | 'en';
  summary: string;
  featured: boolean;
}

interface SavedLessonRow {
  id: string;
  ownerId: string;
  title: string;
  subjectTag: string;
  language: 'bn' | 'en';
  stepCount: number;
  summary: string;
}

interface SharedCacheRow {
  id: string;
  title: string;
  question: string;
  subjectTag: string;
  language: 'bn' | 'en';
}

interface AdminRow {
  uid: string;
  label: string;
}

interface AdminDashboardProps {
  language: 'bn' | 'en';
}

export function AdminDashboard({ language }: AdminDashboardProps) {
  const {
    user,
    isAdmin,
    signingIn,
    authError,
    settings,
    signInWithGoogle,
    logout,
    refreshProfile,
  } = useAuth();
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [logs, setLogs] = useState<UsageLogRow[]>([]);
  const [catalog, setCatalog] = useState<CatalogRow[]>([]);
  const [allSavedLessons, setAllSavedLessons] = useState<SavedLessonRow[]>([]);
  const [sharedCacheRows, setSharedCacheRows] = useState<SharedCacheRow[]>([]);
  const [adminRows, setAdminRows] = useState<AdminRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [limitEdits, setLimitEdits] = useState<Record<string, string>>({});
  const [studentQuery, setStudentQuery] = useState('');
  const [cacheQuery, setCacheQuery] = useState('');
  const [serverEngine, setServerEngine] = useState<{
    keyPoolSize: number;
    modelPool: string[];
    runtime?: string;
  }>({
    keyPoolSize: 0,
    modelPool: ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
  });

  // Global settings form
  const [defaultLimit, setDefaultLimit] = useState(String(settings.defaultDailyLimit));
  const [voiceMode, setVoiceMode] = useState<'hd' | 'standard' | 'disabled'>(settings.voiceMode);
  const [safeFilterEnabled, setSafeFilterEnabled] = useState(settings.safeFilterEnabled);
  const [announcementBn, setAnnouncementBn] = useState(settings.announcementBn);
  const [announcementEn, setAnnouncementEn] = useState(settings.announcementEn);
  const [maintenanceMode, setMaintenanceMode] = useState(settings.maintenanceMode);

  // Add catalog topic form
  const [catTitle, setCatTitle] = useState('');
  const [catSubject, setCatSubject] = useState('পদার্থবিজ্ঞান');
  const [catSummary, setCatSummary] = useState('');

  // Add co-admin form
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminLabel, setNewAdminLabel] = useState('');

  useEffect(() => {
    setDefaultLimit(String(settings.defaultDailyLimit));
    setVoiceMode(settings.voiceMode);
    setSafeFilterEnabled(settings.safeFilterEnabled);
    setAnnouncementBn(settings.announcementBn);
    setAnnouncementEn(settings.announcementEn);
    setMaintenanceMode(settings.maintenanceMode);
  }, [settings]);

  const loadAll = useCallback(async () => {
    if (!user || !isAdmin) return;
    setLoading(true);
    try {
      const [uSnap, lSnap, cSnap, sSnap, aSnap, scSnap, healthInfo] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(100))),
        getDocs(query(collection(db, 'usage_logs'), orderBy('createdAt', 'desc'), limit(100))).catch(
          () => getDocs(query(collection(db, 'usage_logs'), limit(100)))
        ),
        getDocs(query(collection(db, 'shared_catalog'), limit(40))),
        getDocs(query(collection(db, 'saved_lessons'), orderBy('updatedAt', 'desc'), limit(60))).catch(
          () => getDocs(query(collection(db, 'saved_lessons'), limit(60)))
        ),
        getDocs(query(collection(db, 'admins'), limit(25))).catch(() => null),
        getDocs(query(collection(db, 'shared_lessons'), orderBy('createdAt', 'desc'), limit(100))).catch(
          () => getDocs(query(collection(db, 'shared_lessons'), limit(100))).catch(() => null)
        ),
        fetch('/api/health')
          .then((r) => (r.ok ? (r.json() as Promise<{ keyPoolSize?: number; modelPool?: string[]; runtime?: string }>) : null))
          .catch(() => null),
      ]);
      if (healthInfo) {
        setServerEngine({
          keyPoolSize: Number(healthInfo.keyPoolSize || 0),
          modelPool: Array.isArray(healthInfo.modelPool) && healthInfo.modelPool.length > 0
            ? healthInfo.modelPool
            : ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
          runtime: healthInfo.runtime,
        });
      }

      const rawUsers = uSnap.docs.map((d) => ({ uid: d.id, data: d.data() }));
      const emailResults = await Promise.all(
        rawUsers.map(async (u) => {
          try {
            const pSnap = await getDoc(doc(db, 'users', u.uid, 'private', 'info'));
            return pSnap.exists() ? String(pSnap.data().email || '') : null;
          } catch {
            return null;
          }
        })
      );

      const mappedUsers: AdminUserRow[] = rawUsers.map(({ uid, data: x }, i) => ({
        uid,
        displayName: String(x.displayName || 'Student'),
        email: emailResults[i] || null,
        role: x.role === 'admin' ? 'admin' : 'student',
        status: x.status === 'suspended' ? 'suspended' : 'active',
        dailyLimit: Number(x.dailyLimit ?? 0),
        dailyUsed: Number(x.dailyUsed ?? 0),
        usageDate: String(x.usageDate || ''),
        totalLessons: Number(x.totalLessons ?? 0),
      }));
      setUsers(mappedUsers);
      const nextEdits: Record<string, string> = {};
      mappedUsers.forEach((u) => {
        nextEdits[u.uid] = String(u.dailyLimit);
      });
      setLimitEdits(nextEdits);

      setLogs(
        lSnap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            ownerId: String(x.ownerId || ''),
            action: String(x.action || ''),
            topic: String(x.topic || ''),
            cacheHit: Boolean(x.cacheHit),
            dayKey: String(x.dayKey || ''),
          };
        })
      );

      setCatalog(
        cSnap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            title: String(x.title || ''),
            subjectTag: String(x.subjectTag || ''),
            language: x.language === 'en' ? 'en' : 'bn',
            summary: String(x.summary || ''),
            featured: Boolean(x.featured),
          };
        })
      );

      setAllSavedLessons(
        sSnap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            ownerId: String(x.ownerId || ''),
            title: String(x.title || ''),
            subjectTag: String(x.subjectTag || 'General'),
            language: x.language === 'en' ? 'en' : 'bn',
            stepCount: Number(x.stepCount || 5),
            summary: String(x.summary || ''),
          };
        })
      );

      if (aSnap) {
        setAdminRows(
          aSnap.docs.map((d) => {
            const x = d.data();
            return {
              uid: d.id,
              label: String(x.label || 'Admin'),
            };
          })
        );
      }

      if (scSnap) {
        setSharedCacheRows(
          scSnap.docs.map((d) => {
            const x = d.data();
            return {
              id: d.id,
              title: String(x.title || ''),
              question: String(x.question || ''),
              subjectTag: String(x.subjectTag || 'General'),
              language: x.language === 'en' ? 'en' : 'bn',
            };
          })
        );
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'admin_console');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filteredUsers = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q)
    );
  }, [studentQuery, users]);

  const filteredCacheRows = useMemo(() => {
    const q = cacheQuery.trim().toLowerCase();
    if (!q) return sharedCacheRows;
    return sharedCacheRows.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.question.toLowerCase().includes(q) ||
        item.subjectTag.toLowerCase().includes(q)
    );
  }, [cacheQuery, sharedCacheRows]);

  if (!user) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-8 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--crimson-soft)] text-[var(--crimson)]">
          <ShieldCheck className="h-6 w-6" />
        </div>
        <h2 className="mt-4 font-display text-xl font-bold text-[var(--ink)]">
          {language === 'bn' ? 'Google দিয়ে সাইন ইন করুন' : 'Continue with Google'}
        </h2>
        <p className="mt-2 text-sm text-[var(--ink-muted)]">
          {language === 'bn'
            ? `সাধারণ সাইন ইন বাটন থেকে ${INITIAL_ADMIN_EMAIL} দিয়ে Google সাইন ইন করলেই অ্যাডমিন প্যানেল চালু হবে।`
            : `Sign in with Google using ${INITIAL_ADMIN_EMAIL} to unlock the RESTART AI Admin Panel automatically.`}
        </p>
        {authError && (
          <p className="mt-3 rounded-lg bg-[var(--crimson-soft)] px-3 py-2 text-xs font-medium text-[var(--crimson)]">
            {authError}
          </p>
        )}
        <button
          type="button"
          onClick={() => void signInWithGoogle()}
          disabled={signingIn}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[var(--ink)] px-5 py-2.5 text-sm font-semibold text-[var(--surface)] hover:opacity-90 disabled:opacity-60"
        >
          <LogIn className="h-4 w-4 text-[var(--crimson)]" />
          <span>{language === 'bn' ? 'Continue with Google' : 'Continue with Google'}</span>
        </button>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-8 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--surface-muted)] text-[var(--ink-muted)]">
          <Lock className="h-6 w-6" />
        </div>
        <h2 className="mt-4 font-display text-lg font-bold text-[var(--ink)]">
          {language === 'bn' ? 'অ্যাডমিন প্যানেল সংরক্ষিত' : 'Admin Access Restricted'}
        </h2>
        <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
          {language === 'bn'
            ? `আপনি বর্তমানে ${user.email || 'অন্য অ্যাকাউন্ট'} দিয়ে সাইন ইন আছেন। অ্যাডমিন প্যানেল পেতে ${INITIAL_ADMIN_EMAIL} দিয়ে Continue with Google করুন।`
            : `Signed in as ${user.email || 'student'}. Switch to ${INITIAL_ADMIN_EMAIL} via Google Sign-In to open the Admin Panel.`}
        </p>
        <button
          type="button"
          onClick={async () => {
            await logout();
            await signInWithGoogle();
          }}
          disabled={signingIn}
          className="mt-5 inline-flex items-center gap-2 rounded-lg border border-[var(--crimson-border)] bg-[var(--crimson-soft)] px-4 py-2 text-xs font-semibold text-[var(--crimson)] hover:opacity-90 disabled:opacity-60"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>{language === 'bn' ? 'অ্যাকাউন্ট পাল্টে Google সাইন ইন' : 'Switch Google Account'}</span>
        </button>
      </div>
    );
  }

  const showToast = (msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => setStatusMsg(null), 3500);
  };

  const updateStudentLimit = async (row: AdminUserRow) => {
    const rawVal = Number(limitEdits[row.uid] ?? 0);
    const parsed = Number.isFinite(rawVal) ? Math.max(0, Math.min(5000, Math.round(rawVal))) : 0;
    try {
      await updateDoc(doc(db, 'users', row.uid), {
        dailyLimit: parsed,
        updatedAt: serverTimestamp(),
      });
      setUsers((prev) => prev.map((u) => (u.uid === row.uid ? { ...u, dailyLimit: parsed } : u)));
      showToast(
        parsed === 0
          ? language === 'bn'
            ? `${row.displayName}-এর কোটা আনলিমিটেড করা হয়েছে।`
            : `Set ${row.displayName} to unlimited.`
          : language === 'bn'
            ? `${row.displayName}-এর দৈনিক লিমিট ${parsed} করা হয়েছে।`
            : `Updated ${row.displayName}'s daily limit to ${parsed}.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${row.uid}`);
    }
  };

  const resetStudentUsage = async (row: AdminUserRow) => {
    try {
      await updateDoc(doc(db, 'users', row.uid), {
        dailyUsed: 0,
        updatedAt: serverTimestamp(),
      });
      setUsers((prev) => prev.map((u) => (u.uid === row.uid ? { ...u, dailyUsed: 0 } : u)));
      showToast(
        language === 'bn'
          ? `${row.displayName}-এর আজকের ব্যবহার ০ করা হয়েছে।`
          : `Reset today's count for ${row.displayName}.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${row.uid}`);
    }
  };

  const toggleSuspend = async (row: AdminUserRow) => {
    const nextStatus = row.status === 'active' ? 'suspended' : 'active';
    try {
      await updateDoc(doc(db, 'users', row.uid), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      setUsers((prev) => prev.map((u) => (u.uid === row.uid ? { ...u, status: nextStatus } : u)));
      showToast(
        language === 'bn'
          ? `${row.displayName}-এর স্ট্যাটাস: ${nextStatus === 'active' ? 'সক্রিয়' : 'স্থগিত'}`
          : `Status changed to ${nextStatus}.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${row.uid}`);
    }
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawLimit = Number(defaultLimit || 0);
    const limitVal = Number.isFinite(rawLimit)
      ? Math.max(0, Math.min(5000, Math.round(rawLimit)))
      : 0;
    try {
      await setDoc(doc(db, 'platform_settings', 'global'), {
        defaultDailyLimit: limitVal,
        maintenanceMode,
        voiceMode,
        safeFilterEnabled,
        announcementBn: announcementBn.trim().slice(0, 240),
        announcementEn: announcementEn.trim().slice(0, 240),
        updatedBy: user.uid,
        updatedAt: serverTimestamp(),
      });
      await refreshProfile();
      showToast(
        language === 'bn'
          ? 'লাইভ ওয়েবসাইট সেটিংস Firebase-এ সংরক্ষিত ও কার্যকর হয়েছে!'
          : 'Live platform settings saved & applied!'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'platform_settings/global');
    }
  };

  const addCatalogItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = catTitle.trim();
    if (!title) return;
    const id = `cat-${Date.now()}`;
    try {
      await setDoc(doc(db, 'shared_catalog', id), {
        id,
        title: title.slice(0, 160),
        subjectTag: (catSubject.trim() || 'বিজ্ঞান').slice(0, 80),
        language,
        summary: (catSummary.trim() || 'Curated interactive classroom lesson').slice(0, 600),
        featured: true,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCatTitle('');
      setCatSummary('');
      await Promise.all([loadAll(), refreshProfile()]);
      showToast(
        language === 'bn'
          ? 'জনপ্রিয় বিষয় তালিকায় যুক্ত হয়েছে — সব শিক্ষার্থী এখনই দেখবে।'
          : 'Added to live featured catalog.'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `shared_catalog/${id}`);
    }
  };

  const toggleCatalogFeatured = async (row: CatalogRow) => {
    try {
      await updateDoc(doc(db, 'shared_catalog', row.id), {
        featured: !row.featured,
        updatedAt: serverTimestamp(),
      });
      setCatalog((prev) =>
        prev.map((c) => (c.id === row.id ? { ...c, featured: !row.featured } : c))
      );
      await refreshProfile();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `shared_catalog/${row.id}`);
    }
  };

  const removeCatalog = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'shared_catalog', id));
      setCatalog((prev) => prev.filter((c) => c.id !== id));
      await refreshProfile();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `shared_catalog/${id}`);
    }
  };

  const removeStudentSavedLesson = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'saved_lessons', id));
      setAllSavedLessons((prev) => prev.filter((item) => item.id !== id));
      showToast(language === 'bn' ? 'সংরক্ষিত লেসন মুছে ফেলা হয়েছে।' : 'Saved lesson deleted.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `saved_lessons/${id}`);
    }
  };

  const removeSharedCacheEntry = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'shared_lessons', id));
      setSharedCacheRows((prev) => prev.filter((item) => item.id !== id));
      showToast(language === 'bn' ? 'শেয়ার্ড ক্যাশ লেসন সরানো হয়েছে।' : 'Shared cache entry removed.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `shared_lessons/${id}`);
    }
  };

  const applyFreeLaunchPreset = () => {
    setDefaultLimit('8');
    setVoiceMode('standard');
    setSafeFilterEnabled(true);
    setMaintenanceMode(false);
    showToast(
      language === 'bn'
        ? '১০০+ স্টুডেন্ট ফ্রি প্রিসেট (৮টি নতুন AI/দিন + Fast MP3) বসানো হয়েছে — এবার "সেটিংস সেভ ও লাইভ করো" ক্লিক করুন!'
        : '100+ Student Free Preset applied (8 new AI/day + Fast MP3) — click Save & Apply Live!'
    );
  };

  const removeUsageLog = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'usage_logs', id));
      setLogs((prev) => prev.filter((l) => l.id !== id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `usage_logs/${id}`);
    }
  };

  const addCoAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const uid = newAdminUid.trim();
    if (!/^[a-zA-Z0-9_\-]{6,128}$/.test(uid)) {
      showToast(language === 'bn' ? 'সঠিক Firebase UID দিন।' : 'Enter a valid Firebase UID.');
      return;
    }
    try {
      await setDoc(doc(db, 'admins', uid), {
        uid,
        label: (newAdminLabel.trim() || 'Co-Admin').slice(0, 100),
        createdAt: serverTimestamp(),
      });
      setNewAdminUid('');
      setNewAdminLabel('');
      await loadAll();
      showToast(language === 'bn' ? 'নতুন অ্যাডমিন যুক্ত হয়েছে।' : 'Co-admin added.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `admins/${uid}`);
    }
  };

  const removeCoAdmin = async (uid: string) => {
    if (uid === user.uid) return;
    try {
      await deleteDoc(doc(db, 'admins', uid));
      setAdminRows((prev) => prev.filter((a) => a.uid !== uid));
      showToast(language === 'bn' ? 'অ্যাডমিন অ্যাক্সেস সরানো হয়েছে।' : 'Admin removed.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `admins/${uid}`);
    }
  };

  const cacheHits = logs.filter((l) => l.cacheHit).length;
  const liveAiCalls = logs.length - cacheHits;
  const cacheRate = logs.length > 0 ? Math.round((cacheHits / logs.length) * 100) : 0;
  const totalLessonsAllUsers = users.reduce((sum, u) => sum + u.totalLessons, 0);
  const todayUsedAllUsers = users.reduce((sum, u) => sum + u.dailyUsed, 0);
  const actionCounts = logs.reduce(
    (acc, l) => {
      if (l.action === 'live_sketch') acc.sketch += 1;
      else if (l.action === 'tutor_chat') acc.tutor += 1;
      else if (l.action === 'video_lesson') acc.video += 1;
      else if (l.action === 'tts_voice') acc.voice += 1;
      return acc;
    },
    { sketch: 0, tutor: 0, video: 0, voice: 0 }
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-6 shadow-sm">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[var(--crimson)]" />
            <h1 className="font-display text-xl font-bold text-[var(--ink)]">
              {language === 'bn' ? 'RESTART AI অ্যাডমিন কন্ট্রোল প্যানেল' : 'RESTART AI Admin Console'}
            </h1>
            <span className="rounded-md border border-[var(--crimson-border)] bg-[var(--crimson-soft)] px-2 py-0.5 font-mono text-[11px] font-bold text-[var(--crimson)]">
              {user.email || INITIAL_ADMIN_EMAIL}
            </span>
          </div>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            {language === 'bn'
              ? 'Firebase থেকে সম্পূর্ণ ওয়েবসাইট নিয়ন্ত্রণ — শিক্ষার্থী কোটা, ভয়েস মোড, জনপ্রিয় বিষয়, ঘোষণা ও মডারেশন।'
              : 'Live Firebase web control — quotas, voice mode, featured topics, announcements & moderation.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3.5 py-2 font-mono text-xs font-semibold text-[var(--ink)] hover:border-[var(--crimson-border)]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {language === 'bn' ? 'রিফ্রেশ' : 'REFRESH'}
        </button>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-[var(--sage)]/40 bg-[var(--sage-soft)] px-4 py-2.5 text-sm font-medium text-[var(--sage-badge-ink)]">
          {statusMsg}
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-5 shadow-sm">
          <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--ink-faint)]">
            <span>{language === 'bn' ? 'নিবন্ধিত শিক্ষার্থী' : 'STUDENTS'}</span>
            <Users className="h-4 w-4 text-[var(--crimson)]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[var(--ink)] tabular-nums">{users.length}</p>
        </div>
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-5 shadow-sm">
          <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--ink-faint)]">
            <span>{language === 'bn' ? 'সাম্প্রতিক প্রশ্ন' : 'RECENT LOGS'}</span>
            <Activity className="h-4 w-4 text-[var(--ink)]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[var(--ink)] tabular-nums">{logs.length}</p>
        </div>
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-5 shadow-sm">
          <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--ink-faint)]">
            <span>{language === 'bn' ? 'ক্যাশ সাশ্রয়' : 'CACHE RATE'}</span>
            <Database className="h-4 w-4 text-[var(--sage)]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[var(--sage)] tabular-nums">{cacheRate}%</p>
        </div>
        <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-5 shadow-sm">
          <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--ink-faint)]">
            <span>{language === 'bn' ? 'শেয়ার্ড ক্যাশ / সেভ' : 'SHARED CACHE / SAVED'}</span>
            <BookMarked className="h-4 w-4 text-[#B45309] dark:text-[#FBBF24]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[var(--ink)] tabular-nums">
            {sharedCacheRows.length} · {allSavedLessons.length}
          </p>
        </div>
      </div>

      {/* Full Website & AI Engine Overview */}
      <section className="grid grid-cols-1 gap-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-5 shadow-sm md:grid-cols-3">
        <div className="space-y-1.5">
          <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--ink-faint)]">
            {language === 'bn' ? 'সক্রিয় AI মডেল ও কী পুল' : 'ACTIVE AI MODELS & KEY POOL'}
          </p>
          <p className="text-sm font-semibold text-[var(--ink)]">
            {serverEngine.modelPool.join(' → ')}
          </p>
          <p className="font-mono text-xs text-[var(--ink-muted)]">
            {language === 'bn'
              ? `সার্ভার API পুল: ${serverEngine.keyPoolSize}টি কী · ভয়েস: ${voiceMode === 'hd' ? 'HD Gemini + MP3' : voiceMode === 'standard' ? 'Fast MP3' : 'বন্ধ'}`
              : `Server Key Pool: ${serverEngine.keyPoolSize} keys · Voice: ${voiceMode}`}
          </p>
        </div>
        <div className="space-y-1.5">
          <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--ink-faint)]">
            {language === 'bn' ? 'ওয়েব ব্যবহার ও ক্যাশ সাশ্রয়' : 'PLATFORM USAGE & CACHE SAVINGS'}
          </p>
          <p className="text-sm font-semibold text-[var(--ink)]">
            {language === 'bn'
              ? `মোট লেসন: ${totalLessonsAllUsers}টি · আজ: ${todayUsedAllUsers}টি`
              : `Total Lessons: ${totalLessonsAllUsers} · Today: ${todayUsedAllUsers}`}
          </p>
          <p className="font-mono text-xs text-[var(--ink-muted)]">
            {language === 'bn'
              ? `ক্যাশ থেকে (৳০): ${cacheHits} · নতুন AI কল: ${liveAiCalls}`
              : `Cache Hits (৳0): ${cacheHits} · Live AI Calls: ${liveAiCalls}`}
          </p>
        </div>
        <div className="space-y-1.5">
          <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--ink-faint)]">
            {language === 'bn' ? 'ফিচার অনুযায়ী ব্যবহার' : 'USAGE BY FEATURE'}
          </p>
          <p className="text-sm font-semibold text-[var(--ink)]">
            {language === 'bn'
              ? `২ডি বোর্ড: ${actionCounts.sketch} · টিউটর: ${actionCounts.tutor}`
              : `2D Board: ${actionCounts.sketch} · Tutor: ${actionCounts.tutor}`}
          </p>
          <p className="font-mono text-xs text-[var(--ink-muted)]">
            {language === 'bn'
              ? `৩ডি ভিডিও: ${actionCounts.video} · ভয়েস: ${actionCounts.voice} · ক্যাটালগ: ${catalog.length}`
              : `3D Video: ${actionCounts.video} · Voice: ${actionCounts.voice} · Catalog: ${catalog.length}`}
          </p>
        </div>
      </section>

      {/* Live Web Controls + Curated Catalog */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <form
          onSubmit={saveSettings}
          className="space-y-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-6 shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-[var(--ink)]">
              <Sparkles className="h-4 w-4 text-[var(--crimson)]" />
              {language === 'bn' ? 'লাইভ ওয়েবসাইট কন্ট্রোল (Firebase)' : 'Live Website Controls'}
            </h2>
            <span className="font-mono text-[11px] text-[var(--ink-faint)]">
              {maintenanceMode
                ? language === 'bn' ? 'মেইনটেন্যান্স চালু' : 'MAINTENANCE'
                : language === 'bn' ? 'লাইভ চালু' : 'LIVE'}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--sage)]/35 bg-[var(--sage-soft)] px-3.5 py-2.5 text-xs text-[var(--sage-badge-ink)]">
            <span className="font-medium">
              {language === 'bn'
                ? 'টাকা ছাড়া ১০০+ শিক্ষার্থীর জন্য সেরা সেটিংস:'
                : 'Best $0 settings for 100+ daily students:'}
            </span>
            <button
              type="button"
              onClick={applyFreeLaunchPreset}
              className="rounded-lg bg-[var(--ink)] px-3 py-1 font-semibold text-[var(--surface)] hover:opacity-90"
            >
              {language === 'bn'
                ? '১০০+ স্টুডেন্ট ফ্রি প্রিসেট (৮টি/দিন + Fast MP3)'
                : '100+ Free Preset (8/day + Fast MP3)'}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block font-mono text-[11px] font-bold uppercase tracking-wide text-[var(--ink-faint)]">
                {language === 'bn' ? 'দৈনিক লিমিট (০ = আনলিমিটেড)' : 'Daily Limit (0 = Unlimited)'}
              </label>
              <input
                type="number"
                min={0}
                max={5000}
                value={defaultLimit}
                onChange={(e) => setDefaultLimit(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--ink)] focus:border-[var(--crimson)] focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-mono text-[11px] font-bold uppercase tracking-wide text-[var(--ink-faint)]">
                <span className="inline-flex items-center gap-1">
                  <Volume2 className="h-3 w-3" />
                  {language === 'bn' ? 'শিক্ষকের ভয়েস মোড' : 'Teacher Voice Mode'}
                </span>
              </label>
              <select
                value={voiceMode}
                onChange={(e) => setVoiceMode(e.target.value as 'hd' | 'standard' | 'disabled')}
                className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--ink)] focus:border-[var(--crimson)] focus:outline-none"
              >
                <option value="hd">
                  {language === 'bn' ? 'HD Gemini + স্ট্যান্ডার্ড ভয়েস' : 'HD Gemini + Standard Voice'}
                </option>
                <option value="standard">
                  {language === 'bn' ? 'শুধু ফাস্ট MP3 ভয়েস (কোটা সাশ্রয়)' : 'Fast MP3 Only (Save Quota)'}
                </option>
                <option value="disabled">
                  {language === 'bn' ? 'ভয়েস বন্ধ রাখো' : 'Voice Disabled'}
                </option>
              </select>
            </div>
          </div>

          <div>
            <label className="block font-mono text-[11px] font-bold uppercase tracking-wide text-[var(--ink-faint)]">
              {language === 'bn' ? 'লাইভ ঘোষণা ব্যানার (বাংলা)' : 'Announcement Banner (BN)'}
            </label>
            <input
              type="text"
              maxLength={240}
              value={announcementBn}
              onChange={(e) => setAnnouncementBn(e.target.value)}
              placeholder="উদা: এসএসসি ও এইচএসসি স্পেশাল প্রস্তুতি শুরু হয়েছে!"
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--crimson)] focus:outline-none"
            />
          </div>
          <div>
            <label className="block font-mono text-[11px] font-bold uppercase tracking-wide text-[var(--ink-faint)]">
              {language === 'bn' ? 'লাইভ ঘোষণা ব্যানার (English)' : 'Announcement Banner (EN)'}
            </label>
            <input
              type="text"
              maxLength={240}
              value={announcementEn}
              onChange={(e) => setAnnouncementEn(e.target.value)}
              placeholder="Optional English banner across the site"
              className="mt-1 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--crimson)] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-5 pt-1">
            <label className="flex items-center gap-2 text-sm text-[var(--ink-muted)]">
              <input
                type="checkbox"
                checked={safeFilterEnabled}
                onChange={(e) => setSafeFilterEnabled(e.target.checked)}
                className="rounded border-[var(--border-strong)] accent-[var(--sage)]"
              />
              {language === 'bn' ? 'শিক্ষামূলক সেফ ফিল্টার চালু' : 'Educational Safe Filter'}
            </label>
            <label className="flex items-center gap-2 text-sm text-[var(--ink-muted)]">
              <input
                type="checkbox"
                checked={maintenanceMode}
                onChange={(e) => setMaintenanceMode(e.target.checked)}
                className="rounded border-[var(--border-strong)] accent-[var(--crimson)]"
              />
              {language === 'bn' ? 'মেইনটেন্যান্স মোড' : 'Maintenance Mode'}
            </label>
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-lg bg-[var(--ink)] px-4 py-2 text-sm font-semibold text-[var(--surface)] hover:opacity-90 transition-opacity"
          >
            <Save className="h-4 w-4 text-[var(--crimson)]" />
            {language === 'bn' ? 'সেটিংস সেভ ও লাইভ করো' : 'Save & Apply Live'}
          </button>
        </form>

        {/* Shared Catalog Manager */}
        <div className="space-y-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-6 shadow-sm">
          <div>
            <h2 className="font-display text-base font-bold text-[var(--ink)]">
              {language === 'bn' ? 'জনপ্রিয় ও শেয়ার্ড ক্যাটালগ ম্যানেজার' : 'Featured Live Topics Catalog'}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              {language === 'bn'
                ? 'এখানে ফিচার্ড করা বিষয়গুলো সবার জনপ্রিয় তালিকায় সরাসরি দেখা যাবে।'
                : 'Featured items appear directly in Popular topics and Student Dashboard.'}
            </p>
          </div>
          <form onSubmit={addCatalogItem} className="space-y-2.5">
            <input
              type="text"
              required
              maxLength={160}
              value={catTitle}
              onChange={(e) => setCatTitle(e.target.value)}
              placeholder={language === 'bn' ? 'নতুন জনপ্রিয় প্রশ্ন বা টপিক...' : 'Featured topic or question...'}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--crimson)] focus:outline-none"
            />
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={80}
                value={catSubject}
                onChange={(e) => setCatSubject(e.target.value)}
                placeholder={language === 'bn' ? 'বিষয়' : 'Subject'}
                className="flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--crimson)] focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg bg-[var(--crimson)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--crimson-hover)] transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                {language === 'bn' ? 'যোগ করুন' : 'Add'}
              </button>
            </div>
            <input
              type="text"
              maxLength={600}
              value={catSummary}
              onChange={(e) => setCatSummary(e.target.value)}
              placeholder={language === 'bn' ? 'সংক্ষিপ্ত বিবরণ (ঐচ্ছিক)' : 'Short summary (optional)'}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--crimson)] focus:outline-none"
            />
          </form>
          <div className="max-h-52 space-y-2 overflow-y-auto pt-1">
            {catalog.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-3 py-2 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-[var(--ink)]">{c.title}</p>
                  <p className="font-mono text-[11px] text-[var(--ink-faint)]">
                    {c.subjectTag} · {c.language.toUpperCase()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void toggleCatalogFeatured(c)}
                  className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
                    c.featured
                      ? 'bg-[var(--sage-soft)] text-[var(--sage-badge-ink)]'
                      : 'bg-[var(--surface-muted)] text-[var(--ink-faint)]'
                  }`}
                >
                  {c.featured ? 'FEATURED' : 'HIDDEN'}
                </button>
                <button
                  type="button"
                  onClick={() => void removeCatalog(c.id)}
                  className="rounded p-1 text-[var(--ink-faint)] hover:bg-[var(--crimson-soft)] hover:text-[var(--crimson)]"
                  aria-label="Remove catalog item"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            {catalog.length === 0 && (
              <p className="text-xs text-[var(--ink-faint)]">
                {language === 'bn' ? 'এখনো কোনো ক্যাটালগ টপিক যোগ করা হয়নি।' : 'No custom catalog topics yet.'}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Students Table */}
      <section className="overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-6 py-4">
          <h2 className="font-display text-base font-bold text-[var(--ink)]">
            {language === 'bn' ? 'শিক্ষার্থী ও দৈনিক কোটা কন্ট্রোল' : 'Students & Quota Controls'}
          </h2>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-faint)]" />
            <input
              type="text"
              value={studentQuery}
              onChange={(e) => setStudentQuery(e.target.value)}
              placeholder={language === 'bn' ? 'নাম বা ইমেইল খুঁজুন...' : 'Search name or email...'}
              className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] py-1.5 pr-3 pl-8 text-xs text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--crimson)] focus:outline-none"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[var(--surface-muted)] font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--ink-faint)]">
              <tr>
                <th className="px-5 py-3">{language === 'bn' ? 'শিক্ষার্থী ও Gmail' : 'Student & Email'}</th>
                <th className="px-5 py-3">{language === 'bn' ? 'স্ট্যাটাস' : 'Status'}</th>
                <th className="px-5 py-3">{language === 'bn' ? 'আজ ব্যবহৃত' : 'Used Today'}</th>
                <th className="px-5 py-3">{language === 'bn' ? 'দৈনিক লিমিট (০ = আনলিমিটেড)' : 'Daily Limit (0 = Unlim)'}</th>
                <th className="px-5 py-3 text-right">{language === 'bn' ? 'অ্যাকশন' : 'Actions'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {filteredUsers.map((row) => (
                <tr key={row.uid} className="hover:bg-[var(--surface-subtle)]">
                  <td className="px-5 py-3">
                    <p className="font-semibold text-[var(--ink)]">
                      {row.displayName}{' '}
                      {row.role === 'admin' && (
                        <span className="ml-1 rounded bg-[var(--crimson-soft)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--crimson)]">
                          ADMIN
                        </span>
                      )}
                    </p>
                    <p className="font-mono text-[11px] text-[var(--ink-muted)]">
                      {row.email || `${row.uid.slice(0, 14)}…`}
                    </p>
                  </td>
                  <td className="px-5 py-3">
                    <span
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[11px] font-bold uppercase ${
                        row.status === 'active'
                          ? 'bg-[var(--sage-soft)] text-[var(--sage-badge-ink)]'
                          : 'bg-[var(--crimson-soft)] text-[var(--crimson)]'
                      }`}
                    >
                      {row.status === 'active' ? <CheckCircle2 className="h-3 w-3" /> : <Ban className="h-3 w-3" />}
                      {row.status}
                    </span>
                  </td>
                  <td className="px-5 py-3 font-mono text-xs text-[var(--ink-muted)] tabular-nums">
                    {row.dailyUsed} / {row.dailyLimit === 0 ? '∞' : row.dailyLimit}
                    <span className="block text-[10px] text-[var(--ink-faint)]">
                      {language === 'bn' ? `মোট: ${row.totalLessons}` : `Total: ${row.totalLessons}`}
                    </span>
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        max={5000}
                        value={limitEdits[row.uid] ?? String(row.dailyLimit)}
                        onChange={(e) => setLimitEdits((p) => ({ ...p, [row.uid]: e.target.value }))}
                        className="w-20 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-2 py-1 font-mono text-xs text-[var(--ink)] focus:border-[var(--crimson)] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void updateStudentLimit(row)}
                        className="rounded-lg bg-[var(--ink)] px-2.5 py-1 text-xs font-semibold text-[var(--surface)] hover:opacity-90"
                      >
                        {language === 'bn' ? 'সেভ' : 'Save'}
                      </button>
                    </div>
                  </td>
                  <td className="px-5 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void resetStudentUsage(row)}
                        title={language === 'bn' ? 'আজকের ব্যবহার ০ করো' : 'Reset daily usage'}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] px-2 py-1 text-xs font-semibold text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>{language === 'bn' ? 'রিসেট' : 'Reset'}</span>
                      </button>
                      {row.uid !== user.uid && (
                        <button
                          type="button"
                          onClick={() => void toggleSuspend(row)}
                          className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                            row.status === 'active'
                              ? 'border-[var(--crimson-border)] text-[var(--crimson)] hover:bg-[var(--crimson-soft)]'
                              : 'border-[var(--sage)]/40 text-[var(--sage)] hover:bg-[var(--sage-soft)]'
                          }`}
                        >
                          {row.status === 'active'
                            ? language === 'bn' ? 'স্থগিত' : 'Suspend'
                            : language === 'bn' ? 'সক্রিয়' : 'Activate'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {filteredUsers.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-6 text-center text-xs text-[var(--ink-faint)]">
                    {language === 'bn' ? 'কোনো শিক্ষার্থী পাওয়া যায়নি।' : 'No matching students.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Saved Lessons Moderation + Admin Team */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-6 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-[var(--ink)]">
              <FileText className="h-4 w-4 text-[var(--crimson)]" />
              {language === 'bn' ? 'সেভ করা লেসন মডারেশন (Delete)' : 'Saved Lessons Moderation'}
            </h2>
            <span className="font-mono text-xs text-[var(--ink-faint)]">{allSavedLessons.length}</span>
          </div>
          <div className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-0.5">
            {allSavedLessons.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-[var(--ink)]">{item.title}</p>
                  <p className="truncate font-mono text-[11px] text-[var(--ink-faint)]">
                    {item.subjectTag} · {item.stepCount} steps · uid:{item.ownerId.slice(0, 8)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void removeStudentSavedLesson(item.id)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--crimson-border)] bg-[var(--crimson-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--crimson)] hover:opacity-90"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{language === 'bn' ? 'মুছুন' : 'Delete'}</span>
                </button>
              </div>
            ))}
            {allSavedLessons.length === 0 && (
              <p className="py-4 text-xs text-[var(--ink-faint)]">
                {language === 'bn' ? 'ক্লাউডে কোনো সেভ করা লেসন নেই।' : 'No cloud saved lessons yet.'}
              </p>
            )}
          </div>
        </section>

        <section className="space-y-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-6 shadow-sm">
          <div>
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-[var(--ink)]">
              <UserPlus className="h-4 w-4 text-[var(--sage)]" />
              {language === 'bn' ? 'অ্যাডমিন টিম ও অ্যাক্সেস' : 'Admin Team Access'}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              {language === 'bn'
                ? `প্রধান অ্যাডমিন: ${INITIAL_ADMIN_EMAIL}। চাইলে অন্য শিক্ষকের UID দিয়ে সহ-অ্যাডমিন যোগ করতে পারেন।`
                : `Primary admin: ${INITIAL_ADMIN_EMAIL}. Add trusted co-admin UIDs below.`}
            </p>
          </div>
          <form onSubmit={addCoAdmin} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newAdminUid}
              onChange={(e) => setNewAdminUid(e.target.value)}
              placeholder="Firebase UID"
              className="min-w-[140px] flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-2 font-mono text-xs text-[var(--ink)] focus:border-[var(--crimson)] focus:outline-none"
            />
            <input
              type="text"
              value={newAdminLabel}
              onChange={(e) => setNewAdminLabel(e.target.value)}
              placeholder={language === 'bn' ? 'নাম / পদবি' : 'Label'}
              className="w-32 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--ink)] focus:border-[var(--crimson)] focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg bg-[var(--ink)] px-3 py-2 text-xs font-semibold text-[var(--surface)] hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              {language === 'bn' ? 'যুক্ত' : 'Grant'}
            </button>
          </form>
          <div className="max-h-40 space-y-2 overflow-y-auto">
            {adminRows.map((a) => (
              <div
                key={a.uid}
                className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-[var(--ink)]">{a.label}</p>
                  <p className="truncate font-mono text-[10.5px] text-[var(--ink-faint)]">{a.uid}</p>
                </div>
                {a.uid === user.uid ? (
                  <span className="rounded bg-[var(--sage-soft)] px-2 py-0.5 font-mono text-[10px] font-bold text-[var(--sage-badge-ink)]">
                    YOU
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void removeCoAdmin(a.uid)}
                    className="rounded p-1 text-[var(--ink-faint)] hover:bg-[var(--crimson-soft)] hover:text-[var(--crimson)]"
                    aria-label="Revoke admin"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Global Shared Cache Library (0 API cost) */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-[var(--ink)]">
              <Database className="h-4 w-4 text-[var(--sage)]" />
              {language === 'bn'
                ? 'শেয়ার্ড ক্যাশ লাইব্রেরি (সবার জন্য ০ API খরচ)'
                : 'Shared Curriculum Cache (0 API Cost)'}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              {language === 'bn'
                ? 'একজন শিক্ষার্থী কোনো প্রশ্ন করলে তা এখানে সংরক্ষিত থাকে — পরের যেকোনো শিক্ষার্থী একই বা কাছাকাছি প্রশ্ন করলে বিনামূল্যে ক্যাশ থেকে পায়।'
                : 'Lessons generated once are shared across all students with zero Gemini API calls.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-52">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-faint)]" />
              <input
                type="text"
                value={cacheQuery}
                onChange={(e) => setCacheQuery(e.target.value)}
                placeholder={language === 'bn' ? 'ক্যাশ প্রশ্ন খুঁজুন...' : 'Search cached topics...'}
                className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] py-1.5 pr-3 pl-8 text-xs text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:border-[var(--crimson)] focus:outline-none"
              />
            </div>
            <span className="rounded-md bg-[var(--sage-soft)] px-2.5 py-1 font-mono text-xs font-bold text-[var(--sage-badge-ink)]">
              {sharedCacheRows.length} {language === 'bn' ? 'টি ক্যাশড' : 'CACHED'}
            </span>
          </div>
        </div>
        <div className="mt-3 grid max-h-64 grid-cols-1 gap-2 overflow-y-auto md:grid-cols-2">
          {filteredCacheRows.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-sm"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-[var(--ink)]">{item.title || item.question}</p>
                <p className="truncate font-mono text-[11px] text-[var(--ink-faint)]">
                  {item.subjectTag} · {item.language.toUpperCase()} · {item.question}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void removeSharedCacheEntry(item.id)}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--crimson-border)] bg-[var(--crimson-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--crimson)] hover:opacity-90"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{language === 'bn' ? 'মুছুন' : 'Delete'}</span>
              </button>
            </div>
          ))}
          {filteredCacheRows.length === 0 && (
            <p className="py-3 text-xs text-[var(--ink-faint)]">
              {language === 'bn'
                ? 'এই নামে কোনো ক্যাশড লেসন পাওয়া যায়নি বা এখনো নতুন প্রশ্ন তৈরি হয়নি।'
                : 'No matching cached lessons yet.'}
            </p>
          )}
        </div>
      </section>

      {/* Audit Logs */}
      <section className="overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] shadow-sm">
        <div className="border-b border-[var(--border-hairline)] bg-[var(--surface-subtle)] px-6 py-4">
          <h2 className="font-display text-base font-bold text-[var(--ink)]">
            {language === 'bn' ? 'সাম্প্রতিক ব্যবহারের অডিট লগ' : 'Recent Usage Audit Logs'}
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--surface-muted)] font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-faint)]">
              <tr>
                <th className="px-5 py-2.5">{language === 'bn' ? 'বিষয় / প্রশ্ন' : 'Topic'}</th>
                <th className="px-5 py-2.5">{language === 'bn' ? 'অ্যাকশন' : 'Action'}</th>
                <th className="px-5 py-2.5">{language === 'bn' ? 'ক্যাশ' : 'Cache'}</th>
                <th className="px-5 py-2.5">{language === 'bn' ? 'তারিখ' : 'Date'}</th>
                <th className="px-5 py-2.5 text-right">{language === 'bn' ? 'মুছুন' : 'Del'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {logs.slice(0, 25).map((l) => (
                <tr key={l.id}>
                  <td className="max-w-[280px] truncate px-5 py-2.5 font-medium text-[var(--ink)]">{l.topic}</td>
                  <td className="px-5 py-2.5 font-mono text-[var(--ink-muted)]">{l.action}</td>
                  <td className="px-5 py-2.5">
                    <span
                      className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
                        l.cacheHit
                          ? 'bg-[var(--sage-soft)] text-[var(--sage-badge-ink)]'
                          : 'bg-[var(--crimson-soft)] text-[var(--crimson)]'
                      }`}
                    >
                      {l.cacheHit ? 'HIT' : 'LIVE'}
                    </span>
                  </td>
                  <td className="px-5 py-2.5 font-mono text-[var(--ink-faint)]">{l.dayKey}</td>
                  <td className="px-5 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => void removeUsageLog(l.id)}
                      className="rounded p-1 text-[var(--ink-faint)] hover:bg-[var(--crimson-soft)] hover:text-[var(--crimson)]"
                      aria-label="Delete log"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
