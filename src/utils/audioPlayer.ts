import type { Language } from '../types/studio';

// Tiny 44-byte silent WAV used strictly to unlock HTMLAudioElement inside a user gesture
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

let sharedAudioEl: HTMLAudioElement | null = null;
let sharedPreviewEl: HTMLAudioElement | null = null;
let audioUnlocked = false;

export function getSharedAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioEl) {
    sharedAudioEl = new Audio();
    sharedAudioEl.preload = 'auto';
  }
  return sharedAudioEl;
}

export function getSharedPreviewElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined') return null;
  if (!sharedPreviewEl) {
    sharedPreviewEl = new Audio();
    sharedPreviewEl.preload = 'auto';
  }
  return sharedPreviewEl;
}

/**
 * Must be called synchronously inside a user click/submit/tap handler so mobile Safari
 * and desktop Chrome allow subsequent async TTS audio playback without NotAllowedError.
 */
export function unlockAudioPlayback(): void {
  if (typeof window === 'undefined') return;
  const el = getSharedAudioElement();
  if (el && !audioUnlocked) {
    try {
      const wasSrc = el.src;
      if (!wasSrc) {
        el.src = SILENT_WAV_DATA_URI;
        el.muted = true;
        const p = el.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            el.pause();
            el.currentTime = 0;
            el.muted = false;
            el.removeAttribute('src');
            audioUnlocked = true;
          }).catch(() => {
            el.muted = false;
          });
        }
      } else {
        audioUnlocked = true;
      }
    } catch {
      // ignore
    }
  }
}

export function sanitizeSpeechText(raw: string, language: Language): string {
  const isBn = language === 'bn';
  return raw
    .replace(/→|⇒|➔/g, isBn ? ', এরপর ' : ', then ')
    .replace(/[—–]/g, ', ')
    .replace(/:/g, ', ')
    .replace(/\bkm\/h\b/gi, isBn ? ' কিলোমিটার প্রতি ঘণ্টা' : ' kilometers per hour')
    .replace(/\bm\/s²\b/gi, isBn ? ' মিটার প্রতি সেকেন্ড স্কয়ার' : ' meters per second squared')
    .replace(/\bm\/s\b/gi, isBn ? ' মিটার প্রতি সেকেন্ড' : ' meters per second')
    .replace(/°C/gi, isBn ? ' ডিগ্রি সেলসিয়াস' : ' degrees Celsius')
    .replace(/°F/gi, isBn ? ' ডিগ্রি ফারেনহাইট' : ' degrees Fahrenheit')
    .replace(/°/g, isBn ? ' ডিগ্রি' : ' degrees')
    .replace(/%/g, isBn ? ' শতাংশ' : ' percent')
    .replace(/√/g, isBn ? 'রুট ' : 'square root of ')
    .replace(/=/g, isBn ? ' সমান ' : ' equals ')
    .replace(/×/g, isBn ? ' গুণ ' : ' times ')
    .replace(/÷/g, isBn ? ' ভাগ ' : ' divided by ')
    .replace(/−/g, isBn ? ' মাইনাস ' : ' minus ')
    .replace(/\+/g, isBn ? ' যোগ ' : ' plus ')
    .replace(/₀/g, '0')
    .replace(/₁/g, '1')
    .replace(/₂/g, '2')
    .replace(/₃/g, '3')
    .replace(/²/g, isBn ? ' স্কয়ার' : ' squared')
    .replace(/³/g, isBn ? ' কিউব' : ' cubed')
    .replace(/[()[\]{}`*_#•]/g, ' ')
    .replace(/\s*,\s*,+/g, ',')
    .replace(/\s+/g, ' ')
    .trim();
}
