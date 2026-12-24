import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronRight,
  Database,
  FileText,
  Gauge,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings,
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
import { APP_BUILD_DATE, APP_VERSION } from '../config/appVersion';
import { AdminTelemetryDeck, type ServerHealthPayload } from './AdminTelemetryDeck';
import { BrandLogo } from './BrandLogo';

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

type AdminSectionTab = 'overview' | 'controls' | 'students' | 'cache' | 'logs';
type UserStatusFilter = 'all' | 'active' | 'suspended';
type LogCacheFilter = 'all' | 'cache' | 'live';

interface AdminDashboardProps {
  language?: 'bn' | 'en';
}

const SECTION_META: Record<AdminSectionTab, { label: string; subtitle: string }> = {
  overview: {
    label: 'Overview & Telemetry',
    subtitle: 'Live model routing, token throughput, cache savings, and latency diagnostics',
  },
  controls: {
    label: 'Controls & Catalog',
    subtitle: 'Platform-wide configuration, voice engine mode, live banners, and featured topics',
  },
  students: {
    label: 'Students & Team',
    subtitle: 'Manage student accounts, daily generation quotas, suspensions, and co-admin access',
  },
  cache: {
    label: 'Shared Cache',
    subtitle: 'Zero-cost curriculum lessons indexed across all students to save Gemini API quota',
  },
  logs: {
    label: 'Audit & Moderation',
    subtitle: 'Inspect usage audit logs and moderate cloud-saved lessons',
  },
};

const PANEL_CARD =
  'rounded-2xl border border-white/[0.08] bg-[#0E1729] shadow-[inset_0_1px_0_rgba(255,255,255,0.045)]';

