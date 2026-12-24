import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  getTodayKey,
  googleProvider,
  handleFirestoreError,
  INITIAL_ADMIN_EMAIL,
  OperationType,
  testFirestoreConnection,
} from '../lib/firebase';
import type { LiveSketchLesson } from '../types/liveSketch';
import { sanitizeLiveSketchLesson } from '../utils/liveSketchLogic';

export interface UserProfile {
  uid: string;
  displayName: string;
  photoUrl?: string;
  role: 'student' | 'admin';
  status: 'active' | 'suspended';
  dailyLimit: number;
  dailyUsed: number;
  usageDate: string;
  totalLessons: number;
}

export interface PlatformSettings {
  defaultDailyLimit: number;
  maintenanceMode: boolean;
  voiceMode: 'hd' | 'standard' | 'disabled';
  safeFilterEnabled: boolean;
  announcementBn: string;
  announcementEn: string;
}

export interface CuratedCatalogTopic {
  id: string;
  title: string;
  subjectTag: string;
  language: 'bn' | 'en';
  summary: string;
  featured: boolean;
}

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  isAdmin: boolean;
  authReady: boolean;
  signingIn: boolean;
  authError: string | null;
  settings: PlatformSettings;
  curatedTopics: CuratedCatalogTopic[];
  effectiveDailyUsed: number;
  effectiveDailyLimit: number;
  remainingToday: number;
  signInWithGoogle: () => Promise<{ user: User | null; isAdmin: boolean }>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  consumeQuotaAndLog: (
    action: 'live_sketch' | 'video_lesson' | 'tutor_chat' | 'tts_voice',
    topic: string,
    cacheHit: boolean
  ) => Promise<{ allowed: boolean; reason?: string; requiresAuth?: boolean }>;
  saveLessonMeta: (input: {
    id: string;
    title: string;
    subjectTag: string;
    language: 'bn' | 'en';
    summary: string;
    stepCount: number;
    bookmarked?: boolean;
    noteText?: string;
  }) => Promise<void>;
  deleteLessonMeta: (id: string) => Promise<void>;
  getSharedLessonCache: (
    cacheId: string,
    fallbackQuestion: string,
    language: 'bn' | 'en'
  ) => Promise<LiveSketchLesson | null>;
  saveSharedLessonCache: (cacheId: string, lesson: LiveSketchLesson) => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

export const GUEST_DAILY_LIMIT = 1;
export const DEFAULT_STUDENT_DAILY_LIMIT = 5;

const DEFAULT_SETTINGS: PlatformSettings = {
  defaultDailyLimit: DEFAULT_STUDENT_DAILY_LIMIT, // Admin-editable anytime in Controls & Catalog (0 = Unlimited)
  maintenanceMode: false,
  voiceMode: 'hd',
  safeFilterEnabled: true,
  announcementBn: '',
  announcementEn: '',
};

const AuthContext = createContext<AuthContextValue | null>(null);

const GUEST_QUOTA_KEY = 'restart_ai_guest_quota_v1';

