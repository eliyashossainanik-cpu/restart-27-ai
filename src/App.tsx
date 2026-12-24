import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  LayoutDashboard,
  LogIn,
  LogOut,
  Megaphone,
  MessageSquare,
  Mic,
  Moon,
  PenTool,
  Play,
  Shield,
  Sparkles,
  Sun,
  Volume2,
  X,
} from 'lucide-react';
import { getLessonById } from './data/lessons';
import type {
  BoardCommand,
  ChatMessage,
  CustomSavedNote,
  Language,
  ModelId,
  TutorResponsePayload,
  WorkspaceTab,
} from './types/studio';
import { parseVoiceCommand } from './utils/lessonLogic';
import { WhiteboardCanvas } from './components/WhiteboardCanvas';
import { NotesQuizPanel } from './components/NotesQuizPanel';
import { TutorDrawer } from './components/TutorDrawer';
import { LiveSketchWindow } from './components/LiveSketchWindow';
import { StudentDashboard } from './components/StudentDashboard';
import { AdminDashboard } from './components/AdminDashboard';
import { OfflineBanner, PWAInstallButton } from './components/PWAInstallButton';
import { SiteFooter } from './components/SiteFooter';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { SAMPLE_LIVE_SKETCHES } from './data/sampleSketches';
import type { LiveSketchLesson } from './types/liveSketch';
import { sanitizeLiveSketchLesson } from './utils/liveSketchLogic';
import {
  computeSharedCacheId,
  findBundledSketchMatch,
  normalizeQuestionForCache,
} from './utils/lessonCacheKey';
import { getSharedAudioElement, sanitizeSpeechText, unlockAudioPlayback } from './utils/audioPlayer';

import { BrandLogo } from './components/BrandLogo';

const NOTES_STORAGE_KEY = 'restart_ai_saved_notes_v1';
const LESSON_HISTORY_KEY = 'restart_ai_lesson_cache_v2';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal?: boolean;
}
interface SpeechRecognitionEventLike {
  resultIndex?: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event?: { error?: string }) => void) | null;
  onend: (() => void) | null;
}
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

function getSpeechConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function isUnsafeEducationalPrompt(text: string): boolean {
  return /\b(porn|porno|pornography|xxx|hentai|xvideos|xnxx|onlyfans|nude|nudity|naked|sex video|sex kivabe|blowjob|masturbat|fuck|bitch|dick|pussy)\b/i.test(
    text
  );
}

function getInitialWorkspaceTab(): WorkspaceTab {
  if (typeof window === 'undefined') return 'video';
  const params = new URLSearchParams(window.location.search);
  const qTab = params.get('tab');
  if (params.get('admin') === '1' || qTab === 'admin' || window.location.hash === '#admin') {
    return 'admin';
  }
  if (qTab === 'whiteboard' || qTab === 'notes' || qTab === 'dashboard') {
    return qTab;
  }
  return 'video';
}