export function AdminDashboard(_props: AdminDashboardProps) {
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
  const [statusMsg, setStatusMsg] = useState<{ text: string; tone: 'ok' | 'warn' } | null>(null);
  const [limitEdits, setLimitEdits] = useState<Record<string, string>>({});
  const [studentQuery, setStudentQuery] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<UserStatusFilter>('all');
  const [cacheQuery, setCacheQuery] = useState('');
  const [logQuery, setLogQuery] = useState('');
  const [logCacheFilter, setLogCacheFilter] = useState<LogCacheFilter>('all');
  const [activeSection, setActiveSection] = useState<AdminSectionTab>('overview');
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [probeLatencyMs, setProbeLatencyMs] = useState<number | null>(null);
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
  );
  const [serverEngine, setServerEngine] = useState<ServerHealthPayload>({
    keyPoolSize: 0,
    envKeyNames: [],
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
  const [catSubject, setCatSubject] = useState('Physics');
  const [catLang, setCatLang] = useState<'bn' | 'en'>('bn');
  const [catSummary, setCatSummary] = useState('');

  // Add co-admin form
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminLabel, setNewAdminLabel] = useState('');

  useEffect(() => {
    const id = window.setInterval(() => {
      setClockText(
        new Date().toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        })
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setDefaultLimit(String(settings.defaultDailyLimit));
    setVoiceMode(settings.voiceMode);
    setSafeFilterEnabled(settings.safeFilterEnabled);
    setAnnouncementBn(settings.announcementBn);
    setAnnouncementEn(settings.announcementEn);
    setMaintenanceMode(settings.maintenanceMode);
  }, [settings]);

  const probeHealthOnly = useCallback(async () => {
    const t0 = performance.now();
    try {
      const r = await fetch('/api/health', { cache: 'no-store' });
      const rtt = Math.max(1, Math.round(performance.now() - t0));
      setProbeLatencyMs(rtt);
      if (r.ok) {
        const healthInfo = (await r.json()) as ServerHealthPayload;
        setServerEngine({
          ok: healthInfo.ok,
          hasApiKey: healthInfo.hasApiKey,
          keyPoolSize: Number(healthInfo.keyPoolSize || 0),
          envKeyNames: Array.isArray(healthInfo.envKeyNames) ? healthInfo.envKeyNames : [],
          modelPool:
            Array.isArray(healthInfo.modelPool) && healthInfo.modelPool.length > 0
              ? healthInfo.modelPool
              : ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
          runtime: healthInfo.runtime,
          telemetry: healthInfo.telemetry,
        });
      }
    } catch {
      // Ignore transient network hiccup during poll
    }
  }, []);

  const loadAll = useCallback(async () => {
    if (!user || !isAdmin) return;
    setLoading(true);
    try {
      const probeStart = performance.now();
      const healthPromise = fetch('/api/health', { cache: 'no-store' })
        .then(async (r) => {
          const rtt = Math.max(1, Math.round(performance.now() - probeStart));
          setProbeLatencyMs(rtt);
          return r.ok ? ((await r.json()) as ServerHealthPayload) : null;
        })
        .catch(() => null);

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
        healthPromise,
      ]);

      if (healthInfo) {
        setServerEngine({
          ok: healthInfo.ok,
          hasApiKey: healthInfo.hasApiKey,
          keyPoolSize: Number(healthInfo.keyPoolSize || 0),
          envKeyNames: Array.isArray(healthInfo.envKeyNames) ? healthInfo.envKeyNames : [],
          modelPool:
            Array.isArray(healthInfo.modelPool) && healthInfo.modelPool.length > 0
              ? healthInfo.modelPool
              : ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
          runtime: healthInfo.runtime,
          telemetry: healthInfo.telemetry,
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

  useEffect(() => {
    if (!autoRefresh || !user || !isAdmin) return;
    const id = window.setInterval(() => {
      void probeHealthOnly();
    }, 15000);
    return () => window.clearInterval(id);
  }, [autoRefresh, isAdmin, probeHealthOnly, user]);

  const filteredUsers = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (userStatusFilter !== 'all' && u.status !== userStatusFilter) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q)
      );
    });
  }, [studentQuery, userStatusFilter, users]);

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

  const filteredLogs = useMemo(() => {
    const q = logQuery.trim().toLowerCase();
    return logs.filter((l) => {
      if (logCacheFilter === 'cache' && !l.cacheHit) return false;
      if (logCacheFilter === 'live' && l.cacheHit) return false;
      if (!q) return true;
      return (
        l.topic.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.dayKey.toLowerCase().includes(q)
      );
    });
  }, [logCacheFilter, logQuery, logs]);

  if (!user) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-white/[0.08] bg-[#0B1322] p-8 text-center text-[#F1F5F9] shadow-[0_24px_80px_-24px_rgba(0,0,0,0.8)]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-sky-400/30 bg-gradient-to-br from-blue-600/25 to-emerald-500/20 text-sky-300">
          <ShieldCheck className="h-6 w-6" />
        </div>
        <h2 className="mt-4 font-display text-xl font-bold tracking-tight text-[#F1F5F9]">
          RESTART AI Operations Console
        </h2>
        <p className="mt-2 text-sm text-[#94A3B8]">
          Sign in with Google using <span className="font-mono text-[#F1F5F9]">{INITIAL_ADMIN_EMAIL}</span> to access live model telemetry, quota controls, and platform administration.
        </p>
        {authError && (
          <p className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300">
            {authError}
          </p>
        )}
        <button
          type="button"
          onClick={() => void signInWithGoogle()}
          disabled={signingIn}
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-blue-600 to-teal-500 px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-blue-600/25 transition-all hover:from-blue-500 hover:to-teal-400 disabled:opacity-60"
        >
          <LogIn className="h-4 w-4" />
          <span>Continue with Google</span>
        </button>
        <p className="mt-5 font-mono text-[11px] text-[#64748B]">{APP_VERSION}</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-white/[0.08] bg-[#0B1322] p-8 text-center text-[#F1F5F9] shadow-[0_24px_80px_-24px_rgba(0,0,0,0.8)]">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-amber-500/25 bg-amber-500/10 text-amber-400">
          <Lock className="h-6 w-6" />
        </div>
        <h2 className="mt-4 font-display text-lg font-bold tracking-tight text-[#F1F5F9]">
          Administrator Access Required
        </h2>
        <p className="mt-2 text-sm text-[#94A3B8]">
          You are signed in as <span className="font-mono text-[#F1F5F9]">{user.email || 'student account'}</span>. Switch to <span className="font-mono text-[#F1F5F9]">{INITIAL_ADMIN_EMAIL}</span> to open the Operations Console.
        </p>
        <button
          type="button"
          onClick={async () => {
            await logout();
            await signInWithGoogle();
          }}
          disabled={signingIn}
          className="mt-5 inline-flex items-center gap-2 rounded-lg border border-white/[0.14] bg-white/[0.06] px-4 py-2 text-xs font-semibold text-[#F1F5F9] transition-colors hover:bg-white/[0.1] disabled:opacity-60"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Switch Google Account</span>
        </button>
      </div>
    );
  }

  const showToast = (text: string, tone: 'ok' | 'warn' = 'ok') => {
    setStatusMsg({ text, tone });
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
          ? `Set ${row.displayName}'s daily quota to Unlimited.`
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
      showToast(`Reset today's usage counter for ${row.displayName}.`);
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
        `${row.displayName} is now ${nextStatus}.`,
        nextStatus === 'suspended' ? 'warn' : 'ok'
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
      showToast('Platform settings saved and applied live across the site.');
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
        subjectTag: (catSubject.trim() || 'Science').slice(0, 80),
        language: catLang,
        summary: (catSummary.trim() || 'Curated interactive classroom lesson').slice(0, 600),
        featured: true,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCatTitle('');
      setCatSummary('');
      await Promise.all([loadAll(), refreshProfile()]);
      showToast('Added topic to live featured catalog.');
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
      showToast('Removed topic from catalog.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `shared_catalog/${id}`);
    }
  };

  const removeStudentSavedLesson = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'saved_lessons', id));
      setAllSavedLessons((prev) => prev.filter((item) => item.id !== id));
      showToast('Deleted cloud-saved lesson.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `saved_lessons/${id}`);
    }
  };

  const removeSharedCacheEntry = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'shared_lessons', id));
      setSharedCacheRows((prev) => prev.filter((item) => item.id !== id));
      showToast('Removed entry from shared cache.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `shared_lessons/${id}`);
    }
  };

  const applyFreeLaunchPreset = () => {
    setDefaultLimit('5');
    setVoiceMode('standard');
    setSafeFilterEnabled(true);
    setMaintenanceMode(false);
    showToast(
      'Recommended Preset staged (5 AI/day + Fast MP3 · 1 guest max) — click Save & Apply Live to publish.'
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
      showToast('Enter a valid Firebase UID (6–128 alphanumeric characters).', 'warn');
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
      showToast('Granted co-admin access.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `admins/${uid}`);
    }
  };

  const removeCoAdmin = async (uid: string) => {
    if (uid === user.uid) return;
    try {
      await deleteDoc(doc(db, 'admins', uid));
      setAdminRows((prev) => prev.filter((a) => a.uid !== uid));
      showToast('Revoked co-admin access.', 'warn');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `admins/${uid}`);
    }
  };

  const totalLessonsAllUsers = users.reduce((sum, u) => sum + u.totalLessons, 0);
  const todayUsedAllUsers = users.reduce((sum, u) => sum + u.dailyUsed, 0);
  const activeUsersCount = users.filter((u) => u.status === 'active').length;
  const suspendedCount = users.length - activeUsersCount;
  const keyPoolSize = serverEngine.keyPoolSize;
  const systemNominal = keyPoolSize > 0 && !maintenanceMode;
  const currentMeta = SECTION_META[activeSection];

  const navItems: Array<{
    id: AdminSectionTab;
    label: string;
    icon: typeof Gauge;
    count?: number;
  }> = [
    { id: 'overview', label: 'Overview & Telemetry', icon: Gauge },
    { id: 'controls', label: 'Controls & Catalog', icon: Settings, count: catalog.length },
    { id: 'students', label: 'Students & Team', icon: Users, count: users.length },
    { id: 'cache', label: 'Shared Cache', icon: Database, count: sharedCacheRows.length },
    { id: 'logs', label: 'Audit & Moderation', icon: Activity, count: logs.length },
  ];

  return (
    <div className="overflow-hidden rounded-[20px] border border-white/[0.09] bg-[#070D19] text-[#F1F5F9] shadow-[0_28px_90px_-30px_rgba(0,0,0,0.85)]">
      <div className="grid grid-cols-1 lg:grid-cols-[248px_minmax(0,1fr)]">
        {/* Left Obsidian Operations Sidebar */}
        <aside className="flex flex-col justify-between border-b border-white/[0.07] bg-[#0B1322] p-4 lg:border-r lg:border-b-0">
          <div>
            {/* Brand Header */}
            <div className="px-1.5 pb-5">
              <BrandLogo size="sm" forceDark />
              <p className="mt-1.5 pl-[42px] font-mono text-[9.5px] font-semibold uppercase tracking-[0.18em] text-[#64748B]">
                Operations Console
              </p>
            </div>

            {/* Navigation */}
            <nav
              className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-1"
              aria-label="Admin sections"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveSection(item.id)}
                    className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium transition-all ${
                      active
                        ? 'border border-sky-400/25 bg-gradient-to-r from-blue-600/20 to-teal-500/10 text-[#F1F5F9] shadow-[inset_0_1px_0_rgba(56,189,248,0.12)]'
                        : 'border border-transparent text-[#94A3B8] hover:bg-white/[0.04] hover:text-[#F1F5F9]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active ? 'text-sky-400' : 'text-[#64748B]'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {typeof item.count === 'number' && (
                      <span
                        className={`shrink-0 font-mono text-[11px] tabular-nums ${
                          active ? 'text-[#F1F5F9]' : 'text-[#64748B]'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Sidebar System Summary & Build Version */}
          <div className="mt-6 hidden space-y-3 border-t border-white/[0.07] pt-4 lg:block">
            <div className="rounded-xl border border-white/[0.06] bg-[#070D19] p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#64748B]">Key Pool</span>
                <span
                  className={`font-mono font-semibold ${
                    keyPoolSize > 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {keyPoolSize > 0 ? `${keyPoolSize} Mounted` : 'Offline'}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-[#64748B]">Voice Mode</span>
                <span className="font-mono text-[11px] uppercase text-[#E2E8F0]">{voiceMode}</span>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-[#64748B]">Today Used</span>
                <span className="font-mono font-semibold text-amber-300 tabular-nums">
                  {todayUsedAllUsers}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 px-1 font-mono text-[11px] text-[#64748B]">
              <span className="font-semibold text-[#CBD5E1]">{APP_VERSION}</span>
              <span>{APP_BUILD_DATE}</span>
            </div>

            <div className="border-t border-white/[0.06] px-1 pt-3">
              <p className="truncate text-xs font-semibold text-[#F1F5F9]">
                {user.displayName || 'Administrator'}
              </p>
              <p className="truncate font-mono text-[10.5px] text-[#64748B]">
                {user.email || INITIAL_ADMIN_EMAIL}
              </p>
            </div>
          </div>
        </aside>

        {/* Main Workspace Viewport */}
        <div className="flex min-w-0 flex-col bg-[#070D19]">
          {/* Top Breadcrumb Bar */}
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-[#0B1322]/85 px-5 py-4 backdrop-blur-sm">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                <span className="font-medium">Admin</span>
                <ChevronRight className="h-3.5 w-3.5 text-[#475569]" />
                <span className="font-display text-sm font-bold text-[#F1F5F9]">
                  {currentMeta.label}
                </span>
                <span className="text-[#475569]" aria-hidden="true">
                  ·
                </span>
                <span className="font-mono text-[11px] font-medium text-[#94A3B8]">
                  {APP_VERSION}
                </span>
                <span className="text-[#475569]" aria-hidden="true">
                  ·
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                    systemNominal ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {systemNominal ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5" />
                  )}
                  {keyPoolSize === 0
                    ? 'Keys Missing'
                    : maintenanceMode
                      ? 'Maintenance'
                      : 'Nominal'}
                </span>
              </div>
              <p className="mt-1 truncate text-xs text-[#94A3B8]">{currentMeta.subtitle}</p>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <span className="hidden font-mono text-xs text-[#64748B] tabular-nums sm:inline">
                {clockText}
              </span>
              <button
                type="button"
                onClick={() => setAutoRefresh((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  autoRefresh
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                    : 'border-white/[0.1] bg-white/[0.03] text-[#CBD5E1] hover:border-white/[0.2] hover:bg-white/[0.06]'
                }`}
              >
                <Radio className="h-3.5 w-3.5" />
                <span>{autoRefresh ? 'Live 15s' : 'Manual'}</span>
              </button>
              <button
                type="button"
                onClick={() => void loadAll()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-teal-500 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 whitespace-nowrap transition-all hover:from-blue-500 hover:to-teal-400 disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh &amp; Probe</span>
              </button>
            </div>
          </header>

          {/* Main Content Area */}
          <main className="flex-1 space-y-5 p-4 sm:p-5">
            {statusMsg && (
              <div
                className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium ${
                  statusMsg.tone === 'warn'
                    ? 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                    : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                }`}
              >
                <span>{statusMsg.text}</span>
                <button
                  type="button"
                  onClick={() => setStatusMsg(null)}
                  className="text-[11px] font-semibold opacity-75 hover:opacity-100"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* TAB 1: Overview & Telemetry */}
            {activeSection === 'overview' && (
              <AdminTelemetryDeck
                serverEngine={serverEngine}
                probeLatencyMs={probeLatencyMs}
                usersCount={users.length}
                activeUsersCount={activeUsersCount}
                todayUsedAllUsers={todayUsedAllUsers}
                totalLessonsAllUsers={totalLessonsAllUsers}
                sharedCacheCount={sharedCacheRows.length}
                savedLessonsCount={allSavedLessons.length}
                catalogCount={catalog.length}
                voiceMode={voiceMode}
                maintenanceMode={maintenanceMode}
                safeFilterEnabled={safeFilterEnabled}
                logs={logs}
              />
            )}

            {/* TAB 2: Controls & Catalog */}
            {activeSection === 'controls' && (
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                <form
                  onSubmit={saveSettings}
                  className={`${PANEL_CARD} space-y-5 p-5 xl:col-span-7`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="flex items-center gap-2 font-display text-[15px] font-bold tracking-tight text-[#F1F5F9]">
                        <Sparkles className="h-4 w-4 text-sky-400" />
                        Live Website Configuration
                      </h2>
                      <p className="mt-0.5 text-xs text-[#94A3B8]">
                        Synced directly to Firestore global settings — takes effect immediately
                      </p>
                    </div>
                    <span
                      className={`font-mono text-xs font-semibold ${
                        maintenanceMode ? 'text-rose-400' : 'text-emerald-400'
                      }`}
                    >
                      {maintenanceMode ? 'Maintenance' : 'Live'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.07] px-4 py-3 text-xs text-emerald-200">
                    <div>
                      <p className="font-semibold text-emerald-100">Recommended Free Launch Profile</p>
                      <p className="mt-0.5 text-[11.5px] opacity-85">
                        5 live AI lessons/day per signed-in student · Guests: 1 max (then Login Required) · Fast MP3 voice
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={applyFreeLaunchPreset}
                      className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-[#070D19] transition-colors hover:bg-emerald-400"
                    >
                      Apply 5/Day Free Preset
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-[#CBD5E1]">
                        Daily Quota Limit per User (0 = Unlimited)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={5000}
                        value={defaultLimit}
                        onChange={(e) => setDefaultLimit(e.target.value)}
                        className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#0A1120] px-3 py-2 font-mono text-sm text-[#F1F5F9] tabular-nums focus:border-sky-400 focus:outline-none"
                      />
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {[
                          { val: '5', label: '5 / day' },
                          { val: '8', label: '8 / day' },
                          { val: '15', label: '15 / day' },
                          { val: '0', label: 'Unlimited' },
                        ].map((p) => (
                          <button
                            key={p.val}
                            type="button"
                            onClick={() => setDefaultLimit(p.val)}
                            className={`rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-medium transition-colors ${
                              defaultLimit === p.val
                                ? 'border-sky-400/50 bg-sky-500/20 text-sky-300'
                                : 'border-white/[0.08] bg-[#0A1120] text-[#94A3B8] hover:border-white/[0.18] hover:text-[#F1F5F9]'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                      <p className="mt-1.5 font-mono text-[10.5px] text-[#64748B]">
                        Logged-out guests: 1 lesson max → Google Sign-In required
                      </p>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#CBD5E1]">
                        <span className="inline-flex items-center gap-1.5">
                          <Volume2 className="h-3.5 w-3.5 text-[#94A3B8]" />
                          Teacher Voice Engine
                        </span>
                      </label>
                      <select
                        value={voiceMode}
                        onChange={(e) => setVoiceMode(e.target.value as 'hd' | 'standard' | 'disabled')}
                        className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#0A1120] px-3 py-2 text-sm text-[#F1F5F9] focus:border-sky-400 focus:outline-none"
                      >
                        <option value="hd">HD Gemini + Fast MP3 Fallback</option>
                        <option value="standard">Fast MP3 Only (Save Quota)</option>
                        <option value="disabled">Voice Disabled</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#CBD5E1]">
                      Announcement Banner (Bengali Copy)
                    </label>
                    <input
                      type="text"
                      maxLength={240}
                      value={announcementBn}
                      onChange={(e) => setAnnouncementBn(e.target.value)}
                      placeholder="Optional notice shown to Bengali-mode students"
                      className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#0A1120] px-3 py-2 text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:border-sky-400 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#CBD5E1]">
                      Announcement Banner (English Copy)
                    </label>
                    <input
                      type="text"
                      maxLength={240}
                      value={announcementEn}
                      onChange={(e) => setAnnouncementEn(e.target.value)}
                      placeholder="Optional notice shown to English-mode students"
                      className="mt-1.5 w-full rounded-lg border border-white/[0.1] bg-[#0A1120] px-3 py-2 text-sm text-[#F1F5F9] placeholder:text-[#64748B] focus:border-sky-400 focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-6 border-t border-white/[0.07] pt-3.5">
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#E2E8F0]">
                      <input
                        type="checkbox"
                        checked={safeFilterEnabled}
                        onChange={(e) => setSafeFilterEnabled(e.target.checked)}
                        className="h-4 w-4 rounded border-white/20 accent-emerald-500"
                      />
                      Enforce Educational Safe Filter
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#E2E8F0]">
                      <input
                        type="checkbox"
                        checked={maintenanceMode}
                        onChange={(e) => setMaintenanceMode(e.target.checked)}
                        className="h-4 w-4 rounded border-white/20 accent-rose-500"
                      />
                      Enable Maintenance Mode
                    </label>
                  </div>

                  <div className="flex items-center justify-end pt-1">
                    <button
                      type="submit"
                      className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-blue-600 to-teal-500 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 transition-all hover:from-blue-500 hover:to-teal-400"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>Save &amp; Apply Live</span>
                    </button>
                  </div>
                </form>

                {/* Featured Catalog Manager */}
                <div className={`${PANEL_CARD} space-y-4 p-5 xl:col-span-5`}>
                  <div>
                    <h2 className="font-display text-[15px] font-bold tracking-tight text-[#F1F5F9]">
                      Featured Topics Catalog
                    </h2>
                    <p className="mt-0.5 text-xs text-[#94A3B8]">
                      Pinned topics appear directly on the student home bar and quick-start list
                    </p>
                  </div>

                  <form onSubmit={addCatalogItem} className="space-y-2.5">
                    <input
                      type="text"
                      required
                      maxLength={160}
                      value={catTitle}
                      onChange={(e) => setCatTitle(e.target.value)}
                      placeholder="Topic title or question..."
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0A1120] px-3 py-2 text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:border-sky-400 focus:outline-none"
                    />
                    <div className="flex gap-2">
                      <input
                        type="text"
                        maxLength={80}
                        value={catSubject}
                        onChange={(e) => setCatSubject(e.target.value)}
                        placeholder="Subject"
                        className="flex-1 rounded-lg border border-white/[0.1] bg-[#0A1120] px-3 py-2 text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:border-sky-400 focus:outline-none"
                      />
                      <select
                        value={catLang}
                        onChange={(e) => setCatLang(e.target.value as 'bn' | 'en')}
                        className="rounded-lg border border-white/[0.1] bg-[#0A1120] px-2.5 py-2 font-mono text-xs text-[#F1F5F9] focus:border-sky-400 focus:outline-none"
                        aria-label="Topic language"
                      >
                        <option value="bn">BN</option>
                        <option value="en">EN</option>
                      </select>
                      <button
                        type="submit"
                        className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-blue-600 to-teal-500 px-3 py-2 text-xs font-semibold text-white shadow-xs transition-all hover:from-blue-500 hover:to-teal-400"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add</span>
                      </button>
                    </div>
                    <input
                      type="text"
                      maxLength={600}
                      value={catSummary}
                      onChange={(e) => setCatSummary(e.target.value)}
                      placeholder="Short summary (optional)"
                      className="w-full rounded-lg border border-white/[0.1] bg-[#0A1120] px-3 py-2 text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:border-sky-400 focus:outline-none"
                    />
                  </form>

                  <div className="max-h-72 space-y-2 overflow-y-auto pt-1">
                    {catalog.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0A1120] px-3 py-2.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-[#F1F5F9]">{c.title}</p>
                          <p className="mt-0.5 font-mono text-[10.5px] text-[#64748B]">
                            {c.subjectTag} · {c.language.toUpperCase()}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void toggleCatalogFeatured(c)}
                          className={`rounded-md px-2 py-1 font-mono text-[10px] font-semibold transition-colors ${
                            c.featured
                              ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                              : 'bg-white/[0.06] text-[#94A3B8] hover:text-[#F1F5F9]'
                          }`}
                        >
                          {c.featured ? 'Featured' : 'Hidden'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeCatalog(c.id)}
                          className="rounded-md p-1.5 text-[#64748B] transition-colors hover:bg-rose-500/15 hover:text-rose-400"
                          aria-label="Remove catalog item"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                    {catalog.length === 0 && (
                      <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#0A1120] p-6 text-center text-xs text-[#64748B]">
                        No custom catalog topics added yet. Use the form above to pin your first lesson.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: Students & Team */}
            {activeSection === 'students' && (
              <div className="space-y-4">
                <section className={`${PANEL_CARD} overflow-hidden`}>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <h2 className="font-display text-[15px] font-bold tracking-tight text-[#F1F5F9]">
                        Student Directory &amp; Quotas
                      </h2>
                      <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0A1120] p-0.5 text-xs">
                        {(
                          [
                            { id: 'all', label: `All (${users.length})` },
                            { id: 'active', label: `Active (${activeUsersCount})` },
                            { id: 'suspended', label: `Suspended (${suspendedCount})` },
                          ] as const
                        ).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setUserStatusFilter(f.id)}
                            className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                              userStatusFilter === f.id
                                ? 'bg-white/[0.1] text-[#F1F5F9]'
                                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="relative w-full sm:w-64">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
                      <input
                        type="text"
                        value={studentQuery}
                        onChange={(e) => setStudentQuery(e.target.value)}
                        placeholder="Search name, email, or UID..."
                        className="w-full rounded-lg border border-white/[0.1] bg-[#0A1120] py-1.5 pr-3 pl-8 text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-white/[0.06] bg-[#0B1322] text-[11.5px] font-medium text-[#94A3B8]">
                        <tr>
                          <th className="px-5 py-3">Student</th>
                          <th className="px-5 py-3">Status</th>
                          <th className="px-5 py-3">Usage Today</th>
                          <th className="px-5 py-3">Daily Limit</th>
                          <th className="px-5 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {filteredUsers.map((row) => {
                          const usagePct =
                            row.dailyLimit > 0
                              ? Math.min(100, Math.round((row.dailyUsed / row.dailyLimit) * 100))
                              : 0;
                          return (
                            <tr key={row.uid} className="transition-colors hover:bg-white/[0.025]">
                              <td className="px-5 py-3.5">
                                <p className="font-semibold text-[#F1F5F9]">
                                  {row.displayName}
                                  {row.role === 'admin' && (
                                    <span className="ml-2 font-mono text-[10px] font-semibold text-sky-400">
                                      ADMIN
                                    </span>
                                  )}
                                </p>
                                <p className="mt-0.5 font-mono text-[11px] text-[#64748B]">
                                  {row.email || `${row.uid.slice(0, 14)}…`} · {row.uid.slice(0, 8)}
                                </p>
                              </td>
                              <td className="px-5 py-3.5">
                                <span
                                  className={`inline-flex items-center gap-1.5 text-xs font-medium capitalize ${
                                    row.status === 'active' ? 'text-emerald-400' : 'text-rose-400'
                                  }`}
                                >
                                  {row.status === 'active' ? (
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                  ) : (
                                    <Ban className="h-3.5 w-3.5" />
                                  )}
                                  {row.status}
                                </span>
                              </td>
                              <td className="px-5 py-3.5 font-mono tabular-nums">
                                <div className="flex items-center gap-2 text-[#F1F5F9]">
                                  <span>
                                    {row.dailyUsed} / {row.dailyLimit === 0 ? '∞' : row.dailyLimit}
                                  </span>
                                  <span className="text-[11px] text-[#64748B]">
                                    ({row.totalLessons} total)
                                  </span>
                                </div>
                                {row.dailyLimit > 0 && (
                                  <div className="mt-1.5 h-1 w-24 overflow-hidden rounded-full bg-white/[0.08]">
                                    <div
                                      className={`h-full rounded-full ${
                                        usagePct >= 90 ? 'bg-rose-400' : 'bg-emerald-400'
                                      }`}
                                      style={{ width: `${usagePct}%` }}
                                    />
                                  </div>
                                )}
                              </td>
                              <td className="px-5 py-3.5">
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="number"
                                    min={0}
                                    max={5000}
                                    value={limitEdits[row.uid] ?? String(row.dailyLimit)}
                                    onChange={(e) =>
                                      setLimitEdits((p) => ({ ...p, [row.uid]: e.target.value }))
                                    }
                                    className="w-20 rounded-lg border border-white/[0.1] bg-[#0A1120] px-2.5 py-1 font-mono text-xs text-[#F1F5F9] tabular-nums focus:border-sky-400 focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => void updateStudentLimit(row)}
                                    className="rounded-lg bg-gradient-to-r from-blue-600 to-teal-500 px-2.5 py-1 text-[11px] font-semibold text-white transition-all hover:from-blue-500 hover:to-teal-400"
                                  >
                                    Save
                                  </button>
                                </div>
                              </td>
                              <td className="px-5 py-3.5 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => void resetStudentUsage(row)}
                                    title="Reset today's usage counter"
                                    className="inline-flex items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:border-white/[0.2] hover:text-white"
                                  >
                                    <RotateCcw className="h-3 w-3" />
                                    <span>Reset</span>
                                  </button>
                                  {row.uid !== user.uid && (
                                    <button
                                      type="button"
                                      onClick={() => void toggleSuspend(row)}
                                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                        row.status === 'active'
                                          ? 'border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                                          : 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                                      }`}
                                    >
                                      {row.status === 'active' ? 'Suspend' : 'Activate'}
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        {filteredUsers.length === 0 && (
                          <tr>
                            <td colSpan={5} className="px-5 py-10 text-center text-xs text-[#64748B]">
                              No student accounts match the current filter.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* Co-Admin Access Control */}
                <section className={`${PANEL_CARD} space-y-4 p-5`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="flex items-center gap-2 font-display text-[15px] font-bold tracking-tight text-[#F1F5F9]">
                        <UserPlus className="h-4 w-4 text-emerald-400" />
                        Administrator Access Control
                      </h2>
                      <p className="mt-0.5 text-xs text-[#94A3B8]">
                        Primary Owner: <span className="font-mono text-[#E2E8F0]">{INITIAL_ADMIN_EMAIL}</span>. Grant console access to trusted co-admins by Firebase UID.
                      </p>
                    </div>
                    <span className="font-mono text-xs text-[#64748B] tabular-nums">
                      {adminRows.length} admins
                    </span>
                  </div>

                  <form onSubmit={addCoAdmin} className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={newAdminUid}
                      onChange={(e) => setNewAdminUid(e.target.value)}
                      placeholder="Firebase UID"
                      className="min-w-[200px] flex-1 rounded-lg border border-white/[0.1] bg-[#0A1120] px-3 py-2 font-mono text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:border-sky-400 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={newAdminLabel}
                      onChange={(e) => setNewAdminLabel(e.target.value)}
                      placeholder="Role / Name label"
                      className="w-44 rounded-lg border border-white/[0.1] bg-[#0A1120] px-3 py-2 text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:border-sky-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-[#070D19] transition-colors hover:bg-emerald-400"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>Grant Access</span>
                    </button>
                  </form>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {adminRows.map((a) => (
                      <div
                        key={a.uid}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0A1120] px-3 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#F1F5F9]">{a.label}</p>
                          <p className="truncate font-mono text-[10.5px] text-[#64748B]">{a.uid}</p>
                        </div>
                        {a.uid === user.uid ? (
                          <span className="font-mono text-[10px] font-semibold text-emerald-400">
                            YOU
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void removeCoAdmin(a.uid)}
                            className="rounded-md p-1.5 text-[#64748B] transition-colors hover:bg-rose-500/15 hover:text-rose-400"
                            aria-label="Revoke admin access"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {/* TAB 4: Shared Cache */}
            {activeSection === 'cache' && (
              <section className={`${PANEL_CARD} p-5`}>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
                  <div>
                    <h2 className="flex items-center gap-2 font-display text-[15px] font-bold tracking-tight text-[#F1F5F9]">
                      <Database className="h-4 w-4 text-emerald-400" />
                      Shared Curriculum Cache Library
                    </h2>
                    <p className="mt-0.5 text-xs text-[#94A3B8]">
                      Each lesson generated once is indexed here and served to future students at zero API cost
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="relative w-60">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]" />
                      <input
                        type="text"
                        value={cacheQuery}
                        onChange={(e) => setCacheQuery(e.target.value)}
                        placeholder="Search cached lessons..."
                        className="w-full rounded-lg border border-white/[0.1] bg-[#0A1120] py-1.5 pr-3 pl-8 text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                    <span className="font-mono text-xs font-semibold text-emerald-400 tabular-nums">
                      {sharedCacheRows.length} indexed
                    </span>
                  </div>
                </div>

                <div className="mt-4 grid max-h-[540px] grid-cols-1 gap-2.5 overflow-y-auto pr-0.5 md:grid-cols-2">
                  {filteredCacheRows.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#0A1120] px-4 py-3 text-xs transition-colors hover:border-white/[0.14]"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-[#F1F5F9]">
                          {item.title || item.question}
                        </p>
                        <p className="mt-0.5 truncate font-mono text-[10.5px] text-[#64748B]">
                          {item.subjectTag} · {item.language.toUpperCase()} · {item.question}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void removeSharedCacheEntry(item.id)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-300 transition-colors hover:bg-rose-500/20"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>
                  ))}
                  {filteredCacheRows.length === 0 && (
                    <div className="col-span-full rounded-xl border border-dashed border-white/[0.1] bg-[#0A1120] py-12 text-center text-xs text-[#64748B]">
                      No cached lessons match your query yet.
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* TAB 5: Audit Logs & Moderation */}
            {activeSection === 'logs' && (
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                <section className={`${PANEL_CARD} overflow-hidden xl:col-span-7`}>
                  <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/[0.07] px-5 py-4">
                    <h2 className="font-display text-[15px] font-bold tracking-tight text-[#F1F5F9]">
                      Usage Audit Logs
                    </h2>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#0A1120] p-0.5 text-xs">
                        {(
                          [
                            { id: 'all', label: 'All' },
                            { id: 'cache', label: 'Cache' },
                            { id: 'live', label: 'Live AI' },
                          ] as const
                        ).map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setLogCacheFilter(f.id)}
                            className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                              logCacheFilter === f.id
                                ? 'bg-white/[0.1] text-[#F1F5F9]'
                                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                      <div className="relative w-44">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-[#64748B]" />
                        <input
                          type="text"
                          value={logQuery}
                          onChange={(e) => setLogQuery(e.target.value)}
                          placeholder="Search logs..."
                          className="w-full rounded-lg border border-white/[0.1] bg-[#0A1120] py-1 pr-2.5 pl-7 text-xs text-[#F1F5F9] placeholder:text-[#64748B] focus:border-sky-400 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-white/[0.06] bg-[#0B1322] text-[11.5px] font-medium text-[#94A3B8]">
                        <tr>
                          <th className="px-4 py-3">Topic</th>
                          <th className="px-4 py-3">Action</th>
                          <th className="px-4 py-3">Source</th>
                          <th className="px-4 py-3">Date</th>
                          <th className="px-4 py-3 text-right">Del</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06]">
                        {filteredLogs.slice(0, 40).map((l) => (
                          <tr key={l.id} className="transition-colors hover:bg-white/[0.025]">
                            <td className="max-w-[240px] truncate px-4 py-3 font-medium text-[#F1F5F9]">
                              {l.topic}
                            </td>
                            <td className="px-4 py-3 font-mono text-[#94A3B8]">{l.action}</td>
                            <td className="px-4 py-3 font-mono text-[11px] font-semibold">
                              <span className={l.cacheHit ? 'text-emerald-400' : 'text-sky-400'}>
                                {l.cacheHit ? 'Cache' : 'Live AI'}
                              </span>
                            </td>
                            <td className="px-4 py-3 font-mono text-[#94A3B8] tabular-nums">
                              {l.dayKey}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => void removeUsageLog(l.id)}
                                className="rounded-md p-1.5 text-[#64748B] transition-colors hover:bg-rose-500/15 hover:text-rose-400"
                                aria-label="Delete log"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                        {filteredLogs.length === 0 && (
                          <tr>
                            <td colSpan={5} className="px-4 py-10 text-center text-xs text-[#64748B]">
                              No usage logs match the selected filter.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className={`${PANEL_CARD} p-5 xl:col-span-5`}>
                  <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] pb-3.5">
                    <h2 className="flex items-center gap-2 font-display text-[15px] font-bold tracking-tight text-[#F1F5F9]">
                      <FileText className="h-4 w-4 text-sky-400" />
                      Saved Lessons Moderation
                    </h2>
                    <span className="font-mono text-xs text-[#64748B] tabular-nums">
                      {allSavedLessons.length}
                    </span>
                  </div>
                  <div className="mt-3.5 max-h-[460px] space-y-2 overflow-y-auto pr-0.5">
                    {allSavedLessons.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0A1120] px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-[#F1F5F9]">{item.title}</p>
                          <p className="mt-0.5 truncate font-mono text-[10.5px] text-[#64748B]">
                            {item.subjectTag} · {item.stepCount} steps · uid:{item.ownerId.slice(0, 8)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void removeStudentSavedLesson(item.id)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-300 transition-colors hover:bg-rose-500/20"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete</span>
                        </button>
                      </div>
                    ))}
                    {allSavedLessons.length === 0 && (
                      <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#0A1120] py-10 text-center text-xs text-[#64748B]">
                        No cloud-saved lessons available for moderation.
                      </div>
                    )}
                  </div>
                </section>
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