function readGuestQuota(): { date: string; used: number } {
  const today = getTodayKey();
  try {
    const raw = localStorage.getItem(GUEST_QUOTA_KEY);
    if (!raw) return { date: today, used: 0 };
    const parsed = JSON.parse(raw) as { date?: string; used?: number };
    if (parsed.date !== today) return { date: today, used: 0 };
    return { date: today, used: Math.max(0, Number(parsed.used) || 0) };
  } catch {
    return { date: today, used: 0 };
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [settings, setSettings] = useState<PlatformSettings>(DEFAULT_SETTINGS);
  const [curatedTopics, setCuratedTopics] = useState<CuratedCatalogTopic[]>([]);
  const [guestQuota, setGuestQuota] = useState<{ date: string; used: number }>(() => readGuestQuota());

  const loadPlatformSettings = useCallback(async () => {
    try {
      const [settingsSnap, catalogSnap] = await Promise.all([
        getDoc(doc(db, 'platform_settings', 'global')),
        getDocs(query(collection(db, 'shared_catalog'), limit(30))).catch(() => null),
      ]);
      if (settingsSnap.exists()) {
        const d = settingsSnap.data();
        const rawVoice = d.voiceMode;
        const voiceMode: PlatformSettings['voiceMode'] =
          rawVoice === 'standard' || rawVoice === 'disabled' ? rawVoice : 'hd';
        setSettings({
          defaultDailyLimit:
            typeof d.defaultDailyLimit === 'number' && d.defaultDailyLimit >= 0
              ? d.defaultDailyLimit
              : DEFAULT_STUDENT_DAILY_LIMIT,
          maintenanceMode: Boolean(d.maintenanceMode),
          voiceMode,
          safeFilterEnabled: typeof d.safeFilterEnabled === 'boolean' ? d.safeFilterEnabled : true,
          announcementBn: typeof d.announcementBn === 'string' ? d.announcementBn : '',
          announcementEn: typeof d.announcementEn === 'string' ? d.announcementEn : '',
        });
      }
      if (catalogSnap) {
        setCuratedTopics(
          catalogSnap.docs.map((item) => {
            const c = item.data();
            return {
              id: item.id,
              title: String(c.title || ''),
              subjectTag: String(c.subjectTag || 'General'),
              language: c.language === 'en' ? 'en' : 'bn',
              summary: String(c.summary || ''),
              featured: Boolean(c.featured),
            };
          })
        );
      }
    } catch {
      // Unconfigured global settings simply keep defaults
    }
  }, []);

  const ensureProfileAndAdmin = useCallback(async (u: User): Promise<boolean> => {
    const today = getTodayKey();
    let adminFlag = false;
    const isOwnerEmail =
      Boolean(u.emailVerified) &&
      typeof u.email === 'string' &&
      u.email.toLowerCase() === INITIAL_ADMIN_EMAIL.toLowerCase();

    // 1. Check / bootstrap admin record strictly for verified initial owner email
    const adminRef = doc(db, 'admins', u.uid);
    try {
      const adminSnap = await getDoc(adminRef);
      if (adminSnap.exists()) {
        adminFlag = true;
      } else if (isOwnerEmail) {
        await setDoc(adminRef, {
          uid: u.uid,
          label: (u.displayName || 'Primary Admin').slice(0, 100),
          createdAt: serverTimestamp(),
        });
        adminFlag = true;
      }
    } catch (err) {
      console.warn('Admin status check skipped:', err);
    }
    setIsAdmin(adminFlag);

    // 2. Load or create student profile (non-PII)
    const userRef = doc(db, 'users', u.uid);
    try {
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        const d = snap.data();
        const resolvedRole = d.role === 'admin' || adminFlag ? 'admin' : 'student';
        if (adminFlag && d.role !== 'admin') {
          await updateDoc(userRef, {
            role: 'admin',
            updatedAt: serverTimestamp(),
          }).catch(() => undefined);
        }
        const loaded: UserProfile = {
          uid: u.uid,
          displayName: String(d.displayName || u.displayName || 'Student').slice(0, 80),
          photoUrl: typeof d.photoUrl === 'string' ? d.photoUrl : u.photoURL || undefined,
          role: resolvedRole,
          status: d.status === 'suspended' ? 'suspended' : 'active',
          dailyLimit: typeof d.dailyLimit === 'number' ? d.dailyLimit : 0,
          dailyUsed: d.usageDate === today && typeof d.dailyUsed === 'number' ? d.dailyUsed : 0,
          usageDate: typeof d.usageDate === 'string' ? d.usageDate : today,
          totalLessons: typeof d.totalLessons === 'number' ? d.totalLessons : 0,
        };
        setProfile(loaded);

        // Ensure PII doc exists
        if (u.email) {
          const privRef = doc(db, 'users', u.uid, 'private', 'info');
          const privSnap = await getDoc(privRef).catch(() => null);
          if (!privSnap || !privSnap.exists()) {
            await setDoc(privRef, {
              uid: u.uid,
              email: u.email.slice(0, 160),
              updatedAt: serverTimestamp(),
            }).catch(() => undefined);
          }
        }
      } else {
        const safeName = (u.displayName || u.email?.split('@')[0] || 'Student').slice(0, 80);
        const safePhoto = u.photoURL ? u.photoURL.slice(0, 400) : '';
        await setDoc(userRef, {
          uid: u.uid,
          displayName: safeName,
          ...(safePhoto ? { photoUrl: safePhoto } : {}),
          role: 'student',
          status: 'active',
          dailyLimit: 0,
          dailyUsed: 0,
          usageDate: today,
          totalLessons: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (adminFlag) {
          await updateDoc(userRef, {
            role: 'admin',
            updatedAt: serverTimestamp(),
          }).catch(() => undefined);
        }
        if (u.email) {
          await setDoc(doc(db, 'users', u.uid, 'private', 'info'), {
            uid: u.uid,
            email: u.email.slice(0, 160),
            updatedAt: serverTimestamp(),
          });
        }
        setProfile({
          uid: u.uid,
          displayName: safeName,
          photoUrl: safePhoto || undefined,
          role: adminFlag ? 'admin' : 'student',
          status: 'active',
          dailyLimit: 0,
          dailyUsed: 0,
          usageDate: today,
          totalLessons: 0,
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `users/${u.uid}`);
    }
    return adminFlag;
  }, []);

  useEffect(() => {
    void testFirestoreConnection();
    void loadPlatformSettings();

    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u) {
        try {
          await ensureProfileAndAdmin(u);
        } catch (err) {
          console.error('Profile sync error:', err);
        }
      } else {
        setProfile(null);
        setIsAdmin(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [ensureProfileAndAdmin, loadPlatformSettings]);

  const signInWithGoogle = useCallback(async (): Promise<{ user: User | null; isAdmin: boolean }> => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const adminFlag = await ensureProfileAndAdmin(cred.user);
      return { user: cred.user, isAdmin: adminFlag };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled.';
      setAuthError(msg.includes('popup-closed') ? null : msg);
      return { user: null, isAdmin: false };
    } finally {
      setSigningIn(false);
    }
  }, [ensureProfileAndAdmin]);

  const logout = useCallback(async () => {
    await signOut(auth);
    setProfile(null);
    setIsAdmin(false);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (auth.currentUser) {
      await ensureProfileAndAdmin(auth.currentUser);
    }
    await loadPlatformSettings();
  }, [ensureProfileAndAdmin, loadPlatformSettings]);

  const today = getTodayKey();
  const effectiveDailyUsed =
    user && profile
      ? profile.usageDate === today
        ? profile.dailyUsed
        : 0
      : guestQuota.date === today
        ? guestQuota.used
        : 0;

  // Guest users strictly get GUEST_DAILY_LIMIT (1) before Google Sign-In is required.
  // Signed-in students use per-student dailyLimit override (>0) or global defaultDailyLimit (default 5; 0 = Unlimited).
  const effectiveDailyLimit = !user || !profile
    ? GUEST_DAILY_LIMIT
    : profile.dailyLimit > 0
      ? profile.dailyLimit
      : settings.defaultDailyLimit > 0
        ? settings.defaultDailyLimit
        : 0;
  const remainingToday =
    effectiveDailyLimit > 0 ? Math.max(0, effectiveDailyLimit - effectiveDailyUsed) : 999999;

  const consumeQuotaAndLog = useCallback(
    async (
      action: 'live_sketch' | 'video_lesson' | 'tutor_chat' | 'tts_voice',
      topic: string,
      cacheHit: boolean
    ): Promise<{ allowed: boolean; reason?: string; requiresAuth?: boolean }> => {
      const dayKey = getTodayKey();
      const safeTopic = (topic.trim() || 'Study Topic').slice(0, 160);

      if (!user || !profile) {
        const cur = readGuestQuota();
        if (cur.used >= GUEST_DAILY_LIMIT && !cacheHit) {
          const nextLimitText =
            settings.defaultDailyLimit > 0 ? `${settings.defaultDailyLimit}টি` : 'আনলিমিটেড';
          return {
            allowed: false,
            requiresAuth: true,
            reason: `অতিথি হিসেবে তোমার ${GUEST_DAILY_LIMIT}টি ফ্রি লেসন ব্যবহার শেষ। প্রতিদিন ${nextLimitText} ফ্রি AI লেসন পেতে Google দিয়ে লগইন করো!`,
          };
        }
        const next = { date: dayKey, used: cacheHit ? cur.used : cur.used + 1 };
        setGuestQuota(next);
        try {
          localStorage.setItem(GUEST_QUOTA_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return { allowed: true };
      }

      if (profile.status === 'suspended' && !isAdmin) {
        return {
          allowed: false,
          reason: 'তোমার অ্যাকাউন্টটি সাময়িকভাবে স্থগিত রয়েছে। অ্যাডমিনের সাথে যোগাযোগ করো।',
        };
      }

      const currentUsed = profile.usageDate === dayKey ? profile.dailyUsed : 0;
      const enforcedLimit =
        profile.dailyLimit > 0
          ? profile.dailyLimit
          : settings.defaultDailyLimit > 0
            ? settings.defaultDailyLimit
            : 0;

      if (!isAdmin && enforcedLimit > 0 && currentUsed >= enforcedLimit && !cacheHit) {
        return {
          allowed: false,
          reason: `আজকের বরাদ্দ (${enforcedLimit}টি) পূর্ণ হয়েছে। আগামীকাল আবার রিসেট হবে।`,
        };
      }

      const canIncrementFirestore =
        !cacheHit && (profile.dailyLimit === 0 || currentUsed < profile.dailyLimit);
      const nextUsed = canIncrementFirestore ? currentUsed + 1 : currentUsed;
      const nextTotal = canIncrementFirestore ? profile.totalLessons + 1 : profile.totalLessons;

      try {
        if (canIncrementFirestore) {
          await updateDoc(doc(db, 'users', user.uid), {
            dailyUsed: nextUsed,
            usageDate: dayKey,
            totalLessons: nextTotal,
            updatedAt: serverTimestamp(),
          });
          setProfile((prev) =>
            prev
              ? { ...prev, dailyUsed: nextUsed, usageDate: dayKey, totalLessons: nextTotal }
              : prev
          );
        } else if (!cacheHit) {
          setProfile((prev) =>
            prev ? { ...prev, totalLessons: prev.totalLessons + 1 } : prev
          );
        }
        await addDoc(collection(db, 'usage_logs'), {
          ownerId: user.uid,
          action,
          topic: safeTopic,
          cacheHit,
          dayKey,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('Quota sync warning:', err);
      }

      return { allowed: true };
    },
    [isAdmin, profile, settings.defaultDailyLimit, user]
  );

  const saveLessonMeta = useCallback(
    async (input: {
      id: string;
      title: string;
      subjectTag: string;
      language: 'bn' | 'en';
      summary: string;
      stepCount: number;
      bookmarked?: boolean;
      noteText?: string;
    }) => {
      if (!user) return;
      const safeId = input.id.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 100) || `lesson-${Date.now()}`;
      const path = `saved_lessons/${safeId}`;
      try {
        const ref = doc(db, 'saved_lessons', safeId);
        const existing = await getDoc(ref);
        if (existing.exists() && existing.data().ownerId === user.uid) {
          await updateDoc(ref, {
            title: input.title.slice(0, 160),
            bookmarked: input.bookmarked ?? existing.data().bookmarked ?? false,
            ...(input.noteText !== undefined ? { noteText: input.noteText.slice(0, 4000) } : {}),
            updatedAt: serverTimestamp(),
          });
        } else if (!existing.exists()) {
          await setDoc(ref, {
            id: safeId,
            ownerId: user.uid,
            title: input.title.slice(0, 160),
            subjectTag: (input.subjectTag || 'General').slice(0, 80),
            language: input.language,
            summary: (input.summary || '').slice(0, 600),
            stepCount: Math.max(1, Math.min(20, Math.round(input.stepCount || 5))),
            bookmarked: Boolean(input.bookmarked),
            ...(input.noteText ? { noteText: input.noteText.slice(0, 4000) } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        console.warn('Cloud save skipped:', path, err);
      }
    },
    [user]
  );

  const deleteLessonMeta = useCallback(
    async (id: string) => {
      if (!user) return;
      const safeId = id.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 100);
      if (!safeId) return;
      try {
        await deleteDoc(doc(db, 'saved_lessons', safeId));
      } catch (err) {
        console.warn('Cloud lesson delete skipped:', safeId, err);
      }
    },
    [user]
  );

  const getSharedLessonCache = useCallback(
    async (
      cacheId: string,
      fallbackQuestion: string,
      language: 'bn' | 'en'
    ): Promise<LiveSketchLesson | null> => {
      if (!/^[a-zA-Z0-9_\-]{6,128}$/.test(cacheId)) return null;
      try {
        const snap = await getDoc(doc(db, 'shared_lessons', cacheId));
        if (!snap.exists()) return null;
        const d = snap.data();
        if (typeof d.payloadJson !== 'string') return null;
        const parsed = JSON.parse(d.payloadJson) as Record<string, unknown>;
        return sanitizeLiveSketchLesson(parsed, fallbackQuestion, language);
      } catch {
        return null;
      }
    },
    []
  );

  const saveSharedLessonCache = useCallback(
    async (cacheId: string, lesson: LiveSketchLesson) => {
      if (!user || !user.emailVerified) return;
      if (!/^[a-zA-Z0-9_\-]{6,128}$/.test(cacheId)) return;
      try {
        const payloadJson = JSON.stringify({
          title: lesson.title,
          subjectTag: lesson.subjectTag,
          summary: lesson.summary,
          steps: lesson.steps,
          noteBullets: lesson.noteBullets,
          formulas: lesson.formulas,
          flashcards: lesson.flashcards,
        });
        if (payloadJson.length < 10 || payloadJson.length > 64000) return;

        const ref = doc(db, 'shared_lessons', cacheId);
        const existing = await getDoc(ref);
        if (existing.exists()) return;

        await setDoc(ref, {
          id: cacheId,
          ownerId: user.uid,
          language: lesson.language === 'en' ? 'en' : 'bn',
          question: (lesson.question || lesson.title || 'Study Topic').slice(0, 200),
          title: (lesson.title || lesson.question || 'Study Lesson').slice(0, 200),
          subjectTag: (lesson.subjectTag || 'General').slice(0, 80),
          payloadJson,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn('Shared cache save skipped:', err);
      }
    },
    [user]
  );

  const getIdToken = useCallback(async (): Promise<string | null> => {
    try {
      return auth.currentUser ? await auth.currentUser.getIdToken() : null;
    } catch {
      return null;
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        isAdmin,
        authReady,
        signingIn,
        authError,
        settings,
        curatedTopics,
        effectiveDailyUsed,
        effectiveDailyLimit,
        remainingToday,
        signInWithGoogle,
        logout,
        refreshProfile,
        consumeQuotaAndLog,
        saveLessonMeta,
        deleteLessonMeta,
        getSharedLessonCache,
        saveSharedLessonCache,
        getIdToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
