import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Grid3X3,
  Lightbulb,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { LiveSketchLesson } from '../types/liveSketch';
import type { Language } from '../types/studio';
import {
  getSharedAudioElement,
  getSharedPreviewElement,
  sanitizeSpeechText,
  unlockAudioPlayback,
} from '../utils/audioPlayer';
import {
  autoSeparateOverlappingFrames,
  computeStepTimeline,
  formatLessonMarkdown,
  getActiveCaptionBeat,
  getCumulativeStaticStrokes,
  resolveLessonLabelCollisions,
} from '../utils/liveSketchLogic';
import { FormulaMath, MathInline } from './MathText';
import { RichDiagramStage } from './RichDiagramStage';
import { TeacherSlideView } from './TeacherSlideView';
import { decideStepVisual } from '../utils/visualRouter';
import {
  drawGraphPaperBackground,
  drawPenNib,
  drawPrimitive,
  easeOutCubic,
  fitSketchTransform,
  type SketchBoardTheme,
} from '../utils/canvasSketchDraw';

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5] as const;
const VOICE_STORAGE_KEY = 'restart_ai_tts_voice';

type TtsVoiceId = 'Kore' | 'Puck' | 'Charon' | 'Zephyr' | 'Fenrir';

interface VoiceOption {
  id: TtsVoiceId;
  bnName: string;
  enName: string;
  bnDesc: string;
  enDesc: string;
  sampleBn: string;
  sampleEn: string;
}

const VOICE_OPTIONS: VoiceOption[] = [
  {
    id: 'Kore',
    bnName: 'তানিয়া (নারী)',
    enName: 'Tania (Female)',
    bnDesc: 'উষ্ণ ও স্পষ্ট শিক্ষক কণ্ঠ',
    enDesc: 'Warm, clear teacher voice',
    sampleBn: 'হ্যালো! আমি তানিয়া। চলো আজকের বিষয়টি সহজভাবে বুঝি।',
    sampleEn: 'Hello! I am Tania. Let us understand this topic step by step.',
  },
  {
    id: 'Zephyr',
    bnName: 'মায়া (নারী)',
    enName: 'Maya (Female)',
    bnDesc: 'উজ্জ্বল ও প্রাণবন্ত কণ্ঠ',
    enDesc: 'Bright, crisp narrator',
    sampleBn: 'হ্যালো! আমি মায়া। প্রতিটি ধাপ পরিষ্কারভাবে এঁকে দেখাচ্ছি।',
    sampleEn: 'Hi! I am Maya. Let me walk you through every diagram clearly.',
  },
  {
    id: 'Puck',
    bnName: 'আরিফ (পুরুষ)',
    enName: 'Arif (Male)',
    bnDesc: 'বন্ধুত্বপূর্ণ ও সহজবোধ্য',
    enDesc: 'Friendly, engaging tutor',
    sampleBn: 'স্বাগতম! আমি আরিফ। একদম সহজ উদাহরণ দিয়ে শুরু করি।',
    sampleEn: 'Welcome! I am Arif. Let us start with a simple everyday example.',
  },
  {
    id: 'Charon',
    bnName: 'রাফি (পুরুষ)',
    enName: 'Rafi (Male)',
    bnDesc: 'গম্ভীর ও ধীরস্থির কণ্ঠ',
    enDesc: 'Calm, deep educator',
    sampleBn: 'নমস্কার ও সালাম! আমি রাফি। মনোযোগ দিয়ে প্রতিটি ধাপ লক্ষ্য করো।',
    sampleEn: 'Hello! I am Rafi. Follow each step calmly and clearly.',
  },
  {
    id: 'Fenrir',
    bnName: 'সাকিব (পুরুষ)',
    enName: 'Sakib (Male)',
    bnDesc: 'দৃঢ় ও আত্মবিশ্বাসী কণ্ঠ',
    enDesc: 'Confident, clear speaker',
    sampleBn: 'আমি সাকিব। চলো বিজ্ঞান ও গণিতের মূল সূত্রটি জেনে নিই।',
    sampleEn: 'I am Sakib. Let us master the core principle together.',
  },
];

function readSavedVoice(): TtsVoiceId {
  try {
    const raw = localStorage.getItem(VOICE_STORAGE_KEY);
    if (VOICE_OPTIONS.some((v) => v.id === raw)) return raw as TtsVoiceId;
  } catch {
    // ignore
  }
  return 'Kore';
}

interface LiveSketchWindowProps {
  lesson: LiveSketchLesson;
  language: Language;
  isGenerating: boolean;
  pendingQuestion?: string | null;
  voiceModeSetting?: 'hd' | 'standard' | 'disabled';
  savedLessonIds?: string[];
  onDeleteLesson?: (lessonId: string) => void;
  onClearHistory?: () => void;
  onLanguageChange: (lang: Language) => void;
  onGenerateSample?: (sample: LiveSketchLesson) => void;
  sampleLessons: LiveSketchLesson[];
  theme?: 'light' | 'dark';
  onOpenNotes?: () => void;
  onBackHome?: () => void;
}

interface CachedAudioClip {
  url: string;
  provider: 'gemini' | 'standard';
  voice: TtsVoiceId;
  geminiQuotaLimited: boolean;
}

function base64ToObjectUrl(base64: string, mimeType = 'audio/mpeg'): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
}

function formatTimecode(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function pickBrowserVoice(lang: Language): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  if (lang === 'bn') {
    return (
      voices.find((v) => v.lang.toLowerCase() === 'bn-bd') ||
      voices.find((v) => v.lang.toLowerCase().startsWith('bn')) ||
      voices.find((v) => /bengali|bangla/i.test(v.name)) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('hi')) ||
      null
    );
  }
  return (
    voices.find((v) => v.lang.toLowerCase().startsWith('en-us')) ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
    null
  );
}