function RestartAppShell() {
  const {
    user,
    profile,
    isAdmin,
    signingIn,
    authError,
    settings,
    curatedTopics,
    effectiveDailyUsed,
    effectiveDailyLimit,
    signInWithGoogle,
    logout,
    consumeQuotaAndLog,
    saveLessonMeta,
    deleteLessonMeta,
    getSharedLessonCache,
    saveSharedLessonCache,
    getIdToken,
  } = useAuth();

  const [language, setLanguage] = useState<Language>('bn');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(getInitialWorkspaceTab);
  const [hasStartedClassroom, setHasStartedClassroom] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') === '1';
  });
  const [sketchLesson, setSketchLesson] = useState<LiveSketchLesson>(SAMPLE_LIVE_SKETCHES[0]);
  const [savedLessons, setSavedLessons] = useState<LiveSketchLesson[]>(() => {
    try {
      const raw = localStorage.getItem(LESSON_HISTORY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as LiveSketchLesson[];
        if (Array.isArray(parsed)) return parsed.slice(0, 24);
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [isGeneratingSketch, setIsGeneratingSketch] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [quotaSnapshot, setQuotaSnapshot] = useState<{
    dailyLimit: number | null;
    used: number;
    aiBurstUsed: number;
    aiBurstLimit: number;
    aiResetAt: number | null;
  } | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [modelId, setModelId] = useState<ModelId>('solar_system');

  const [customBoardCommands, setCustomBoardCommands] = useState<BoardCommand[] | null>(null);
  const [boardTriggerSeed, setBoardTriggerSeed] = useState(0);

  const [savedNotes, setSavedNotes] = useState<CustomSavedNote[]>(() => {
    try {
      const raw = localStorage.getItem(NOTES_STORAGE_KEY);
      if (raw) return JSON.parse(raw) as CustomSavedNote[];
    } catch {
      // ignore
    }
    return [];
  });

  const [aiNoteBullets, setAiNoteBullets] = useState<string[]>([]);
  const [aiFormulas, setAiFormulas] = useState<{ expression: string; meaning: string }[]>([]);
  const [aiFlashcards, setAiFlashcards] = useState<{ front: string; back: string }[]>([]);

  const [tutorOpen, setTutorOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isThinking, setIsThinking] = useState(false);
  const [tutorError, setTutorError] = useState<string | null>(null);
  const [studyContext, setStudyContext] = useState('');
  const [speechEnabled, setSpeechEnabled] = useState(false);

  const [isListening, setIsListening] = useState(false);
  const [voiceDraft, setVoiceDraft] = useState('');
  const [quickInput, setQuickInput] = useState('');
  const [inlineFeedback, setInlineFeedback] = useState<string | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [loginPromptOpen, setLoginPromptOpen] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('restart_ai_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('restart_ai_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    if (authError) {
      setInlineFeedback(authError);
    }
  }, [authError]);

  const handleGoogleSignIn = useCallback(async () => {
    const res = await signInWithGoogle();
    if (res.isAdmin) {
      setActiveTab('admin');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [signInWithGoogle]);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const listeningActiveRef = useRef(false);
  const voiceFinalRef = useRef('');
  const voiceDraftRef = useRef('');
  const voiceSupported = useMemo(() => Boolean(getSpeechConstructor()), []);
  const lesson = useMemo(() => getLessonById(modelId), [modelId]);

  const builtInLessonIds = useMemo(
    () => new Set(SAMPLE_LIVE_SKETCHES.map((s) => s.id)),
    []
  );

  const savedLessonIds = useMemo(
    () => savedLessons.filter((l) => !builtInLessonIds.has(l.id)).map((l) => l.id),
    [savedLessons, builtInLessonIds]
  );

  const allLibraryLessons = useMemo(
    () => [...savedLessons.filter((l) => !builtInLessonIds.has(l.id)), ...SAMPLE_LIVE_SKETCHES],
    [savedLessons, builtInLessonIds]
  );

  const activeBoardCommands = useMemo(() => {
    const base = customBoardCommands ?? lesson.boardCommands[language];
    return boardTriggerSeed >= 0 ? [...base] : base;
  }, [customBoardCommands, lesson, language, boardTriggerSeed]);

  useEffect(() => {
    try {
      localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(savedNotes));
    } catch {
      // ignore
    }
  }, [savedNotes]);

  useEffect(() => {
    try {
      localStorage.setItem(LESSON_HISTORY_KEY, JSON.stringify(savedLessons.slice(0, 24)));
    } catch {
      // ignore
    }
  }, [savedLessons]);

  const speakText = useCallback(
    async (text: string) => {
      if (!speechEnabled || typeof window === 'undefined') return;
      const clean = sanitizeSpeechText(text, language);
      if (!clean) return;

      const speakBrowserFallback = () => {
        if (!('speechSynthesis' in window)) return;
        try {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(clean);
          utterance.lang = language === 'bn' ? 'bn-BD' : 'en-US';
          utterance.rate = 0.98;
          window.speechSynthesis.speak(utterance);
        } catch {
          // ignore
        }
      };

      if (settings.voiceMode === 'disabled') return;
      try {
        const res = await fetch('/api/tts-speech', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: clean.slice(0, 500),
            language,
            voice: 'Kore',
            preferStandard: settings.voiceMode === 'standard',
          }),
        });
        if (!res.ok) {
          speakBrowserFallback();
          return;
        }
        const data = (await res.json()) as { audioBase64?: string | null; mimeType?: string | null };
        if (!data.audioBase64) {
          speakBrowserFallback();
          return;
        }
        const bin = atob(data.audioBase64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const url = URL.createObjectURL(new Blob([bytes], { type: data.mimeType || 'audio/mpeg' }));
        const el = getSharedAudioElement() ?? new Audio();
        el.src = url;
        el.onended = () => URL.revokeObjectURL(url);
        await el.play();
      } catch {
        speakBrowserFallback();
      }
    },
    [language, speechEnabled, settings.voiceMode]
  );

  const selectLesson = useCallback((nextId: ModelId) => {
    setModelId(nextId);
    setCustomBoardCommands(null);
    setAiNoteBullets([]);
    setAiFormulas([]);
    setAiFlashcards([]);
    setInlineFeedback(null);
  }, []);

  const buildAuthHeaders = useCallback(async () => {
    const token = await getIdToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  }, [getIdToken]);

  const refreshQuotaSnapshot = useCallback(async () => {
    try {
      const token = await getIdToken();
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch('/api/quota', { headers });
      if (!res.ok) return;
      const data = (await res.json()) as {
        dailyLimit: number | null;
        used: number;
        aiBurstUsed: number;
        aiBurstLimit: number;
        aiResetAt: number | null;
      };
      setQuotaSnapshot(data);
      if (data.aiBurstUsed >= data.aiBurstLimit && data.aiResetAt && data.aiResetAt > Date.now()) {
        setCooldownUntil(data.aiResetAt);
      }
    } catch {
      // ignore transient network errors
    }
  }, [getIdToken]);

  useEffect(() => {
    void refreshQuotaSnapshot();
  }, [refreshQuotaSnapshot, user]);

  useEffect(() => {
    if (!cooldownUntil) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      if (now >= cooldownUntil) {
        setCooldownUntil(null);
        setInlineFeedback(null);
        void refreshQuotaSnapshot();
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldownUntil, refreshQuotaSnapshot]);

  const callTutorApi = useCallback(
    async (promptText: string, boardImage?: string) => {
      if (settings.safeFilterEnabled && isUnsafeEducationalPrompt(promptText)) {
        setInlineFeedback(
          language === 'bn'
            ? 'RESTART AI শুধুমাত্র পড়াশোনা, বিজ্ঞান, গণিত ও শিক্ষামূলক প্রশ্নের জন্য। অনুগ্রহ করে একটি শিক্ষামূলক প্রশ্ন করুন।'
            : 'RESTART AI is strictly for studying, science, math, and educational topics.'
        );
        return;
      }

      const check = await consumeQuotaAndLog('tutor_chat', promptText, false);
      if (!check.allowed) {
        if (check.requiresAuth) {
          setLoginPromptOpen(true);
        }
        setInlineFeedback(check.reason || 'Daily limit reached.');
        return;
      }

      setIsThinking(true);
      setTutorError(null);
      setInlineFeedback(null);

      const timeLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setMessages((prev) => [
        ...prev,
        { id: `u-${Date.now()}`, role: 'user', text: promptText, timestamp: timeLabel },
      ]);

      try {
        const headers = await buildAuthHeaders();
        const res = await fetch('/api/teach', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            prompt: promptText,
            language,
            activeModel: modelId,
            studyContext,
            boardImage,
          }),
        });
        const data = (await res.json()) as TutorResponsePayload & {
          error?: string;
          retryAfterSec?: number;
          resetAt?: number;
        };
        if (!res.ok) {
          if (res.status === 429 && (data.resetAt || data.retryAfterSec)) {
            const target = data.resetAt ?? Date.now() + (data.retryAfterSec ?? 30) * 1000;
            setCooldownUntil(target);
            setNowTick(Date.now());
          }
          throw new Error(data.error || 'Could not reach RESTART AI Tutor.');
        }

        if (data.suggestedModel && data.suggestedModel !== modelId) {
          setModelId(data.suggestedModel);
        }
        if (data.switchView) setActiveTab(data.switchView);
        if (data.boardCommands?.length > 0) {
          setCustomBoardCommands(data.boardCommands);
          setBoardTriggerSeed((s) => s + 1);
        }
        if (data.noteBullets?.length > 0) setAiNoteBullets(data.noteBullets);
        if (data.formulas?.length > 0) setAiFormulas(data.formulas);
        if (data.flashcards?.length > 0) setAiFlashcards(data.flashcards);

        const replyTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: data.reply,
            modelId: data.suggestedModel,
            timestamp: replyTime,
          },
        ]);
        void speakText(data.reply);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Something went wrong.';
        setTutorError(message);
        setInlineFeedback(message);
        setTutorOpen(true);
      } finally {
        setIsThinking(false);
        void refreshQuotaSnapshot();
      }
    },
    [language, modelId, studyContext, speakText, buildAuthHeaders, consumeQuotaAndLog, refreshQuotaSnapshot, settings.safeFilterEnabled]
  );

  const handleDeleteLesson = useCallback(
    (lessonId: string) => {
      setSavedLessons((prev) => {
        const remaining = prev.filter((item) => item.id !== lessonId);
        if (sketchLesson.id === lessonId) {
          const nextFallback =
            remaining[0] ?? SAMPLE_LIVE_SKETCHES[0];
          setSketchLesson(nextFallback);
        }
        return remaining;
      });
      void deleteLessonMeta(lessonId);
      setInlineFeedback(
        language === 'bn' ? 'লেসনটি মুছে ফেলা হয়েছে।' : 'Lesson deleted from history.'
      );
    },
    [deleteLessonMeta, language, sketchLesson.id]
  );

  const handleClearHistory = useCallback(() => {
    const idsToDelete = [...savedLessonIds];
    setSavedLessons([]);
    if (!builtInLessonIds.has(sketchLesson.id)) {
      setSketchLesson(SAMPLE_LIVE_SKETCHES[0]);
    }
    idsToDelete.forEach((id) => {
      void deleteLessonMeta(id);
    });
    setInlineFeedback(
      language === 'bn'
        ? 'সংরক্ষিত সব কাস্টম লেসন মুছে ফেলা হয়েছে।'
        : 'Cleared all custom saved lessons.'
    );
  }, [builtInLessonIds, deleteLessonMeta, language, savedLessonIds, sketchLesson.id]);

  const generateLiveSketch = useCallback(
    async (promptText: string) => {
      const clean = promptText.trim();
      if (!clean) return;

      if (settings.safeFilterEnabled && isUnsafeEducationalPrompt(clean)) {
        setInlineFeedback(
          language === 'bn'
            ? 'RESTART AI শুধুমাত্র পড়াশোনা, বিজ্ঞান, গণিত ও শিক্ষামূলক বিষয়ের জন্য। অনুগ্রহ করে একটি শিক্ষামূলক প্রশ্ন করুন।'
            : 'RESTART AI is strictly for educational topics. Please ask a study, science, or math question.'
        );
        return;
      }

      const hasContext = studyContext.trim().length > 0;
      const normalized = normalizeQuestionForCache(clean);

      // 1. Local + normalized alias match = instant playback & ZERO Gemini/Firebase cost!
      if (!hasContext) {
        const cachedLocal = findBundledSketchMatch(clean, allLibraryLessons);
        if (cachedLocal) {
          setSketchLesson(cachedLocal);
          setHasStartedClassroom(true);
          setActiveTab('video');
          setInlineFeedback(null);
          if (cachedLocal.noteBullets.length > 0) setAiNoteBullets(cachedLocal.noteBullets);
          if (cachedLocal.formulas.length > 0) setAiFormulas(cachedLocal.formulas);
          if (cachedLocal.flashcards.length > 0) setAiFlashcards(cachedLocal.flashcards);
          void consumeQuotaAndLog('live_sketch', clean, true);
          return;
        }
      }

      if (settings.maintenanceMode && !isAdmin) {
        setInlineFeedback(
          language === 'bn'
            ? 'প্ল্যাটফর্মে আপডেট চলছে—অনুগ্রহ করে কিছুক্ষণ পর চেষ্টা করুন।'
            : 'Maintenance is currently in progress. Please try again shortly.'
        );
        return;
      }

      setPendingQuestion(clean);
      setIsGeneratingSketch(true);
      setTutorError(null);
      setInlineFeedback(null);
      setHasStartedClassroom(true);
      setActiveTab('video');

      try {
        const sharedCacheId = !hasContext ? await computeSharedCacheId(clean, language) : null;

        // 2. Global Firestore Shared Curriculum Cache = 0 Gemini API calls across ALL students!
        if (sharedCacheId) {
          const cloudCached = await getSharedLessonCache(sharedCacheId, clean, language);
          if (cloudCached) {
            setSketchLesson(cloudCached);
            setSavedLessons((prev) =>
              [
                cloudCached,
                ...prev.filter((item) => normalizeQuestionForCache(item.question) !== normalized),
              ].slice(0, 24)
            );
            if (cloudCached.noteBullets.length > 0) setAiNoteBullets(cloudCached.noteBullets);
            if (cloudCached.formulas.length > 0) setAiFormulas(cloudCached.formulas);
            if (cloudCached.flashcards.length > 0) setAiFlashcards(cloudCached.flashcards);
            void consumeQuotaAndLog('live_sketch', clean, true);
            return;
          }
        }

        // 3. Enforce guest (1 max -> login required) and signed-in daily limit (default 5/day, admin-editable) BEFORE Gemini API call
        if (!user && effectiveDailyUsed >= effectiveDailyLimit) {
          setLoginPromptOpen(true);
          setIsGeneratingSketch(false);
          setPendingQuestion(null);
          setHasStartedClassroom(false);
          setInlineFeedback(
            language === 'bn'
              ? `অতিথি হিসেবে তোমার ১টি ফ্রি লেসন ব্যবহার শেষ। প্রতিদিন ${settings.defaultDailyLimit > 0 ? settings.defaultDailyLimit : 'আনলিমিটেড'}টি ফ্রি লেসন পেতে Google দিয়ে লগইন করো!`
              : `Your 1 free guest lesson has been used. Sign in with Google to unlock ${settings.defaultDailyLimit > 0 ? `${settings.defaultDailyLimit} free lessons/day` : 'unlimited lessons'}!`
          );
          return;
        }
        if (!isAdmin && effectiveDailyLimit > 0 && effectiveDailyUsed >= effectiveDailyLimit) {
          throw new Error(
            language === 'bn'
              ? `আজকের নতুন লেসন লিমিট (${effectiveDailyLimit}টি) শেষ। তবে জনপ্রিয় ও সংরক্ষিত লেসন আনলিমিটেড দেখতে পারবে!`
              : `Daily limit (${effectiveDailyLimit} new lessons) reached. Built-in & cached lessons stay unlimited!`
          );
        }

        const headers = await buildAuthHeaders();
        const res = await fetch('/api/generate-live-sketch', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            prompt: clean,
            language,
            studyContext,
          }),
        });
        const data = (await res.json()) as Record<string, unknown> & {
          error?: string;
          cached?: boolean;
          retryAfterSec?: number;
          resetAt?: number;
        };
        if (!res.ok) {
          if (res.status === 429 && (data.resetAt || data.retryAfterSec)) {
            const target = data.resetAt ?? Date.now() + (data.retryAfterSec ?? 30) * 1000;
            setCooldownUntil(target);
            setNowTick(Date.now());
          }
          throw new Error(data.error || 'Could not generate lesson.');
        }

        const isCacheHit = Boolean(data.cached);
        const quotaRes = await consumeQuotaAndLog('live_sketch', clean, isCacheHit);
        if (!quotaRes.allowed) {
          setInlineFeedback(quotaRes.reason || 'Daily limit reached.');
        }

        const sanitized = sanitizeLiveSketchLesson(data, clean, language);
        setSketchLesson(sanitized);
        setSavedLessons((prev) =>
          [
            sanitized,
            ...prev.filter((item) => normalizeQuestionForCache(item.question) !== normalized),
          ].slice(0, 24)
        );
        void saveLessonMeta({
          id: sanitized.id,
          title: sanitized.title || clean,
          subjectTag: sanitized.subjectTag || 'General',
          language,
          summary: sanitized.summary || '',
          stepCount: sanitized.steps.length,
        });
        if (sharedCacheId) {
          void saveSharedLessonCache(sharedCacheId, sanitized);
        }
        if (sanitized.noteBullets.length > 0) setAiNoteBullets(sanitized.noteBullets);
        if (sanitized.formulas.length > 0) setAiFormulas(sanitized.formulas);
        if (sanitized.flashcards.length > 0) setAiFlashcards(sanitized.flashcards);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Failed to generate lesson.';
        setTutorError(message);
        setInlineFeedback(message);
      } finally {
        setIsGeneratingSketch(false);
        setPendingQuestion(null);
        void refreshQuotaSnapshot();
      }
    },
    [
      user,
      effectiveDailyLimit,
      effectiveDailyUsed,
      settings.defaultDailyLimit,
      language,
      studyContext,
      allLibraryLessons,
      settings.maintenanceMode,
      settings.safeFilterEnabled,
      isAdmin,
      buildAuthHeaders,
      consumeQuotaAndLog,
      saveLessonMeta,
      refreshQuotaSnapshot,
    ]
  );

  const handleUserCommand = useCallback(
    (rawText: string) => {
      const clean = rawText.trim();
      if (!clean) return;
      const intent = parseVoiceCommand(clean);

      if (intent.kind === 'set_language' && intent.language) {
        setLanguage(intent.language);
        return;
      }
      if (intent.kind === 'set_view' && intent.view) {
        setActiveTab(intent.view);
        return;
      }
      if (intent.kind === 'switch_model' && intent.modelId) {
        selectLesson(intent.modelId);
      }

      void generateLiveSketch(clean);
    },
    [selectLesson, generateLiveSketch]
  );

  const finishListeningAndSubmit = useCallback(() => {
    listeningActiveRef.current = false;
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    setIsListening(false);
    const fullText = voiceDraftRef.current.trim();
    voiceFinalRef.current = '';
    voiceDraftRef.current = '';
    setVoiceDraft('');
    if (fullText) {
      setQuickInput('');
      handleUserCommand(fullText);
    }
  }, [handleUserCommand]);

  const cancelListening = useCallback(() => {
    listeningActiveRef.current = false;
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    setIsListening(false);
    voiceFinalRef.current = '';
    voiceDraftRef.current = '';
    setVoiceDraft('');
  }, []);

  const startContinuousSession = useCallback(() => {
    const SpeechCtor = getSpeechConstructor();
    if (!SpeechCtor || !listeningActiveRef.current) return;

    try {
      const recognition = new SpeechCtor();
      recognition.lang = language === 'bn' ? 'bn-BD' : 'en-US';
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        const startIdx = typeof event.resultIndex === 'number' ? event.resultIndex : 0;
        let interimText = '';
        for (let i = startIdx; i < event.results.length; i += 1) {
          const result = event.results[i];
          const chunk = result?.[0]?.transcript?.trim() ?? '';
          if (!chunk) continue;
          if (result.isFinal) {
            voiceFinalRef.current = `${voiceFinalRef.current} ${chunk}`.trim();
          } else {
            interimText = `${interimText} ${chunk}`.trim();
          }
        }
        const combined = `${voiceFinalRef.current} ${interimText}`.trim();
        voiceDraftRef.current = combined;
        setVoiceDraft(combined);
      };

      recognition.onerror = (evt) => {
        const code = evt?.error ?? '';
        if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') {
          listeningActiveRef.current = false;
          setIsListening(false);
          setInlineFeedback(
            language === 'bn'
              ? 'মাইক্রোফোন অনুমতি পাওয়া যায়নি। ব্রাউজার সেটিংস থেকে মাইক্রোফোন চালু করুন।'
              : 'Microphone permission denied. Please allow microphone access.'
          );
        }
      };

      recognition.onend = () => {
        if (listeningActiveRef.current) {
          window.setTimeout(() => {
            if (listeningActiveRef.current) startContinuousSession();
          }, 180);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      listeningActiveRef.current = false;
      setIsListening(false);
    }
  }, [language]);

  const toggleVoiceListen = () => {
    unlockAudioPlayback();
    if (!voiceSupported) {
      setTutorOpen(true);
      return;
    }
    if (isListening) {
      finishListeningAndSubmit();
      return;
    }
    voiceFinalRef.current = '';
    voiceDraftRef.current = '';
    setVoiceDraft('');
    setInlineFeedback(null);
    listeningActiveRef.current = true;
    setIsListening(true);
    startContinuousSession();
  };

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickInput.trim() || isGeneratingSketch) return;
    unlockAudioPlayback();
    handleUserCommand(quickInput);
    setQuickInput('');
  };

  const handleAddCustomNote = (title: string, content: string) => {
    const next: CustomSavedNote = {
      id: `note-${Date.now()}`,
      title,
      content,
      topicId: modelId,
      createdAt: new Date().toLocaleDateString(language === 'bn' ? 'bn-BD' : 'en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }),
    };
    setSavedNotes((prev) => [next, ...prev]);
  };

  const handleDeleteCustomNote = (id: string) => {
    setSavedNotes((prev) => prev.filter((n) => n.id !== id));
  };

  const navItems: {
    id: WorkspaceTab;
    en: string;
    bn: string;
    icon: typeof Sparkles;
  }[] = [
    { id: 'video', en: 'Classroom', bn: 'ক্লাসরুম', icon: Sparkles },
    { id: 'whiteboard', en: 'Whiteboard', bn: 'হোয়াইটবোর্ড', icon: PenTool },
    { id: 'notes', en: 'Notes & Quiz', bn: 'নোট ও কুইজ', icon: BookOpen },
    { id: 'dashboard', en: 'Dashboard', bn: 'ড্যাশবোর্ড', icon: LayoutDashboard },
    ...(isAdmin ? [{ id: 'admin' as WorkspaceTab, en: 'Admin', bn: 'অ্যাডমিন', icon: Shield }] : []),
  ];

  const announcement = language === 'bn' ? settings.announcementBn : settings.announcementEn;
  const todayAiUsed = Math.max(effectiveDailyUsed, quotaSnapshot?.used ?? 0);
  const totalStudiedCount = Math.max(profile?.totalLessons ?? 0, todayAiUsed);
  const cooldownSecLeft =
    cooldownUntil && cooldownUntil > nowTick ? Math.max(1, Math.ceil((cooldownUntil - nowTick) / 1000)) : 0;

  const quickTopics = useMemo(() => {
    const adminTopics = curatedTopics
      .filter((c) => c.featured && c.language === language)
      .map((c) => c.title);
    const defaults =
      language === 'bn'
        ? [
            'রকেট কীভাবে উড়ে?',
            'পরমাণুর গঠন (বোর মডেল)',
            'স্যাটেলাইট কীভাবে চলে?',
            'বৃষ্টি কীভাবে হয়?',
            'বিদ্যুৎ কীভাবে তৈরি হয়?',
            'হৃৎপিণ্ড কীভাবে কাজ করে?',
            'নিউটনের গতির সূত্র কী?',
          ]
        : [
            'How do rockets launch?',
            'How do satellites orbit?',
            'How does rain form?',
            'How is electricity made?',
            'How does photosynthesis work?',
          ];
    return [
      ...adminTopics,
      ...defaults.filter((d) => !adminTopics.some((a) => a.toLowerCase() === d.toLowerCase())),
    ].slice(0, 7);
  }, [curatedTopics, language]);

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-[var(--paper-bg)] text-[var(--ink)]">
      {/* Optional Admin Announcement Bar */}
      {announcement && (
        <div className="bg-gradient-to-r from-[#0F4C81] via-[#1D4ED8] to-[#0D9488] px-4 py-1.5 text-center text-xs font-medium text-white">
          <span className="inline-flex items-center gap-1.5">
            <Megaphone className="h-3.5 w-3.5" />
            {announcement}
          </span>
        </div>
      )}

      {/* Flagship Frosted Glass Navigation Header */}
      <header className="sticky top-0 z-40 border-b border-[var(--border-hairline)] bg-[var(--paper-bg)]/80 backdrop-blur-xl supports-[backdrop-filter]:bg-[var(--paper-bg)]/72">
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[1px] bg-gradient-to-r from-transparent via-sky-500/35 to-transparent"
          aria-hidden="true"
        />
        <div className="mx-auto flex h-[68px] max-w-[1400px] items-center justify-between gap-4 px-4 sm:px-6">
          {/* Left: Bespoke Vector Brand Lockup */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('video');
              setHasStartedClassroom(false);
            }}
            className="flex shrink-0 items-center whitespace-nowrap rounded-xl py-1 pr-2 transition-transform hover:scale-[1.015] active:scale-[0.99]"
            aria-label="RESTART AI"
          >
            <BrandLogo size="md" showSubtitle />
          </button>

          {/* Center: Refined Glass Pill Navigation Track */}
          <nav
            className="hidden md:flex items-center gap-1 rounded-full border border-[var(--border-hairline)] bg-[var(--surface)]/75 p-1 text-[13px] font-semibold shadow-[0_6px_20px_-14px_rgba(15,23,42,0.35)] backdrop-blur-md"
            aria-label="Primary navigation"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative rounded-full px-4 py-1.5 transition-all whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-gradient-to-r from-blue-600/15 to-emerald-500/15 text-[var(--crimson)] shadow-[inset_0_0_0_1px_rgba(56,189,248,0.28)] dark:from-sky-500/20 dark:to-emerald-500/15 dark:text-sky-300'
                      : 'text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]/75 hover:text-[var(--ink)]'
                  }`}
                >
                  {language === 'bn' ? item.bn : item.en}
                </button>
              );
            })}
          </nav>

          {/* Right: Tutor Chat Icon, বাং/EN Pill, Dark/Light Theme Toggle, Minimal Account */}
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setTutorOpen(true)}
              aria-label={language === 'bn' ? 'এআই টিউটর' : 'AI Tutor'}
              title={language === 'bn' ? 'এআই টিউটর চ্যাট' : 'AI Tutor Chat'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--surface)]/90 text-[var(--ink-muted)] shadow-xs hover:border-[var(--crimson-border)] hover:bg-[var(--surface-muted)] hover:text-[var(--crimson)] transition-all"
            >
              <MessageSquare className="h-4 w-4" />
            </button>

            <div className="flex items-center rounded-xl border border-[var(--border-hairline)] bg-[var(--surface)]/90 p-0.5 text-xs font-bold shadow-xs">
              <button
                type="button"
                onClick={() => setLanguage('bn')}
                className={`rounded-[9px] px-2.5 py-1 transition-all ${
                  language === 'bn'
                    ? 'bg-gradient-to-r from-blue-600 to-teal-500 text-white shadow-xs'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                বাং
              </button>
              <button
                type="button"
                onClick={() => setLanguage('en')}
                className={`rounded-[9px] px-2.5 py-1 transition-all ${
                  language === 'en'
                    ? 'bg-gradient-to-r from-blue-600 to-teal-500 text-white shadow-xs'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                EN
              </button>
            </div>

            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              aria-label="Toggle color theme"
              title={theme === 'light' ? 'Dark Mode' : 'Light Mode'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-hairline)] bg-[var(--surface)]/90 text-[var(--ink-muted)] shadow-xs hover:border-[var(--crimson-border)] hover:bg-[var(--surface-muted)] hover:text-[var(--crimson)] transition-all"
            >
              {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>

            {user ? (
              <div className="flex items-center gap-2">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('admin')}
                    className={`hidden sm:inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold shadow-xs transition-all whitespace-nowrap ${
                      activeTab === 'admin'
                        ? 'border-blue-500/40 bg-gradient-to-r from-blue-600 to-teal-500 text-white shadow-blue-600/25'
                        : 'border-[var(--crimson-border)] bg-[var(--crimson-soft)] text-[var(--crimson)] hover:bg-gradient-to-r hover:from-blue-600 hover:to-teal-500 hover:border-transparent hover:text-white'
                    }`}
                  >
                    <Shield className="h-3.5 w-3.5" />
                    <span>{language === 'bn' ? 'অ্যাডমিন প্যানেল' : 'Admin'}</span>
                  </button>
                )}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setAccountMenuOpen((o) => !o)}
                  className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--ink)] text-xs font-bold text-[var(--paper-bg)]"
                  aria-label="Account menu"
                >
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={profile?.displayName || 'User'}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    (profile?.displayName || 'S').charAt(0).toUpperCase()
                  )}
                </button>
                {accountMenuOpen && (
                  <div className="absolute right-0 mt-2 w-60 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface)] p-2 shadow-xl">
                    <div className="border-b border-[var(--border-hairline)] px-3 py-2">
                      <p className="truncate text-sm font-bold text-[var(--ink)]">{profile?.displayName}</p>
                      <p className="truncate font-mono text-[10px] text-[var(--ink-muted)]">{user.email}</p>
                      <p className="mt-1.5 font-mono text-[11px] font-semibold text-[var(--crimson)] tabular-nums">
                        {language === 'bn'
                          ? `সম্পন্ন লেসন: ${totalStudiedCount}টি`
                          : `Studied lessons: ${totalStudiedCount}`}
                      </p>
                      <p className="mt-0.5 text-[10.5px] text-[var(--ink-muted)] tabular-nums">
                        {(quotaSnapshot?.dailyLimit ?? (effectiveDailyLimit > 0 ? effectiveDailyLimit : null))
                          ? language === 'bn'
                            ? `আজ: ${todayAiUsed}/${quotaSnapshot?.dailyLimit ?? effectiveDailyLimit} · প্রতি মিনিটে ${quotaSnapshot?.aiBurstLimit ?? 24}টি`
                            : `Today: ${todayAiUsed}/${quotaSnapshot?.dailyLimit ?? effectiveDailyLimit} · ${quotaSnapshot?.aiBurstLimit ?? 24}/min`
                          : language === 'bn'
                            ? `আজ: ${todayAiUsed}টি (আনলিমিটেড · ${quotaSnapshot?.aiBurstLimit ?? 24}/মিনিট)`
                            : `Today: ${todayAiUsed} (Unlimited · ${quotaSnapshot?.aiBurstLimit ?? 24}/min)`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('dashboard');
                        setAccountMenuOpen(false);
                      }}
                      className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-muted)]"
                    >
                      <LayoutDashboard className="h-3.5 w-3.5" />
                      {language === 'bn' ? 'স্টুডেন্ট ড্যাশবোর্ড' : 'Dashboard'}
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('admin');
                          setAccountMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-[var(--crimson)] hover:bg-[var(--crimson-soft)]"
                      >
                        <Shield className="h-3.5 w-3.5" />
                        {language === 'bn' ? 'অ্যাডমিন প্যানেল' : 'Admin Console'}
                      </button>
                    )}
                    <div className="px-2 py-1">
                      <PWAInstallButton language={language} variant="sidebar" />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void logout();
                        setAccountMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-[var(--crimson)] hover:bg-[var(--crimson-soft)]"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      {language === 'bn' ? 'লগআউট' : 'Sign Out'}
                    </button>
                  </div>
                )}
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                disabled={signingIn}
                className="hidden sm:inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[var(--ink)] px-3 text-xs font-semibold text-[var(--paper-bg)] hover:opacity-90 whitespace-nowrap disabled:opacity-60"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>{language === 'bn' ? 'সাইন ইন' : 'Sign in'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile Compact Horizontal Tab Strip (Exact ref-r27ai-mobile.png pattern) */}
        <nav
          className="flex md:hidden items-center justify-between gap-2.5 overflow-x-auto border-t border-[var(--border-hairline)] px-3 text-[11.5px] font-semibold"
          aria-label="Mobile navigation"
        >
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative py-2.5 whitespace-nowrap shrink-0 transition-colors ${
                  active ? 'text-[var(--crimson)]' : 'text-[var(--ink-muted)]'
                }`}
              >
                {language === 'bn' ? item.bn : item.en}
                {active && (
                  <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[var(--crimson)]" />
                )}
              </button>
            );
          })}
          {!user && (
            <button
              type="button"
              onClick={() => void handleGoogleSignIn()}
              disabled={signingIn}
              className="py-2.5 whitespace-nowrap shrink-0 font-bold text-[var(--ink)]"
            >
              {language === 'bn' ? 'সাইন ইন' : 'Sign in'}
            </button>
          )}
        </nav>
      </header>

      {/* Main Ruled Notebook Paper Workspace */}
      <main className="notebook-backdrop flex-1 px-4 pt-5 pb-6 sm:px-6">
        <div className="mx-auto max-w-[1400px] space-y-4">
          {/* Signature Rounded Prompt Bar + Quiet Popular Inline Links (Matching r27ai.pages.dev) */}
          {(activeTab === 'video' || activeTab === 'whiteboard') && (
            <section className="space-y-2.5">
              <form
                onSubmit={handleQuickSubmit}
                className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 rounded-2xl sm:rounded-full border border-[var(--border-strong)]/80 bg-[var(--surface)]/95 px-3 py-2 shadow-[0_18px_44px_-22px_rgba(29,78,216,0.28)] dark:shadow-[0_22px_54px_-24px_rgba(2,6,23,0.92),inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-md hover:border-[var(--crimson-border)] focus-within:border-sky-400/70 focus-within:ring-4 focus-within:ring-blue-500/12 transition-all"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-600/15 to-emerald-500/15 text-[var(--crimson)] ring-1 ring-blue-500/20">
                  <Sparkles className="h-4 w-4" />
                </span>
                <input
                  type="text"
                  value={isListening ? voiceDraft : quickInput}
                  onChange={(e) => setQuickInput(e.target.value)}
                  readOnly={isListening}
                  placeholder={
                    isListening
                      ? language === 'bn'
                        ? 'শুনছি... কথা শেষে সম্পন্ন চাপুন'
                        : 'Listening... click Done when finished'
                      : language === 'bn'
                        ? 'যেকোনো প্রশ্ন লিখুন বা বলুন — যেমন: স্যাটেলাইট কীভাবে চলে?'
                        : 'Ask or speak any topic — e.g. How do satellites orbit?'
                  }
                  className="min-w-[180px] flex-1 bg-transparent py-1.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-faint)] focus:outline-none"
                />

                <div className="flex shrink-0 items-center gap-2">
                  {isListening ? (
                    <>
                      <button
                        type="button"
                        onClick={cancelListening}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-hairline)] bg-[var(--surface-muted)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                        aria-label="Cancel voice input"
                      >
                        <X className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={finishListeningAndSubmit}
                        className="mic-pulse inline-flex h-9 items-center gap-1.5 rounded-full bg-gradient-to-r from-rose-600 to-red-500 px-4 text-xs font-semibold text-white shadow-sm whitespace-nowrap"
                      >
                        <Check className="h-4 w-4" />
                        <span>{language === 'bn' ? 'সম্পন্ন' : 'Done'}</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={toggleVoiceListen}
                        aria-label="Start voice listening"
                        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--caption-bg)] px-3.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--crimson-border)] whitespace-nowrap transition-colors"
                      >
                        <Mic className="h-3.5 w-3.5 text-[var(--crimson)]" />
                        <span>{language === 'bn' ? 'বলুন' : 'Speak'}</span>
                      </button>
                      <button
                        type="submit"
                        disabled={!quickInput.trim() || isGeneratingSketch}
                        className="inline-flex h-9 items-center gap-1.5 rounded-full bg-gradient-to-r from-blue-600 to-teal-500 px-4 text-xs font-semibold text-white shadow-sm shadow-blue-600/25 hover:from-blue-500 hover:to-teal-400 disabled:opacity-45 whitespace-nowrap transition-all"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        <span>{language === 'bn' ? 'এঁকে বোঝাও' : 'Draw & Explain'}</span>
                      </button>
                    </>
                  )}
                </div>
              </form>

              {/* Quiet Unboxed Popular Topic Links + Subtle Live Usage / Reset Status */}
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-2 text-xs text-[var(--ink-muted)]">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                  <span className="font-semibold text-[var(--ink-faint)]">
                    {language === 'bn' ? 'জনপ্রিয়:' : 'Popular:'}
                  </span>
                  {quickTopics.map((topic, idx) => (
                    <span key={topic} className="inline-flex items-center gap-2">
                      {idx > 0 && <span aria-hidden="true" className="text-[var(--ink-faint)]">·</span>}
                      <button
                        type="button"
                        onClick={() => {
                          unlockAudioPlayback();
                          void generateLiveSketch(topic);
                        }}
                        className="hover:text-[var(--crimson)] hover:underline underline-offset-4 transition-colors"
                      >
                        {topic}
                      </button>
                    </span>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => (!user ? setLoginPromptOpen(true) : setActiveTab('dashboard'))}
                  className={`shrink-0 font-mono text-[11px] font-semibold transition-colors hover:underline underline-offset-4 tabular-nums ${
                    cooldownSecLeft > 0 || (!user && effectiveDailyUsed >= effectiveDailyLimit)
                      ? 'text-[var(--crimson)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {cooldownSecLeft > 0
                    ? language === 'bn'
                      ? `অপেক্ষা: ${cooldownSecLeft}সে · রিসেট দেখুন →`
                      : `Wait ${cooldownSecLeft}s · Reset & Quota →`
                    : !user
                      ? language === 'bn'
                        ? `ফ্রি ট্রায়াল: ${effectiveDailyUsed}/${effectiveDailyLimit} · লগইনে ${settings.defaultDailyLimit > 0 ? `${settings.defaultDailyLimit}টি/দিন` : 'আনলিমিটেড'} →`
                        : `Guest Trial: ${effectiveDailyUsed}/${effectiveDailyLimit} · Sign in for ${settings.defaultDailyLimit > 0 ? `${settings.defaultDailyLimit}/day` : 'unlimited'} →`
                      : effectiveDailyLimit > 0
                        ? language === 'bn'
                          ? `ব্যবহার: ${todayAiUsed}/${effectiveDailyLimit} · রিসেট →`
                          : `Used: ${todayAiUsed}/${effectiveDailyLimit} · Reset →`
                        : language === 'bn'
                          ? `ব্যবহার: ${todayAiUsed}টি (আনলিমিটেড) →`
                          : `Used: ${todayAiUsed} (Unlimited) →`}
                </button>
              </div>
            </section>
          )}

          {(inlineFeedback || cooldownSecLeft > 0) && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--caption-border)] bg-[var(--caption-bg)] px-4 py-2.5 text-sm text-[var(--caption-ink)]">
              <span className="tabular-nums">
                {cooldownSecLeft > 0
                  ? language === 'bn'
                    ? `মিনিটের AI লিমিট পূর্ণ হয়েছে — ${cooldownSecLeft} সেকেন্ড পর আবার নতুন প্রশ্ন করতে পারবে।`
                    : `Minute AI limit reached — you can ask again in ${cooldownSecLeft}s.`
                  : inlineFeedback}
              </span>
              <button
                type="button"
                onClick={() => {
                  setInlineFeedback(null);
                  setCooldownUntil(null);
                }}
                className="text-[var(--ink-muted)] hover:text-[var(--ink)]"
                aria-label="Dismiss"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          <ErrorBoundary>
            {/* PRIMARY: Normal Start Screen OR Active 2D Classroom Canvas */}
            {activeTab === 'video' && (
              hasStartedClassroom ? (
                <LiveSketchWindow
                  lesson={sketchLesson}
                  language={language}
                  theme={theme}
                  isGenerating={isGeneratingSketch}
                  pendingQuestion={pendingQuestion}
                  voiceModeSetting={settings.voiceMode}
                  savedLessonIds={savedLessonIds}
                  onDeleteLesson={handleDeleteLesson}
                  onClearHistory={handleClearHistory}
                  onLanguageChange={setLanguage}
                  onOpenNotes={() => setActiveTab('notes')}
                  onBackHome={() => setHasStartedClassroom(false)}
                  sampleLessons={allLibraryLessons}
                  onGenerateSample={(s) => {
                    unlockAudioPlayback();
                    setSketchLesson(s);
                    setInlineFeedback(null);
                    void consumeQuotaAndLog('live_sketch', s.question, true);
                  }}
                />
              ) : (
                <section className="overflow-hidden rounded-[22px] border border-[var(--border-hairline)] bg-[var(--surface)] shadow-[0_28px_72px_-32px_rgba(15,23,42,0.24)] dark:shadow-[0_32px_86px_-30px_rgba(2,6,23,0.95),inset_0_1px_0_rgba(255,255,255,0.05)]">
                  <div className="grid grid-cols-1 lg:grid-cols-2">
                    {/* Left: Luminous Academic Drafting Grid Pane */}
                    <div className="academic-grid relative flex min-h-[380px] sm:min-h-[450px] lg:min-h-[500px] flex-col items-center justify-center border-b border-[var(--border-hairline)] px-6 py-12 text-center lg:border-r lg:border-b-0">
                      <div
                        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_0%,rgba(56,189,248,0.12),transparent_62%)]"
                        aria-hidden="true"
                      />
                      <div className="relative z-10 flex flex-col items-center">
                        <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-blue-500/25 bg-gradient-to-br from-blue-600/18 via-sky-500/12 to-emerald-500/18 text-blue-600 dark:text-sky-300 shadow-[0_12px_28px_-12px_rgba(29,78,216,0.45),inset_0_1px_0_rgba(255,255,255,0.3)]">
                          <PenTool className="h-7 w-7" />
                        </div>
                        <h1 className="mt-6 font-display text-[28px] font-extrabold tracking-[-0.03em] text-[var(--ink)] sm:text-[34px] leading-[1.16]">
                          {language === 'bn' ? 'যেকোনো প্রশ্ন লিখুন বা বলুন' : 'Type or speak any question'}
                        </h1>
                        <p className="mt-3 max-w-md text-[14.5px] leading-relaxed text-[var(--ink-muted)]">
                          {language === 'bn'
                            ? 'আগে থেকে কোনো উত্তর লোড থাকবে না—উপরের বক্সে আপনার প্রশ্ন দিলেই AI সাথে সাথে বড় ২ডি বোর্ডে এঁকে ও ভয়েসসহ বোঝাবে।'
                            : 'No lesson runs until you ask—enter any question above and RESTART AI will sketch and explain it step by step on the 2D board.'}
                        </p>
                        <div className="mt-7 grid w-full max-w-md grid-cols-3 gap-2.5 text-center">
                          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface)]/80 px-2.5 py-3 shadow-xs backdrop-blur-xs">
                            <PenTool className="mx-auto h-4 w-4 text-blue-600 dark:text-sky-400" />
                            <p className="mt-1.5 text-[11.5px] font-bold text-[var(--ink)]">
                              {language === 'bn' ? 'লাইভ ২ডি বোর্ড' : 'Live 2D Board'}
                            </p>
                          </div>
                          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface)]/80 px-2.5 py-3 shadow-xs backdrop-blur-xs">
                            <Sparkles className="mx-auto h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                            <p className="mt-1.5 text-[11.5px] font-bold text-[var(--ink)]">
                              {language === 'bn' ? 'ধাপে ধাপে চিত্র' : 'Step Diagrams'}
                            </p>
                          </div>
                          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface)]/80 px-2.5 py-3 shadow-xs backdrop-blur-xs">
                            <Volume2 className="mx-auto h-4 w-4 text-teal-600 dark:text-teal-400" />
                            <p className="mt-1.5 text-[11.5px] font-bold text-[var(--ink)]">
                              {language === 'bn' ? 'বাংলা ভয়েস' : 'Clear Voice'}
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Right: Deep Navy-Indigo to Teal Studio Launchpad with Vector Sketch Preview */}
                    <div className="relative overflow-hidden flex min-h-[340px] sm:min-h-[450px] lg:min-h-[500px] flex-col items-center justify-center bg-gradient-to-br from-[#081226] via-[#0E1E3C] to-[#08242C] px-6 py-12 text-center text-[#F1F5F9]">
                      <div
                        className="pointer-events-none absolute -top-20 -right-20 h-72 w-72 rounded-full bg-sky-500/22 blur-3xl"
                        aria-hidden="true"
                      />
                      <div
                        className="pointer-events-none absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-emerald-500/18 blur-3xl"
                        aria-hidden="true"
                      />
                      {/* Faint precision dot mesh */}
                      <div
                        className="pointer-events-none absolute inset-0 opacity-[0.14]"
                        style={{
                          backgroundImage: 'radial-gradient(rgba(148,163,184,0.85) 1px, transparent 1px)',
                          backgroundSize: '20px 20px',
                        }}
                        aria-hidden="true"
                      />

                      <div className="relative z-10 flex w-full max-w-md flex-col items-center">
                        {/* Stylized Mini 2D Sketch Preview Frame */}
                        <div className="w-full max-w-[290px] overflow-hidden rounded-2xl border border-white/12 bg-[#060F20]/75 p-3 shadow-[0_20px_48px_-20px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-md">
                          <div className="mb-2 flex items-center justify-between px-1">
                            <div className="flex items-center gap-1.5">
                              <span className="h-2 w-2 rounded-full bg-sky-400/80" />
                              <span className="h-2 w-2 rounded-full bg-emerald-400/80" />
                              <span className="h-2 w-2 rounded-full bg-white/25" />
                            </div>
                            <span className="font-mono text-[9.5px] font-medium text-sky-300/80">
                              F = ma · E = mc²
                            </span>
                          </div>
                          <svg viewBox="0 0 260 92" className="h-[88px] w-full" fill="none" aria-hidden="true">
                            {/* Subtle orbit ellipse */}
                            <ellipse
                              cx="130"
                              cy="46"
                              rx="78"
                              ry="24"
                              transform="rotate(-14 130 46)"
                              stroke="url(#heroOrbitGrad)"
                              strokeWidth="1.8"
                              strokeDasharray="4 3"
                            />
                            <ellipse
                              cx="130"
                              cy="46"
                              rx="78"
                              ry="24"
                              transform="rotate(14 130 46)"
                              stroke="url(#heroOrbitGrad2)"
                              strokeWidth="1.8"
                            />
                            {/* Core atom/nucleus */}
                            <circle cx="130" cy="46" r="10" fill="url(#heroCoreGrad)" />
                            <circle cx="130" cy="46" r="17" stroke="rgba(56,189,248,0.28)" strokeWidth="1" />
                            {/* Orbiting nodes */}
                            <circle cx="62" cy="60" r="4" fill="#34D399" />
                            <circle cx="198" cy="30" r="4" fill="#38BDF8" />
                            {/* Clean vector arrows */}
                            <path d="M22 72H52" stroke="rgba(148,163,184,0.45)" strokeWidth="1.4" strokeLinecap="round" />
                            <path d="M22 64H42" stroke="rgba(56,189,248,0.5)" strokeWidth="1.4" strokeLinecap="round" />
                            <path d="M210 72H238" stroke="rgba(52,211,153,0.55)" strokeWidth="1.4" strokeLinecap="round" />
                            <defs>
                              <linearGradient id="heroOrbitGrad" x1="50" y1="46" x2="210" y2="46" gradientUnits="userSpaceOnUse">
                                <stop stopColor="#38BDF8" stopOpacity="0.9" />
                                <stop offset="1" stopColor="#34D399" stopOpacity="0.7" />
                              </linearGradient>
                              <linearGradient id="heroOrbitGrad2" x1="50" y1="46" x2="210" y2="46" gradientUnits="userSpaceOnUse">
                                <stop stopColor="#1D4ED8" stopOpacity="0.7" />
                                <stop offset="1" stopColor="#38BDF8" stopOpacity="0.95" />
                              </linearGradient>
                              <radialGradient id="heroCoreGrad" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(127 43) scale(13)">
                                <stop stopColor="#E0F2FE" />
                                <stop offset="0.55" stopColor="#38BDF8" />
                                <stop offset="1" stopColor="#1D4ED8" />
                              </radialGradient>
                            </defs>
                          </svg>
                        </div>

                        <h2 className="mt-5 font-display text-xl font-extrabold tracking-tight text-white">
                          {language === 'bn' ? '২ডি স্টুডিও প্রস্তুত' : '2D Studio Ready'}
                        </h2>
                        <p className="mt-1.5 max-w-xs text-[12.5px] leading-relaxed text-slate-300">
                          {language === 'bn'
                            ? 'প্রশ্ন করার পর এখানেই বড় ২ডি বোর্ড ও ধাপে ধাপে ব্যাখ্যা চালু হবে—চাইলে নিচের তৈরি লেসনও খুলতে পারেন।'
                            : 'Your full 2D classroom board opens right after you ask—or launch a ready-made lesson below.'}
                        </p>

                        <div className="mt-5 flex max-w-sm flex-wrap items-center justify-center gap-2">
                          {allLibraryLessons.slice(0, 4).map((item) => {
                            const canDelete = !builtInLessonIds.has(item.id);
                            return (
                              <span
                                key={item.id}
                                className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/[0.07] px-3 py-1.5 text-xs font-medium text-slate-100 backdrop-blur-xs transition-all hover:border-emerald-400/55 hover:bg-white/[0.13] hover:shadow-[0_6px_20px_-8px_rgba(16,185,129,0.45)]"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    unlockAudioPlayback();
                                    setSketchLesson(item);
                                    setHasStartedClassroom(true);
                                    setInlineFeedback(null);
                                    void consumeQuotaAndLog('live_sketch', item.question, true);
                                  }}
                                  className="inline-flex items-center gap-1.5 hover:text-white"
                                >
                                  <Play className="h-3 w-3 fill-current text-emerald-300" />
                                  <span>{item.question}</span>
                                </button>
                                {canDelete && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDeleteLesson(item.id);
                                    }}
                                    aria-label={language === 'bn' ? `মুছুন: ${item.question}` : `Delete ${item.question}`}
                                    className="ml-0.5 rounded p-0.5 text-slate-400 hover:bg-white/15 hover:text-rose-300"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              )
            )}

            {/* WHITEBOARD */}
            {activeTab === 'whiteboard' && (
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-bold text-[var(--ink)]">
                    {language === 'bn' ? 'ইন্টারেক্টিভ হোয়াইটবোর্ড' : 'Interactive Whiteboard'}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      unlockAudioPlayback();
                      setSpeechEnabled((v) => !v);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      speechEnabled
                        ? 'border-emerald-600/25 bg-[var(--sage-soft)] text-[var(--sage)]'
                        : 'border-[var(--border-hairline)] bg-[var(--surface)] text-[var(--ink-muted)]'
                    }`}
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    {language === 'bn' ? 'টিউটর ভয়েস' : 'Voice'}
                  </button>
                </div>
                <div className="h-[640px] overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--board-bg)] shadow-sm">
                  <WhiteboardCanvas
                    language={language}
                    commands={activeBoardCommands}
                    onTriggerAutoDraw={() => {
                      void callTutorApi(
                        language === 'bn'
                          ? `${lesson.title.bn} ধাপে ধাপে বোর্ডে এঁকে বোঝাও।`
                          : `Draw and explain ${lesson.title.en} step by step on the board.`
                      );
                    }}
                    onAskAboutBoard={(dataUrl) => {
                      void callTutorApi(
                        language === 'bn'
                          ? 'আমার বোর্ডের ছবিটি দেখে সহজভাবে ব্যাখ্যা করো।'
                          : 'Look at my whiteboard sketch and explain it clearly.',
                        dataUrl
                      );
                    }}
                  />
                </div>
              </section>
            )}

            {/* NOTES */}
            {activeTab === 'notes' && (
              <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-5 shadow-sm">
                <NotesQuizPanel
                  lesson={lesson}
                  language={language}
                  customNotes={savedNotes}
                  aiNoteBullets={aiNoteBullets}
                  aiFormulas={aiFormulas}
                  aiFlashcards={aiFlashcards}
                  onAddNote={handleAddCustomNote}
                  onDeleteNote={handleDeleteCustomNote}
                />
              </section>
            )}

            {/* STUDENT DASHBOARD */}
            {activeTab === 'dashboard' && (
              <StudentDashboard
                language={language}
                cachedCount={allLibraryLessons.length}
                onOpenTopic={(topic) => void generateLiveSketch(topic)}
                onOpenAdmin={() => setActiveTab('admin')}
                onSignIn={() => void handleGoogleSignIn()}
              />
            )}

            {/* ADMIN CONSOLE */}
            {activeTab === 'admin' && <AdminDashboard language={language} />}
          </ErrorBoundary>
        </div>
      </main>

      <SiteFooter
        language={language}
        isAdmin={isAdmin}
        isSignedIn={Boolean(user)}
        onSignIn={() => void handleGoogleSignIn()}
        onNavigate={(tab) => {
          setActiveTab(tab);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />

      <OfflineBanner language={language} />

      <TutorDrawer
        open={tutorOpen}
        language={language}
        messages={messages}
        isThinking={isThinking}
        errorText={tutorError}
        speechEnabled={speechEnabled}
        studyContext={studyContext}
        onStudyContextChange={setStudyContext}
        onClose={() => setTutorOpen(false)}
        onSubmitPrompt={(prompt) => void callTutorApi(prompt)}
        onToggleSpeech={() => setSpeechEnabled((v) => !v)}
      />

      {loginPromptOpen && !user && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#040914]/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={language === 'bn' ? 'সাইন ইন প্রয়োজন' : 'Sign in required'}
        >
          <div className="relative w-full max-w-md overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] p-6 text-center shadow-[0_32px_80px_-24px_rgba(2,6,23,0.75)]">
            <button
              type="button"
              onClick={() => setLoginPromptOpen(false)}
              className="absolute right-3.5 top-3.5 rounded-lg p-1.5 text-[var(--ink-faint)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] transition-colors"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="mx-auto flex justify-center">
              <BrandLogo size="md" />
            </div>
            <h3 className="mt-5 font-display text-xl font-extrabold tracking-tight text-[var(--ink)]">
              {language === 'bn' ? 'এগিয়ে যেতে লগইন করো' : 'Sign in to continue'}
            </h3>
            <p className="mt-2.5 text-sm leading-relaxed text-[var(--ink-muted)]">
              {language === 'bn'
                ? `অতিথি হিসেবে সর্বোচ্চ ১টি নতুন AI লেসন ফ্রি পাওয়া যায়। Google দিয়ে সাইন ইন করলে প্রতিদিন ${settings.defaultDailyLimit > 0 ? `${settings.defaultDailyLimit}টি ফ্রি AI লেসন` : 'আনলিমিটেড AI লেসন'} ও ক্লাউড সেভ সুবিধা পাবে!`
                : `Guests get 1 free new AI lesson. Sign in with Google to unlock ${settings.defaultDailyLimit > 0 ? `${settings.defaultDailyLimit} free AI lessons every day` : 'unlimited AI lessons'} plus cloud-saved notes & history!`}
            </p>
            <button
              type="button"
              onClick={async () => {
                await handleGoogleSignIn();
                setLoginPromptOpen(false);
              }}
              disabled={signingIn}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-teal-500 px-5 py-3 text-sm font-bold text-white shadow-md shadow-blue-600/25 hover:from-blue-500 hover:to-teal-400 disabled:opacity-60 transition-all"
            >
              <LogIn className="h-4 w-4" />
              <span>{language === 'bn' ? 'Google দিয়ে সাইন ইন করো' : 'Continue with Google'}</span>
            </button>
            <p className="mt-3 text-xs text-[var(--ink-faint)]">
              {language === 'bn'
                ? 'জনপ্রিয় ও তৈরি লেসনগুলো লগইন ছাড়াই আনলিমিটেড দেখা যাবে।'
                : 'Built-in & cached lessons remain free without signing in.'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <RestartAppShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