export function LiveSketchWindow({
  lesson,
  language,
  isGenerating,
  pendingQuestion = null,
  voiceModeSetting = 'hd',
  savedLessonIds = [],
  onDeleteLesson,
  onClearHistory,
  onLanguageChange: _onLanguageChange,
  onGenerateSample,
  sampleLessons,
  theme = 'light',
  onOpenNotes,
  onBackHome,
}: LiveSketchWindowProps) {
  const safeLesson = useMemo<LiveSketchLesson>(() => {
    const isCurated =
      lesson.id === 'satellite-bn' ||
      lesson.id === 'rocket-bn' ||
      lesson.id === 'water-cycle-bn' ||
      lesson.id === 'photosynthesis-en';
    const separated = isCurated ? lesson.steps : autoSeparateOverlappingFrames(lesson.steps);
    return { ...lesson, steps: resolveLessonLabelCollisions(separated) };
  }, [lesson]);

  const [stepIndex, setStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [playbackSpeed, setPlaybackSpeed] = useState<(typeof SPEED_OPTIONS)[number]>(1);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [canvasZoom, setCanvasZoom] = useState(1);
  const [showGrid, setShowGrid] = useState(true);
  const [stepTotalMs, setStepTotalMs] = useState(7000);
  const [clockSec, setClockSec] = useState(0);
  const [boardTheme, setBoardTheme] = useState<SketchBoardTheme>(theme);
  const [showDetailsDrawer, setShowDetailsDrawer] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [isCanvasExpanded, setIsCanvasExpanded] = useState(false);

  useEffect(() => {
    setBoardTheme(theme);
  }, [theme]);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [selectedVoice, setSelectedVoice] = useState<TtsVoiceId>(readSavedVoice);
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false);
  const [previewingVoice, setPreviewingVoice] = useState<TtsVoiceId | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<'idle' | 'loading' | 'speaking' | 'blocked'>('idle');
  const [voiceProvider, setVoiceProvider] = useState<'gemini' | 'standard' | 'browser' | null>(null);
  const [geminiQuotaLimited, setGeminiQuotaLimited] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(getSharedAudioElement());
  const previewAudioRef = useRef<HTMLAudioElement | null>(getSharedPreviewElement());
  const voiceMenuRef = useRef<HTMLDivElement | null>(null);
  const audioCacheRef = useRef<Map<string, CachedAudioClip>>(new Map());
  const activeAudioKeyRef = useRef<string>('');
  const pendingFetchRef = useRef<Map<string, Promise<CachedAudioClip | null>>>(new Map());
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const playbackSpeedRef = useRef(playbackSpeed);
  playbackSpeedRef.current = playbackSpeed;

  const safeStepIndex = Math.max(0, Math.min(safeLesson.steps.length - 1, stepIndex));
  const currentStep = safeLesson.steps[safeStepIndex];
  const fullStepNarration = useMemo(() => currentStep.captionBeats.join(' '), [currentStep]);
  const spokenStepNarration = useMemo(
    () => sanitizeSpeechText(fullStepNarration, safeLesson.language),
    [fullStepNarration, safeLesson.language]
  );

  const stepDurationsMs = useMemo(
    () =>
      safeLesson.steps.map((s) => {
        const tl = computeStepTimeline(s);
        return s.durationSec ? Math.max(tl.totalDrawMs + 900, s.durationSec * 1000) : tl.totalDurationMs;
      }),
    [safeLesson.steps]
  );
  const totalLessonMs = useMemo(() => stepDurationsMs.reduce((acc, d) => acc + d, 0), [stepDurationsMs]);
  const lessonElapsedBeforeStepMs = useMemo(
    () => stepDurationsMs.slice(0, safeStepIndex).reduce((acc, d) => acc + d, 0),
    [stepDurationsMs, safeStepIndex]
  );

  const timeline = useMemo(() => computeStepTimeline(currentStep), [currentStep]);
  const stepVisual = useMemo(
    () => decideStepVisual(safeLesson, currentStep, safeStepIndex),
    [safeLesson, currentStep, safeStepIndex]
  );
  const staticStrokes = useMemo(
    () => getCumulativeStaticStrokes(safeLesson, safeStepIndex),
    [safeLesson, safeStepIndex]
  );

  const effectiveDurationMs = Math.max(
    timeline.totalDrawMs + 500,
    stepTotalMs || stepDurationsMs[safeStepIndex] || 7000
  );

  const globalPlayheadRatio = useMemo(() => {
    const curStepProgress = Math.max(0, Math.min(1, elapsedMs / Math.max(1, effectiveDurationMs)));
    const curMs = lessonElapsedBeforeStepMs + curStepProgress * (stepDurationsMs[safeStepIndex] ?? 7000);
    return Math.max(0, Math.min(1, curMs / Math.max(1, totalLessonMs)));
  }, [elapsedMs, effectiveDurationMs, lessonElapsedBeforeStepMs, stepDurationsMs, safeStepIndex, totalLessonMs]);

  const globalCurrentMs = Math.round(globalPlayheadRatio * totalLessonMs);

  const activeCaption = useMemo(() => {
    const ratio = Math.max(0, Math.min(1, elapsedMs / Math.max(1, effectiveDurationMs)));
    return getActiveCaptionBeat(timeline, ratio * timeline.totalDurationMs);
  }, [timeline, elapsedMs, effectiveDurationMs]);

  const stepProgress = useMemo(
    () => Math.max(0, Math.min(1, elapsedMs / Math.max(1, effectiveDurationMs))),
    [elapsedMs, effectiveDurationMs]
  );

  const markdownText = useMemo(() => formatLessonMarkdown(safeLesson), [safeLesson]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.getVoices();
    const onVoices = () => window.speechSynthesis.getVoices();
    window.speechSynthesis.onvoiceschanged = onVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackSpeed;
    }
  }, [playbackSpeed]);

  useEffect(() => {
    if (!voiceMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (voiceMenuRef.current && !voiceMenuRef.current.contains(e.target as Node)) {
        setVoiceMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [voiceMenuOpen]);

  const fetchTtsClip = useCallback(
    async (text: string, lang: Language, voice: TtsVoiceId): Promise<CachedAudioClip | null> => {
      if (voiceModeSetting === 'disabled') return null;
      const clean = text.trim();
      if (!clean) return null;
      const preferStandard = voiceModeSetting === 'standard';
      const cacheKey = `${lang}:${voice}:${preferStandard ? 'std' : 'hd'}:${clean}`;
      const cached = audioCacheRef.current.get(cacheKey);
      if (cached) return cached;

      const inflight = pendingFetchRef.current.get(cacheKey);
      if (inflight) return inflight;

      const promise = (async () => {
        const controller = new AbortController();
        // Generous timeout so Gemini 3.8 studio TTS completes clearly without falling back prematurely
        const timeoutId = window.setTimeout(() => controller.abort(), 16000);
        try {
          const res = await fetch('/api/tts-speech', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({ text: clean, language: lang, voice, preferStandard }),
          });
          if (!res.ok) return null;
          const data = (await res.json()) as {
            audioBase64?: string | null;
            mimeType?: string | null;
            provider?: 'gemini' | 'standard' | 'none';
            voice?: TtsVoiceId;
            geminiQuotaLimited?: boolean;
          };
          setGeminiQuotaLimited(Boolean(data.geminiQuotaLimited));
          if (!data.audioBase64) return null;
          const url = base64ToObjectUrl(data.audioBase64, data.mimeType || 'audio/wav');
          const clip: CachedAudioClip = {
            url,
            provider: data.provider === 'gemini' ? 'gemini' : 'standard',
            voice: data.voice || voice,
            geminiQuotaLimited: Boolean(data.geminiQuotaLimited),
          };
          audioCacheRef.current.set(cacheKey, clip);
          return clip;
        } catch {
          return null;
        } finally {
          window.clearTimeout(timeoutId);
          pendingFetchRef.current.delete(cacheKey);
        }
      })();

      pendingFetchRef.current.set(cacheKey, promise);
      return promise;
    },
    [voiceModeSetting]
  );

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      previewAudioRef.current.currentTime = 0;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setPreviewingVoice(null);
    setVoiceStatus('idle');
  }, []);

  const handleSelectVoice = useCallback(
    (voiceId: TtsVoiceId) => {
      unlockAudioPlayback();
      setSelectedVoice(voiceId);
      try {
        localStorage.setItem(VOICE_STORAGE_KEY, voiceId);
      } catch {
        // ignore
      }
      stopAudio();
      activeAudioKeyRef.current = '';
      if (!voiceEnabled) setVoiceEnabled(true);
      setVoiceMenuOpen(false);
    },
    [stopAudio, voiceEnabled]
  );

  const handlePreviewVoice = useCallback(
    async (opt: VoiceOption) => {
      unlockAudioPlayback();
      stopAudio();
      setPreviewingVoice(opt.id);
      const sample = language === 'bn' ? opt.sampleBn : opt.sampleEn;
      const clip = await fetchTtsClip(sample, language, opt.id);
      if (!clip) {
        setPreviewingVoice(null);
        return;
      }
      if (!previewAudioRef.current) previewAudioRef.current = getSharedPreviewElement() ?? new Audio();
      const el = previewAudioRef.current;
      el.src = clip.url;
      el.playbackRate = 1;
      el.onended = () => setPreviewingVoice(null);
      el.onerror = () => setPreviewingVoice(null);
      try {
        await el.play();
      } catch {
        setPreviewingVoice(null);
      }
    },
    [fetchTtsClip, language, stopAudio]
  );

  useEffect(() => {
    stopAudio();
    activeAudioKeyRef.current = '';
    setStepIndex(0);
    setElapsedMs(0);
    const firstStep = safeLesson.steps[0];
    const firstDur = firstStep?.durationSec
      ? Math.max(computeStepTimeline(firstStep).totalDrawMs + 900, firstStep.durationSec * 1000)
      : computeStepTimeline(firstStep).totalDurationMs;
    setStepTotalMs(firstDur);
    setIsPlaying(true);
    lastFrameRef.current = null;
  }, [safeLesson.id, safeLesson.steps, stopAudio]);

  useEffect(() => {
    const cache = audioCacheRef.current;
    return () => {
      stopAudio();
      cache.forEach((clip) => URL.revokeObjectURL(clip.url));
      cache.clear();
    };
  }, [stopAudio]);

  // Synchronized non-blocking Bengali/English voiceover
  useEffect(() => {
    if (!voiceEnabled || voiceModeSetting === 'disabled' || !isPlaying || isGenerating) {
      if (audioRef.current && !audioRef.current.paused) audioRef.current.pause();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
      if (!voiceEnabled || voiceModeSetting === 'disabled') setVoiceStatus('idle');
      return;
    }

    const key = `${safeLesson.id}:${safeStepIndex}:${selectedVoice}:${voiceModeSetting}:${spokenStepNarration}`;
    if (activeAudioKeyRef.current === key && audioRef.current?.src && audioRef.current.paused) {
      audioRef.current.playbackRate = playbackSpeedRef.current;
      audioRef.current
        .play()
        .then(() => setVoiceStatus('speaking'))
        .catch((err: unknown) => {
          const isAbort = err instanceof Error && err.name === 'AbortError';
          if (!isAbort) setVoiceStatus('blocked');
        });
      return;
    }

    let cancelled = false;
    activeAudioKeyRef.current = key;
    const baseDur = stepDurationsMs[safeStepIndex] ?? timeline.totalDurationMs;
    setStepTotalMs(baseDur);
    setVoiceStatus('loading');

    const debounceTimer = window.setTimeout(() => {
      void (async () => {
        const clip = await fetchTtsClip(spokenStepNarration, safeLesson.language, selectedVoice);
        if (cancelled) return;

        if (clip) {
          setVoiceProvider(clip.provider);
          if (!audioRef.current) audioRef.current = getSharedAudioElement() ?? new Audio();
          const el = audioRef.current;
          el.src = clip.url;
          el.playbackRate = playbackSpeedRef.current;
          el.onloadedmetadata = () => {
            if (!cancelled && Number.isFinite(el.duration) && el.duration > 0.8) {
              setStepTotalMs(Math.max(timeline.totalDrawMs + 600, Math.round(el.duration * 1000) + 450));
            }
          };
          el.onended = () => {
            if (!cancelled) setVoiceStatus('idle');
          };
          try {
            await el.play();
            if (!cancelled) setVoiceStatus('speaking');
          } catch (err: unknown) {
            const isAbort = err instanceof Error && err.name === 'AbortError';
            if (!cancelled && !isAbort) setVoiceStatus('blocked');
          }
          return;
        }

        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          try {
            window.speechSynthesis.cancel();
            const u = new SpeechSynthesisUtterance(spokenStepNarration);
            u.lang = safeLesson.language === 'bn' ? 'bn-BD' : 'en-US';
            const picked = pickBrowserVoice(safeLesson.language);
            if (picked) u.voice = picked;
            u.rate = Math.max(0.75, Math.min(1.5, playbackSpeedRef.current * 0.96));
            u.onend = () => {
              if (!cancelled) setVoiceStatus('idle');
            };
            u.onerror = () => {
              if (!cancelled) setVoiceStatus('idle');
            };
            window.speechSynthesis.speak(u);
            setVoiceProvider('browser');
            setVoiceStatus('speaking');
          } catch {
            setVoiceStatus('idle');
          }
        } else {
          setVoiceStatus('idle');
        }
      })();
    }, 35);

    return () => {
      cancelled = true;
      window.clearTimeout(debounceTimer);
    };
  }, [
    voiceEnabled,
    voiceModeSetting,
    isPlaying,
    isGenerating,
    safeLesson.id,
    safeLesson.language,
    safeStepIndex,
    selectedVoice,
    spokenStepNarration,
    stepDurationsMs,
    timeline.totalDrawMs,
    timeline.totalDurationMs,
    fetchTtsClip,
  ]);

  // Eager background prefetch of upcoming steps so voice never pauses between steps
  useEffect(() => {
    if (!voiceEnabled || voiceModeSetting === 'disabled' || isGenerating) return;
    const upcoming = [safeStepIndex + 1, safeStepIndex + 2]
      .map((i) => safeLesson.steps[i])
      .filter(Boolean);
    if (upcoming.length === 0) return;
    const timer = window.setTimeout(() => {
      upcoming.forEach((stepObj) => {
        const spoken = sanitizeSpeechText(stepObj.captionBeats.join(' '), safeLesson.language);
        if (spoken) void fetchTtsClip(spoken, safeLesson.language, selectedVoice);
      });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [voiceEnabled, voiceModeSetting, isGenerating, safeLesson.steps, safeLesson.language, safeStepIndex, selectedVoice, fetchTtsClip]);

  // ZERO-DEADLOCK auto-advance animation loop
  useEffect(() => {
    if (isGenerating) {
      lastFrameRef.current = null;
      return;
    }

    const tick = (now: number) => {
      if (lastFrameRef.current === null) lastFrameRef.current = now;
      const rawDt = Math.min(80, now - lastFrameRef.current);
      lastFrameRef.current = now;
      const dt = rawDt * playbackSpeedRef.current;

      setClockSec((prev) => prev + rawDt / 1000);

      if (isPlaying) {
        const audio = audioRef.current;
        const audioActive =
          voiceEnabled &&
          voiceModeSetting !== 'disabled' &&
          audio &&
          !audio.paused &&
          !audio.ended &&
          Number.isFinite(audio.duration) &&
          audio.duration > 0.8 &&
          activeAudioKeyRef.current ===
            `${safeLesson.id}:${safeStepIndex}:${selectedVoice}:${voiceModeSetting}:${spokenStepNarration}`;

        setElapsedMs((prev) => {
          const next = audioActive && audio ? Math.round(audio.currentTime * 1000) : prev + dt;
          // Never clip the end of spoken narration mid-word
          if (audioActive && audio && !audio.ended && next < Math.round(audio.duration * 1000) + 220) {
            return Math.min(next, Math.max(0, effectiveDurationMs - 10));
          }
          if (next >= effectiveDurationMs) {
            if (safeStepIndex < safeLesson.steps.length - 1) {
              activeAudioKeyRef.current = '';
              setStepIndex((s) => Math.min(safeLesson.steps.length - 1, s + 1));
              lastFrameRef.current = null;
              return 0;
            }
            setIsPlaying(false);
            if (recorderRef.current && recorderRef.current.state === 'recording') {
              recorderRef.current.stop();
            }
            return effectiveDurationMs;
          }
          return next;
        });
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      lastFrameRef.current = null;
    };
  }, [
    isPlaying,
    isGenerating,
    voiceEnabled,
    voiceModeSetting,
    effectiveDurationMs,
    safeStepIndex,
    selectedVoice,
    safeLesson.id,
    safeLesson.steps.length,
    spokenStepNarration,
  ]);

  const paintCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);

    if (showGrid) {
      drawGraphPaperBackground(ctx, rect.width, rect.height, boardTheme);
    } else {
      ctx.fillStyle = boardTheme === 'dark' ? '#161412' : '#FDFBF6';
      ctx.fillRect(0, 0, rect.width, rect.height);
    }

    if (isGenerating) {
      ctx.restore();
      return;
    }

    const { scale, offsetX, offsetY } = fitSketchTransform(rect.width, rect.height);
    const zoomedScale = scale * canvasZoom;
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    ctx.save();
    ctx.translate(cx + (offsetX - cx) * canvasZoom, cy + (offsetY - cy) * canvasZoom);
    ctx.scale(zoomedScale, zoomedScale);

    for (const p of staticStrokes) {
      drawPrimitive(ctx, p, 1, clockSec, boardTheme);
    }

    const drawWindowMs = Math.max(timeline.totalDrawMs, effectiveDurationMs * 0.78);
    const drawRatio = drawWindowMs / Math.max(1, timeline.totalDrawMs);

    let activeNib: { p: (typeof timeline.entries)[number]['primitive']; prog: number } | null = null;
    for (const entry of timeline.entries) {
      const scaledStart = entry.startMs * drawRatio;
      const scaledEnd = entry.endMs * drawRatio;
      if (elapsedMs < scaledStart) continue;
      const raw = (elapsedMs - scaledStart) / Math.max(1, scaledEnd - scaledStart);
      const prog = raw >= 1 ? 1 : easeOutCubic(raw);
      drawPrimitive(ctx, entry.primitive, prog, clockSec, boardTheme);
      if (raw > 0 && raw < 1 && entry.primitive.kind !== 'label') {
        activeNib = { p: entry.primitive, prog };
      }
    }

    if (activeNib && isPlaying) {
      drawPenNib(ctx, activeNib.p, activeNib.prog);
    }

    ctx.restore();

    if (isExporting && activeCaption) {
      const boxH = 44;
      const pad = 12;
      ctx.fillStyle = boardTheme === 'dark' ? '#24201b' : '#f5ebd6';
      ctx.strokeStyle = boardTheme === 'dark' ? 'rgba(255,248,235,0.16)' : 'rgba(180,134,37,0.4)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(pad, rect.height - boxH - pad, rect.width - pad * 2, boxH, 10);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = boardTheme === 'dark' ? '#f5f2eb' : '#1c1917';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = '600 13px "Hind Siliguri", "Plus Jakarta Sans", sans-serif';
      ctx.fillText(activeCaption, pad + 14, rect.height - boxH / 2 - pad, rect.width - pad * 2 - 28);
    }

    ctx.restore();
  }, [
    staticStrokes,
    timeline.entries,
    timeline.totalDrawMs,
    effectiveDurationMs,
    elapsedMs,
    isPlaying,
    isExporting,
    activeCaption,
    clockSec,
    boardTheme,
    canvasZoom,
    showGrid,
    isGenerating,
  ]);

  useEffect(() => {
    paintCanvas();
  }, [paintCanvas]);

  useEffect(() => {
    const onResize = () => paintCanvas();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [paintCanvas]);

  useEffect(() => {
    const id = requestAnimationFrame(() => paintCanvas());
    return () => cancelAnimationFrame(id);
  }, [isCanvasExpanded, paintCanvas]);

  const jumpToStep = useCallback(
    (nextIdx: number, startMs = 0) => {
      unlockAudioPlayback();
      stopAudio();
      activeAudioKeyRef.current = '';
      const clamped = Math.max(0, Math.min(safeLesson.steps.length - 1, nextIdx));
      setStepIndex(clamped);
      setElapsedMs(startMs);
      setStepTotalMs(stepDurationsMs[clamped] ?? computeStepTimeline(safeLesson.steps[clamped]).totalDurationMs);
      setIsPlaying(true);
      lastFrameRef.current = null;
    },
    [stopAudio, safeLesson.steps, stepDurationsMs]
  );

  const handleScrubTimeline = (ratio: number) => {
    const targetMs = Math.max(0, Math.min(totalLessonMs, ratio * totalLessonMs));
    let acc = 0;
    for (let i = 0; i < stepDurationsMs.length; i++) {
      const seg = stepDurationsMs[i];
      if (targetMs <= acc + seg || i === stepDurationsMs.length - 1) {
        jumpToStep(i, Math.max(0, targetMs - acc));
        return;
      }
      acc += seg;
    }
  };

  const handleRestart = () => jumpToStep(0, 0);

  const handleTogglePlay = () => {
    unlockAudioPlayback();
    if (!isPlaying && safeStepIndex === safeLesson.steps.length - 1 && elapsedMs >= effectiveDurationMs - 60) {
      handleRestart();
      return;
    }
    setIsPlaying((p) => {
      if (p) {
        audioRef.current?.pause();
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
      } else if (voiceEnabled && voiceStatus === 'blocked' && audioRef.current?.src) {
        audioRef.current
          .play()
          .then(() => setVoiceStatus('speaking'))
          .catch(() => {});
      }
      return !p;
    });
  };

  const handleUnblockAudio = () => {
    unlockAudioPlayback();
    if (!voiceEnabled) setVoiceEnabled(true);
    if (audioRef.current?.src) {
      audioRef.current
        .play()
        .then(() => setVoiceStatus('speaking'))
        .catch(() => {});
    } else {
      activeAudioKeyRef.current = '';
      setVoiceStatus('loading');
    }
  };

  const handleExportVideo = () => {
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === 'undefined' || !('captureStream' in canvas)) return;
    if (isExporting && recorderRef.current) {
      recorderRef.current.stop();
      return;
    }
    try {
      const stream = canvas.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      recordedChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) recordedChunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeLesson.id || 'restart-ai'}.webm`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        setIsExporting(false);
      };
      recorderRef.current = recorder;
      setIsExporting(true);
      handleRestart();
      recorder.start();
    } catch {
      setIsExporting(false);
    }
  };

  const activeVoiceOption = VOICE_OPTIONS.find((v) => v.id === selectedVoice) ?? VOICE_OPTIONS[0];

  const voiceBadgeLabel = (() => {
    if (!voiceEnabled) return language === 'bn' ? 'কণ্ঠ বন্ধ' : 'Muted';
    if (voiceStatus === 'blocked') return language === 'bn' ? 'ট্যাপ করুন' : 'Tap audio';
    if (voiceStatus === 'loading') return language === 'bn' ? 'কণ্ঠ তৈরি হচ্ছে...' : 'Loading...';
    if (voiceProvider === 'gemini') {
      return language === 'bn' ? `${activeVoiceOption.bnName.split(' ')[0]} · HD` : `${activeVoiceOption.enName.split(' ')[0]} · HD`;
    }
    return language === 'bn' ? activeVoiceOption.bnName.split(' ')[0] : activeVoiceOption.enName.split(' ')[0];
  })();

  const voiceTitle = geminiQuotaLimited
    ? language === 'bn'
      ? 'HD স্টুডিও ভয়েস সাময়িকভাবে ব্যস্ত — পরিষ্কার স্ট্যান্ডার্ড কণ্ঠ চালু আছে।'
      : 'HD studio voice temporarily busy — standard clear voice active.'
    : language === 'bn'
      ? 'কণ্ঠ চালু/বন্ধ করুন'
      : 'Toggle narration voice';

  const handleDownloadDiagramPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeLesson.id || 'restart-lesson'}-diagram.png`;
    a.click();
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Main r27ai-style Classroom Card */}
      <div className="overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface)] shadow-sm">
        {/* Top Lesson Title & Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            {onBackHome && (
              <button
                type="button"
                onClick={() => {
                  stopAudio();
                  onBackHome();
                }}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface)] px-2.5 text-xs font-semibold text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] whitespace-nowrap transition-colors"
                title={language === 'bn' ? 'হোম স্ক্রিনে ফিরে যাও' : 'Back to home'}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{language === 'bn' ? 'হোম' : 'Home'}</span>
              </button>
            )}
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--caption-bg)] px-2.5 py-1 text-xs font-semibold text-[var(--crimson)]">
              <Sparkles className="h-3.5 w-3.5" />
              <span>
                {isGenerating
                  ? language === 'bn'
                    ? 'প্রস্তুত হচ্ছে'
                    : 'Creating'
                  : stepVisual.mode === 'slide'
                    ? language === 'bn'
                      ? 'লেকচার স্লাইড'
                      : 'Lecture Slide'
                    : stepVisual.mode === 'rich_diagram'
                      ? language === 'bn'
                        ? 'বাস্তব চিত্র'
                        : 'Illustration'
                      : language === 'bn'
                        ? '২ডি ক্লাসরুম'
                        : '2D Board'}
              </span>
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-base sm:text-lg font-bold text-[var(--ink)]">
                {isGenerating
                  ? pendingQuestion?.trim() || 'Creating your lesson...'
                  : safeLesson.title}
              </h1>
              <p className="truncate text-xs text-[var(--ink-muted)]">
                {isGenerating
                  ? 'RESTART AI · Preparing your lesson...'
                  : `${safeLesson.subjectTag} · ${currentStep.stepTitle}`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={handleRestart}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-muted)] whitespace-nowrap transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{language === 'bn' ? 'আবার আঁকো' : 'Replay'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowCaptions((v) => !v)}
              aria-label="Toggle captions"
              className={`inline-flex h-8.5 items-center justify-center rounded-lg border px-2.5 font-mono text-xs font-bold transition-colors whitespace-nowrap ${
                showCaptions
                  ? 'border-[var(--crimson-border)] bg-[var(--crimson-soft)] text-[var(--crimson)]'
                  : 'border-[var(--border-hairline)] bg-[var(--surface)] text-[var(--ink-muted)]'
              }`}
            >
              CC
            </button>

            {/* Split Voice Toggle + Multi-Voice Selector Dropdown */}
            <div ref={voiceMenuRef} className="relative flex items-center">
              <button
                type="button"
                title={voiceTitle}
                onClick={() => {
                  unlockAudioPlayback();
                  if (voiceStatus === 'blocked') {
                    handleUnblockAudio();
                    return;
                  }
                  setVoiceEnabled((v) => {
                    const next = !v;
                    if (!next) stopAudio();
                    else activeAudioKeyRef.current = '';
                    return next;
                  });
                }}
                className={`inline-flex h-8.5 items-center gap-1.5 rounded-l-lg border border-r-0 px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                  !voiceEnabled
                    ? 'border-[var(--border-hairline)] bg-[var(--surface)] text-[var(--ink-muted)]'
                    : voiceStatus === 'blocked'
                      ? 'border-blue-500/40 bg-gradient-to-r from-blue-600 to-teal-500 text-white'
                      : 'border-emerald-600/25 bg-[var(--sage-soft)] text-[var(--sage)]'
                }`}
              >
                {voiceEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                <span>{voiceBadgeLabel}</span>
              </button>
              <button
                type="button"
                aria-label={language === 'bn' ? 'কণ্ঠ পরিবর্তন করুন' : 'Choose voice'}
                title={language === 'bn' ? 'কণ্ঠ পরিবর্তন করুন' : 'Choose voice'}
                onClick={() => setVoiceMenuOpen((o) => !o)}
                className={`inline-flex h-8.5 items-center justify-center rounded-r-lg border px-2 text-xs font-semibold transition-colors ${
                  !voiceEnabled
                    ? 'border-[var(--border-hairline)] bg-[var(--surface)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]'
                    : voiceStatus === 'blocked'
                      ? 'border-blue-500/40 bg-gradient-to-r from-blue-600 to-teal-500 text-white'
                      : 'border-emerald-600/25 bg-[var(--sage-soft)] text-[var(--sage)] hover:opacity-85'
                }`}
              >
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${voiceMenuOpen ? 'rotate-180' : ''}`} />
              </button>

              {voiceMenuOpen && (
                <div className="absolute right-0 top-10 z-30 w-72 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface)] p-2 shadow-xl">
                  <div className="border-b border-[var(--border-hairline)] px-2.5 py-2">
                    <p className="text-xs font-bold text-[var(--ink)]">
                      {language === 'bn' ? 'শিক্ষকের কণ্ঠ নির্বাচন করুন' : 'Choose Teacher Voice'}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                      {language === 'bn'
                        ? 'HD স্পষ্ট বাংলা ও ইংরেজি স্টুডিও ভয়েস'
                        : 'Clear HD studio voices for Bengali & English'}
                    </p>
                  </div>
                  <div className="mt-1 space-y-1">
                    {VOICE_OPTIONS.map((opt) => {
                      const active = opt.id === selectedVoice;
                      const isPreviewing = previewingVoice === opt.id;
                      return (
                        <div
                          key={opt.id}
                          className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 transition-colors ${
                            active
                              ? 'border-[var(--crimson-border)] bg-[var(--crimson-soft)]'
                              : 'border-transparent hover:bg-[var(--surface-muted)]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleSelectVoice(opt.id)}
                            className="flex min-w-0 flex-1 items-start gap-2 text-left"
                          >
                            <span
                              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                active
                                  ? 'border-blue-500/40 bg-gradient-to-br from-blue-600 to-teal-500 text-white'
                                  : 'border-[var(--border-strong)]'
                              }`}
                            >
                              {active && <Check className="h-2.5 w-2.5" />}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-bold text-[var(--ink)]">
                                {language === 'bn' ? opt.bnName : opt.enName}
                              </p>
                              <p className="truncate text-[10.5px] text-[var(--ink-muted)]">
                                {language === 'bn' ? opt.bnDesc : opt.enDesc}
                              </p>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handlePreviewVoice(opt)}
                            className="shrink-0 rounded-md border border-[var(--border-hairline)] bg-[var(--surface)] px-2 py-1 text-[10px] font-semibold text-[var(--ink)] hover:border-[var(--crimson-border)] hover:text-[var(--crimson)]"
                          >
                            {isPreviewing
                              ? language === 'bn'
                                ? 'চলছে...'
                                : 'Playing'
                              : language === 'bn'
                                ? 'শুনুন'
                                : 'Test'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowDetailsDrawer((v) => !v)}
              className={`inline-flex h-8.5 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                showDetailsDrawer
                  ? 'border-[var(--crimson-border)] bg-[var(--crimson-soft)] text-[var(--crimson)]'
                  : 'border-[var(--border-hairline)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>{language === 'bn' ? 'ব্যাখ্যা ও নোট' : 'Notes & Guide'}</span>
            </button>
          </div>
        </div>

        {/* Main Split Stage: Dominant 2D Drafting-Grid Canvas Left + Compact Steps Panel Right */}
        <div
          className={`grid gap-4 p-3 sm:p-4 ${
            isCanvasExpanded
              ? 'grid-cols-1'
              : 'lg:grid-cols-[minmax(0,1fr)_280px] xl:grid-cols-[minmax(0,1fr)_300px]'
          }`}
        >
          {/* Left Stage Container */}
          <div className="min-w-0 flex flex-col overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--board-bg)]">
            {/* Slim Formula + Zoom/Grid/Save/Expand Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--surface)] px-3.5 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-2 truncate">
                {isGenerating ? (
                  <span className="truncate font-medium text-[var(--ink-muted)]">
                    {language === 'bn' ? '২ডি বোর্ড প্রস্তুত হচ্ছে...' : 'Preparing 2D board...'}
                  </span>
                ) : (
                  <>
                    {currentStep.formula ? (
                      <>
                        <FormulaMath
                          expression={currentStep.formula}
                          className="text-[13px] font-semibold text-blue-700 dark:text-blue-400"
                        />
                        <span className="text-[var(--ink-faint)]">·</span>
                      </>
                    ) : null}
                    <span className="truncate font-medium text-[var(--ink-muted)]">
                      {currentStep.stepTitle}
                    </span>
                  </>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setCanvasZoom((z) => Math.max(0.75, +(z - 0.15).toFixed(2)))}
                  aria-label="Zoom out"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setCanvasZoom(1)}
                  aria-label="Reset zoom"
                  className="rounded-md px-1.5 py-1 font-mono text-[11px] font-semibold text-[var(--ink)] hover:bg-[var(--surface-muted)] tabular-nums"
                >
                  {Math.round(canvasZoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setCanvasZoom((z) => Math.min(1.6, +(z + 0.15).toFixed(2)))}
                  aria-label="Zoom in"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                <span className="mx-1 h-4 w-px bg-[var(--border-hairline)]" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => setShowGrid((g) => !g)}
                  aria-label="Toggle grid"
                  className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
                    showGrid
                      ? 'bg-[var(--surface-muted)] text-[var(--ink)]'
                      : 'text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]'
                  }`}
                >
                  <Grid3X3 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleDownloadDiagramPng}
                  title={language === 'bn' ? 'ডায়াগ্রাম সেভ করো' : 'Download diagram PNG'}
                  aria-label="Download diagram"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsCanvasExpanded((e) => !e)}
                  title={
                    isCanvasExpanded
                      ? language === 'bn' ? 'ধাপ প্যানেল দেখাও' : 'Show side panel'
                      : language === 'bn' ? 'ক্যানভাস বড় করো' : 'Expand 2D canvas'
                  }
                  aria-label={isCanvasExpanded ? 'Collapse canvas' : 'Expand canvas'}
                  className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-semibold transition-colors ${
                    isCanvasExpanded
                      ? 'bg-[var(--crimson-soft)] text-[var(--crimson)]'
                      : 'text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {isCanvasExpanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
                  <span className="hidden sm:inline">
                    {isCanvasExpanded
                      ? language === 'bn' ? 'ছোট' : 'Exit Full'
                      : language === 'bn' ? 'বড় বোর্ড' : 'Full Board'}
                  </span>
                </button>
              </div>
            </div>

            {/* Full-Width High-DPI 2D Drafting Canvas OR Rich Textbook Illustration OR Teacher Lecture Slide */}
            <div className="relative flex-1">
              <canvas
                ref={canvasRef}
                onClick={voiceStatus === 'blocked' ? handleUnblockAudio : undefined}
                className={`${
                  !isGenerating && stepVisual.mode !== 'canvas_diagram' ? 'hidden' : 'block'
                } w-full ${
                  isCanvasExpanded
                    ? 'h-[480px] sm:h-[580px] lg:h-[660px]'
                    : 'h-[420px] sm:h-[520px] lg:h-[580px] xl:h-[620px]'
                }`}
                aria-label={
                  isGenerating
                    ? pendingQuestion?.trim() || 'RESTART AI is creating your lesson...'
                    : safeLesson.title
                }
              />

              {!isGenerating && stepVisual.mode === 'rich_diagram' && (
                <RichDiagramStage
                  diagramId={stepVisual.diagramId}
                  language={language}
                  dark={boardTheme === 'dark'}
                  isExpanded={isCanvasExpanded}
                />
              )}

              {!isGenerating && stepVisual.mode === 'slide' && (
                <TeacherSlideView
                  step={currentStep}
                  stepIndex={safeStepIndex}
                  totalSteps={safeLesson.steps.length}
                  subjectTag={safeLesson.subjectTag}
                  language={language}
                  isExpanded={isCanvasExpanded}
                  slideKind={stepVisual.slideKind}
                />
              )}

              {/* Subtle developer watermark */}
              <a
                href="https://eliyasha.netlify.app"
                target="_blank"
                rel="noopener noreferrer"
                className="absolute bottom-2 right-3 z-[5] select-none font-mono text-[10px] tracking-tight text-[var(--ink-faint)]/65 transition-colors hover:text-[var(--crimson)]"
              >
                Developed by Eliyas Hossain Anik · eliyasha.netlify.app
              </a>

              {voiceEnabled && voiceStatus === 'blocked' && !isGenerating && (
                <button
                  type="button"
                  onClick={handleUnblockAudio}
                  className="absolute right-3 bottom-8 z-10 inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-teal-500 px-3 py-2 text-xs font-semibold text-white shadow-md hover:from-blue-500 hover:to-teal-400"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>{language === 'bn' ? 'ভয়েস শুনতে ট্যাপ করুন' : 'Tap to hear voice'}</span>
                </button>
              )}

              {isGenerating && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 bg-[var(--surface)]/92 px-4 text-center backdrop-blur-[2px]">
                  <Loader2 className="h-8 w-8 animate-spin text-[var(--crimson)]" />
                  <p className="text-[15px] font-semibold tracking-tight text-[var(--ink)]">
                    RESTART AI is creating your lesson...
                  </p>
                  <p className="text-xs text-[var(--ink-muted)]">
                    Preparing clear visuals, formulas, and voice narration
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Right Panel: Numbered Steps (ধাপসমূহ) OR Teacher Notes Guide */}
          {!isCanvasExpanded && (
          <aside className="flex min-w-0 flex-col rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-muted)]/60 p-3.5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-[var(--ink)]">
                  {showDetailsDrawer
                    ? language === 'bn' ? 'ব্যাখ্যা ও নোট' : 'Explanation & Notes'
                    : language === 'bn' ? 'ধাপসমূহ' : 'Steps'}
                </span>
              </div>
              <span className="font-mono text-xs font-medium text-[var(--ink-muted)] tabular-nums">
                {isGenerating
                  ? language === 'bn'
                    ? 'তৈরি হচ্ছে...'
                    : 'Loading...'
                  : language === 'bn'
                    ? `ধাপ ${safeStepIndex + 1}/${safeLesson.steps.length}`
                    : `Step ${safeStepIndex + 1}/${safeLesson.steps.length}`}
              </span>
            </div>

            {isGenerating ? (
              <div className="flex-1 space-y-2 overflow-hidden pr-0.5" aria-busy="true">
                {[1, 2, 3, 4, 5].map((idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface)]/80 p-2.5 animate-pulse"
                  >
                    <span className="mt-0.5 flex h-5.5 w-5.5 shrink-0 items-center justify-center rounded-md bg-[var(--surface-muted)] font-mono text-[11px] font-bold text-[var(--ink-faint)] tabular-nums">
                      {idx}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1.5 py-0.5">
                      <div className="h-3 w-3/4 rounded bg-[var(--surface-muted)]" />
                      <div className="h-2.5 w-full rounded bg-[var(--surface-muted)]/75" />
                    </div>
                  </div>
                ))}
              </div>
            ) : !showDetailsDrawer ? (
              <div className="flex-1 space-y-1.5 overflow-y-auto max-h-[460px] lg:max-h-[540px] pr-0.5">
                {safeLesson.steps.map((s, idx) => {
                  const active = idx === safeStepIndex;
                  const summaryText = s.detailText || s.noteText || s.captionBeats[0] || '';
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => jumpToStep(idx, 0)}
                      className={`flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left transition-all ${
                        active
                          ? 'border-[var(--crimson-border)] bg-[var(--surface)] shadow-xs'
                          : 'border-transparent hover:border-[var(--border-hairline)] hover:bg-[var(--surface)]/70'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-5.5 w-5.5 shrink-0 items-center justify-center rounded-md font-mono text-[11px] font-bold tabular-nums ${
                          active
                            ? 'bg-gradient-to-br from-blue-600 to-teal-500 text-white shadow-xs'
                            : 'bg-[var(--sage-badge-bg)] text-[var(--sage-badge-ink)]'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[12.5px] font-bold leading-snug text-[var(--ink)]">
                          {s.stepTitle}
                        </p>
                        <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                          {s.formula && !summaryText.includes('$') ? (
                            <FormulaMath expression={s.formula} className="text-[11.5px] text-[var(--ink)]" />
                          ) : (
                            <MathInline text={summaryText} />
                          )}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="flex-1 space-y-3 overflow-y-auto max-h-[380px] lg:max-h-[390px] pr-0.5">
                {currentStep.keyConcept && (
                  <div className="rounded-xl border border-[var(--crimson-border)] bg-[var(--crimson-soft)] p-3">
                    <p className="text-[11px] font-bold text-[var(--crimson)]">
                      {language === 'bn' ? 'মূল ধারণা' : 'Key Concept'}
                    </p>
                    <p className="mt-0.5 text-sm font-semibold text-[var(--ink)]">
                      {currentStep.keyConcept}
                    </p>
                  </div>
                )}

                {currentStep.formula && (
                  <div className="rounded-xl border border-blue-500/25 bg-blue-500/5 px-3 py-2.5 text-blue-700 dark:text-blue-300">
                    <p className="text-[10.5px] font-bold uppercase tracking-wide opacity-80">
                      {language === 'bn' ? 'মূল সূত্র' : 'Formula'}
                    </p>
                    <div className="mt-1 overflow-x-auto text-sm font-semibold">
                      <FormulaMath expression={currentStep.formula} />
                    </div>
                  </div>
                )}

                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface)] p-3">
                  <p className="text-[11px] font-bold text-[var(--ink-muted)]">
                    {language === 'bn' ? 'শিক্ষকের ব্যাখ্যা' : 'Teacher Explanation'}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--ink)]">
                    <MathInline text={currentStep.detailText || currentStep.noteText || fullStepNarration} />
                  </p>
                </div>

                {currentStep.exampleText && (
                  <div className="rounded-xl border border-emerald-600/25 bg-[var(--sage-soft)] p-3">
                    <p className="text-[11px] font-bold text-[var(--sage)]">
                      {language === 'bn' ? 'বাস্তব উদাহরণ' : 'Real Example'}
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink)]">
                      {currentStep.exampleText}
                    </p>
                  </div>
                )}

                {currentStep.teacherTip && (
                  <div className="flex items-start gap-2 rounded-xl border border-[var(--caption-border)] bg-[var(--caption-bg)] p-3">
                    <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
                        {language === 'bn' ? 'মনে রাখার টিপস' : 'Exam Tip'}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-[var(--caption-ink)]">
                        {currentStep.teacherTip}
                      </p>
                    </div>
                  </div>
                )}

                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface)] p-3">
                  <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-[var(--ink-muted)]">
                    <FileText className="h-3.5 w-3.5" />
                    {language === 'bn' ? 'সংক্ষিপ্ত নোট' : 'Quick Summary'}
                  </p>
                  <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-[var(--ink-muted)]">
                    {markdownText}
                  </pre>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                if (onOpenNotes) {
                  onOpenNotes();
                } else {
                  setShowDetailsDrawer((v) => !v);
                }
              }}
              className="mt-3 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface)] px-4 py-2.5 text-center text-xs font-semibold text-[var(--ink)] hover:border-[var(--crimson-border)] hover:text-[var(--crimson)] transition-colors"
            >
              {language === 'bn' ? 'নোট, ফ্ল্যাশকার্ড ও কুইজে যাও →' : 'Open Notes, Flashcards & Quiz →'}
            </button>
          </aside>
          )}
        </div>

        {/* Warm Caption Strip + Thin Crimson Progress Line (Exact r27ai Anatomy) */}
        {showCaptions && (
          <div className="border-t border-[var(--border-hairline)] bg-[var(--caption-bg)]">
            <div className="flex items-center justify-between gap-4 px-5 py-2.5">
              <p className="text-sm font-medium leading-relaxed text-[var(--caption-ink)]">
                {isGenerating
                  ? pendingQuestion?.trim()
                    ? language === 'bn'
                      ? `“${pendingQuestion.trim()}” — পরিষ্কার ২ডি চিত্র ও ধাপে ধাপে ব্যাখ্যা তৈরি হচ্ছে...`
                      : `Crafting step-by-step 2D diagram & explanation for "${pendingQuestion.trim()}"...`
                    : language === 'bn'
                      ? 'নতুন ২ডি লেসন তৈরি হচ্ছে...'
                      : 'Preparing new 2D lesson...'
                  : <MathInline text={activeCaption} />}
              </p>
              <span className="shrink-0 font-mono text-xs font-semibold text-[var(--ink-muted)] tabular-nums">
                {isGenerating
                  ? '...'
                  : language === 'bn'
                    ? `ধাপ ${safeStepIndex + 1}/${safeLesson.steps.length}`
                    : `${safeStepIndex + 1}/${safeLesson.steps.length}`}
              </span>
            </div>
            <div className="h-[3px] w-full bg-[var(--border-hairline)]">
              <div
                className="h-full bg-[var(--crimson)] transition-[width] duration-75"
                style={{ width: isGenerating ? '0%' : `${Math.round(globalPlayheadRatio * 100)}%` }}
              />
            </div>
          </div>
        )}

        {/* Clean Single-Row Transport Control Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--surface)] px-4 py-3 sm:px-5">
          {/* Left: Prev, Dark Play/Pause Pill, Next, Timecode */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isGenerating || safeStepIndex === 0}
              onClick={() => jumpToStep(safeStepIndex - 1)}
              aria-label="Previous step"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] disabled:opacity-35"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <button
              type="button"
              disabled={isGenerating}
              onClick={handleTogglePlay}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--ink)] px-4 text-xs font-semibold text-[var(--paper-bg)] hover:opacity-90 whitespace-nowrap transition-opacity disabled:opacity-45"
            >
              {isPlaying && !isGenerating ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
              <span>{isPlaying && !isGenerating ? (language === 'bn' ? 'থামাই' : 'Pause') : language === 'bn' ? 'চালান' : 'Play'}</span>
            </button>

            <button
              type="button"
              disabled={isGenerating || safeStepIndex >= safeLesson.steps.length - 1}
              onClick={() => jumpToStep(safeStepIndex + 1)}
              aria-label="Next step"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] disabled:opacity-35"
            >
              <ChevronRight className="h-4 w-4" />
            </button>

            <span className="ml-1.5 font-mono text-xs font-medium text-[var(--ink-muted)] tabular-nums">
              {isGenerating ? '00:00 / 00:00' : `${formatTimecode(globalCurrentMs)} / ${formatTimecode(totalLessonMs)}`}
            </span>
          </div>

          {/* Center: Numbered Step Square Buttons */}
          <div className="flex items-center gap-1.5">
            {isGenerating
              ? [1, 2, 3, 4, 5].map((n) => (
                  <span
                    key={n}
                    className="flex h-7 w-7 items-center justify-center rounded-md border border-[var(--border-hairline)] bg-[var(--surface-muted)] font-mono text-xs font-bold text-[var(--ink-faint)] opacity-60 tabular-nums"
                  >
                    {n}
                  </span>
                ))
              : safeLesson.steps.map((s, idx) => {
                  const active = idx === safeStepIndex;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => jumpToStep(idx, 0)}
                      aria-label={`Jump to step ${idx + 1}: ${s.stepTitle}`}
                      className={`flex h-7 w-7 items-center justify-center rounded-md font-mono text-xs font-bold transition-colors tabular-nums ${
                        active
                          ? 'bg-gradient-to-br from-blue-600 to-teal-500 text-white shadow-xs'
                          : 'border border-[var(--border-hairline)] bg-[var(--surface-muted)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
          </div>

          {/* Right: Speed Selector, Save Video, Reset */}
          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-lg bg-[var(--surface-muted)] p-0.5 font-mono text-[11px] font-semibold">
              {SPEED_OPTIONS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => setPlaybackSpeed(spd)}
                  className={`rounded-md px-2 py-1 transition-colors ${
                    playbackSpeed === spd
                      ? 'bg-[var(--ink)] text-[var(--paper-bg)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExportVideo}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                isExporting
                  ? 'border-blue-500/40 bg-gradient-to-r from-blue-600 to-teal-500 text-white'
                  : 'border-[var(--border-hairline)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)]'
              }`}
            >
              <Download className="h-3.5 w-3.5" />
              <span>{isExporting ? (language === 'bn' ? 'সেভ হচ্ছে...' : 'Saving...') : language === 'bn' ? 'সেভ' : 'Save'}</span>
            </button>

            <button
              type="button"
              onClick={handleRestart}
              title={language === 'bn' ? 'রিসেট' : 'Reset'}
              aria-label="Reset lesson"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--surface)] text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Subtle Cached Library Switcher with Delete Option */}
      {onGenerateSample && sampleLessons.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 pt-1 text-xs text-[var(--ink-muted)]">
          <span className="font-semibold text-[var(--ink-faint)]">
            {language === 'bn' ? 'সংরক্ষিত লেসন:' : 'Library:'}
          </span>
          {sampleLessons.map((s) => {
            const active = s.id === safeLesson.id;
            const canDelete = Boolean(onDeleteLesson && savedLessonIds.includes(s.id));
            return (
              <span
                key={s.id}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors hover:bg-[var(--surface-muted)]/70"
              >
                <button
                  type="button"
                  onClick={() => onGenerateSample(s)}
                  className={`transition-colors whitespace-nowrap ${
                    active
                      ? 'font-bold text-[var(--crimson)] underline underline-offset-4'
                      : 'hover:text-[var(--ink)] hover:underline underline-offset-4'
                  }`}
                >
                  {s.question}
                </button>
                {canDelete && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteLesson?.(s.id);
                    }}
                    title={language === 'bn' ? 'এই লেসন মুছুন' : 'Delete this lesson'}
                    aria-label={language === 'bn' ? `মুছুন: ${s.question}` : `Delete ${s.question}`}
                    className="inline-flex h-4 w-4 items-center justify-center rounded text-[var(--ink-faint)] hover:bg-[var(--crimson-soft)] hover:text-[var(--crimson)] transition-colors"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            );
          })}
          {onClearHistory && savedLessonIds.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="ml-1 font-mono text-[11px] font-semibold text-[var(--ink-faint)] hover:text-[var(--crimson)] hover:underline underline-offset-4 transition-colors"
            >
              {language === 'bn' ? 'সব মুছুন' : 'Clear history'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
