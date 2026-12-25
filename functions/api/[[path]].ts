/**
 * RESTART AI — Cloudflare Pages Edge API Proxy
 *
 * Web-standard Worker handler (zero Node-only imports) that serves:
 *  - GET  /api/health
 *  - POST /api/teach
 *  - POST /api/generate-lesson-video
 *  - POST /api/generate-live-sketch
 *  - POST /api/tts-speech
 *
 * Configure GEMINI_API_KEY as an encrypted secret in Cloudflare Pages:
 *   npx wrangler pages secret put GEMINI_API_KEY
 */

import {
  classifyGeminiFailure,
  getModelTiersForTask,
  orderKeysForTier,
  parseApiKeyPool,
  type ParsedKeyEntry,
  type TaskKind,
} from '../lib/keyRouter.ts';
import { createRuntimeTelemetry, extractTokenUsage } from '../lib/telemetry.ts';

export interface Env {
  GEMINI_API_KEY?: string;
  GEMINI_API_KEYS?: string;
  ASSETS?: { fetch(request: Request): Promise<Response> };
  [key: string]: unknown;
}

interface PagesContext {
  request: Request;
  env: Env;
  params: { path?: string[] | string };
}

const GEMINI_INTERACTIONS_URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';

const VALID_VIEWS = new Set(['video', 'whiteboard', 'notes']);

// Per-isolate LRU caches reduce Gemini API quota usage across repeated popular prompts
const sketchCache = new Map<string, Record<string, unknown>>();
const videoCache = new Map<string, Record<string, unknown>>();
const ttsCache = new Map<string, { audioBase64: string; mimeType: string; provider: 'gemini' | 'standard' }>();
const keyModelCooldownUntil = new Map<string, number>();
const ttsBlockedPerKey = new Map<string, number>();
const telemetry = createRuntimeTelemetry();
let keyRotationCursor = 0;

function asEnvString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

function getEnvKeyNames(env: Env): string[] {
  const names: string[] = [];
  for (const key of Object.keys(env)) {
    if (/^GEMINI_API_KEYS?(?:_\d+)?$/i.test(key) && asEnvString(env[key])) {
      names.push(key);
    }
  }
  return names.sort();
}

function getApiKeyPool(env: Env): ParsedKeyEntry[] {
  const rawValues: (string | undefined)[] = [asEnvString(env.GEMINI_API_KEY), asEnvString(env.GEMINI_API_KEYS)];
  for (let i = 2; i <= 20; i++) {
    rawValues.push(asEnvString(env[`GEMINI_API_KEYS_${i}`]));
  }
  for (let i = 2; i <= 50; i++) {
    rawValues.push(asEnvString(env[`GEMINI_API_KEY_${i}`]));
  }
  for (const name of getEnvKeyNames(env)) {
    const v = asEnvString(env[name]);
    if (v && !rawValues.includes(v)) {
      rawValues.push(v);
    }
  }
  return parseApiKeyPool(rawValues, 2000);
}

function normalizeServerCacheKey(language: string, prompt: string): string {
  const norm = prompt
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/কীভাবে/g, 'কিভাবে')
    .replace(/কী/g, 'কি')
    .replace(/হয়/g, 'হয়')
    .replace(/যায়/g, 'যায়')
    .replace(/রয়েছে/g, 'রয়েছে')
    .replace(/তৈরী/g, 'তৈরি')
    .replace(/[?।!.,;:'"()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${language === 'bn' ? 'bn' : 'en'}:${norm}`;
}

function getAllTtsBlockedUntil(keys: ParsedKeyEntry[]): number {
  if (keys.length === 0) return 0;
  let minUntil = Infinity;
  for (const entry of keys) {
    const until = ttsBlockedPerKey.get(entry.key) || 0;
    if (until < minUntil) minUntil = until;
  }
  return Number.isFinite(minUntil) ? minUntil : 0;
}

function isUnsafeEducationalPrompt(text: string): boolean {
  return /\b(porn|porno|pornography|xxx|hentai|xvideos|xnxx|onlyfans|nude|nudity|naked|sex video|sex kivabe|blowjob|masturbat|fuck|bitch|dick|pussy)\b/i.test(
    text
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function lruSet<V>(map: Map<string, V>, key: string, value: V, maxSize: number): void {
  if (map.has(key)) map.delete(key);
  if (map.size >= maxSize) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

function sanitizeBase64Image(dataUrl?: unknown): { mimeType: string; data: string } | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match || match[2].length > 6_000_000) return null;
  return { mimeType: match[1], data: match[2] };
}

export function extractInteractionText(payload: Record<string, unknown>): string {
  if (typeof payload.output_text === 'string' && payload.output_text.trim()) {
    return payload.output_text.trim();
  }

  // Raw REST v1beta/interactions returns chronological `steps[]` with `model_output` content blocks
  const steps = Array.isArray(payload.steps) ? payload.steps : [];
  if (steps.length > 0) {
    const trailingParts: string[] = [];
    for (let i = steps.length - 1; i >= 0; i--) {
      const step = steps[i];
      if (!step || typeof step !== 'object') continue;
      const stepRec = step as Record<string, unknown>;
      if (stepRec.type === 'model_output') {
        const content = Array.isArray(stepRec.content) ? stepRec.content : [];
        const stepTexts: string[] = [];
        for (const item of content) {
          if (item && typeof item === 'object') {
            const c = item as Record<string, unknown>;
            if (c.type === 'text' && typeof c.text === 'string' && c.text.trim()) {
              stepTexts.push(c.text.trim());
            }
          }
        }
        if (stepTexts.length > 0) {
          trailingParts.unshift(stepTexts.join('\n'));
          continue;
        }
      }
      if (trailingParts.length > 0) break;
    }
    if (trailingParts.length > 0) {
      return trailingParts.join('\n').trim();
    }
  }

  // Legacy fallback shape
  const outputs = Array.isArray(payload.outputs) ? payload.outputs : [];
  for (const item of outputs) {
    if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      if (rec.type === 'text' && typeof rec.text === 'string' && rec.text.trim()) {
        return rec.text.trim();
      }
    }
  }
  return '';
}

export function extractInteractionAudio(payload: Record<string, unknown>): { data: string; mimeType: string } | null {
  const outAudio = payload.output_audio as Record<string, unknown> | undefined;
  if (outAudio && typeof outAudio.data === 'string' && outAudio.data) {
    return {
      data: outAudio.data,
      mimeType: typeof outAudio.mime_type === 'string' ? outAudio.mime_type : 'audio/wav',
    };
  }

  // Raw REST v1beta/interactions returns audio inside `steps[].content[]`
  const steps = Array.isArray(payload.steps) ? payload.steps : [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (!step || typeof step !== 'object') continue;
    const stepRec = step as Record<string, unknown>;
    if (stepRec.type !== 'model_output') continue;
    const content = Array.isArray(stepRec.content) ? stepRec.content : [];
    for (let j = content.length - 1; j >= 0; j--) {
      const item = content[j];
      if (item && typeof item === 'object') {
        const c = item as Record<string, unknown>;
        if (c.type === 'audio' && typeof c.data === 'string' && c.data) {
          return {
            data: c.data,
            mimeType: typeof c.mime_type === 'string' ? c.mime_type : 'audio/wav',
          };
        }
      }
    }
  }

  // Legacy fallback shape
  const outputs = Array.isArray(payload.outputs) ? payload.outputs : [];
  for (const item of outputs) {
    if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      if (rec.type === 'audio' && typeof rec.data === 'string' && rec.data) {
        return {
          data: rec.data,
          mimeType: typeof rec.mime_type === 'string' ? rec.mime_type : 'audio/wav',
        };
      }
    }
  }
  return null;
}

export function parseJsonSafe(rawText: string): Record<string, unknown> | null {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return null;
  try {
    const parsed: unknown = JSON.parse(cleaned);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function splitSpeechChunks(input: string, maxLen = 185): string[] {
  const cleaned = input.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxLen) return [cleaned];

  const sentences = cleaned.split(/(?<=[।.!?])\s+/);
  const chunks: string[] = [];
  let current = '';
  const pushPiece = (piece: string) => {
    if ((current + ' ' + piece).trim().length <= maxLen) {
      current = (current + ' ' + piece).trim();
    } else {
      if (current) chunks.push(current);
      if (piece.length <= maxLen) {
        current = piece;
      } else {
        const words = piece.split(' ');
        let line = '';
        for (const w of words) {
          if ((line + ' ' + w).trim().length <= maxLen) {
            line = (line + ' ' + w).trim();
          } else {
            if (line) chunks.push(line);
            line = w.slice(0, maxLen);
          }
        }
        current = line;
      }
    }
  };

  for (const sentence of sentences) {
    if (sentence.length <= maxLen) {
      pushPiece(sentence);
    } else {
      const clauses = sentence.split(/(?<=[,;:])\s+/);
      for (const clause of clauses) {
        pushPiece(clause);
      }
    }
  }
  if (current) chunks.push(current);
  return chunks.slice(0, 6);
}

async function fetchStandardTtsMp3(
  text: string,
  lang: 'bn' | 'en'
): Promise<{ audioBase64: string; mimeType: string; provider: 'standard' } | null> {
  const fetchChunkWithClient = async (chunk: string, client: 'tw-ob' | 'gtx'): Promise<Uint8Array | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    try {
      const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(chunk)}&tl=${lang}&client=${client}`;
      const resp = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      });
      if (!resp.ok) return null;
      const arr = await resp.arrayBuffer();
      if (arr.byteLength < 256) return null;
      return new Uint8Array(arr);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    const chunks = splitSpeechChunks(text, 185);
    if (chunks.length === 0) return null;
    const buffers: Uint8Array[] = [];
    let totalLen = 0;
    for (const chunk of chunks) {
      const view =
        (await fetchChunkWithClient(chunk, 'tw-ob')) ||
        (await fetchChunkWithClient(chunk, 'gtx'));
      if (!view) return null;
      buffers.push(view);
      totalLen += view.byteLength;
    }
    const merged = new Uint8Array(totalLen);
    let offset = 0;
    for (const b of buffers) {
      merged.set(b, offset);
      offset += b.byteLength;
    }
    return {
      audioBase64: arrayBufferToBase64(merged.buffer),
      mimeType: 'audio/mpeg',
      provider: 'standard',
    };
  } catch {
    return null;
  }
}

async function callGeminiInteraction(
  apiKey: string,
  body: Record<string, unknown>,
  timeoutMs = 28000
): Promise<{ ok: boolean; status: number; data: Record<string, unknown>; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(GEMINI_INTERACTIONS_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(body),
    });
    const text = await resp.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
    if (!resp.ok) {
      const errMsg =
        (parsed.error && typeof (parsed.error as Record<string, unknown>).message === 'string'
          ? ((parsed.error as Record<string, unknown>).message as string)
          : text.slice(0, 240)) || `Gemini API error (${resp.status})`;
      return { ok: false, status: resp.status, data: parsed, error: errMsg };
    }
    return { ok: true, status: resp.status, data: parsed };
  } catch (err) {
    const isAbort =
      err instanceof Error && (err.name === 'AbortError' || /abort/i.test(err.message));
    return {
      ok: false,
      status: 504,
      data: {},
      error: isAbort
        ? 'AI model timed out while generating. Please try again.'
        : err instanceof Error
          ? err.message
          : 'Upstream timeout',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callGeminiWithFailover(
  keys: ParsedKeyEntry[],
  buildBody: (model: string, generationConfig?: Record<string, unknown>) => Record<string, unknown>,
  timeoutMs = 30000,
  task: TaskKind = 'teach',
  endpoint = '/api/teach'
): Promise<{ ok: boolean; status: number; data: Record<string, unknown>; error?: string; model?: string }> {
  const now = Date.now();
  const cursor = keyRotationCursor;
  if (keys.length > 0) {
    keyRotationCursor = (keyRotationCursor + 1) % keys.length;
  }
  const tiers = getModelTiersForTask(task);

  let lastRes: { ok: boolean; status: number; data: Record<string, unknown>; error?: string; model?: string } = {
    ok: false,
    status: 503,
    data: {},
    error: 'No Gemini API keys available.',
  };

  let attemptedAny = false;
  let totalAttempts = 0;
  const maxTotalAttempts = 10;
  const maxPerTier = 2;
  const deadlineMs = Date.now() + 55_000;

  for (const tier of tiers) {
    if (totalAttempts >= maxTotalAttempts || Date.now() >= deadlineMs) break;
    const readyEntries = orderKeysForTier(
      keys,
      tier.model,
      cursor,
      (entry) => (keyModelCooldownUntil.get(`${entry.key}::${tier.model}`) || 0) <= now
    );
    if (readyEntries.length === 0) continue;

    let tierAttempts = 0;
    for (const entry of readyEntries) {
      const remainingBudget = deadlineMs - Date.now();
      if (tierAttempts >= maxPerTier || totalAttempts >= maxTotalAttempts || remainingBudget < 4000) break;
      attemptedAny = true;
      tierAttempts++;
      totalAttempts++;
      const genConfig = tier.thinkingLevel ? { thinking_level: tier.thinkingLevel } : undefined;
      const callTimeout = Math.max(4000, Math.min(timeoutMs, remainingBudget));
      const callStart = Date.now();
      const res = await callGeminiInteraction(entry.key, buildBody(tier.model, genConfig), callTimeout);
      const latencyMs = Date.now() - callStart;
      const hasOutput = res.ok && Boolean(extractInteractionText(res.data));
      telemetry.recordModelCall({
        model: tier.model,
        endpoint,
        ok: hasOutput,
        latencyMs,
        usage: extractTokenUsage(res.data),
      });
      if (hasOutput) {
        return { ...res, model: tier.model };
      }
      lastRes = res;
      const errText = res.error || (res.ok ? 'Empty output' : '');
      const classified = classifyGeminiFailure(res.status, errText);
      if (!classified.retryable) {
        return res;
      }
      if (classified.kind === 'auth_invalid') {
        for (const t of tiers) {
          keyModelCooldownUntil.set(`${entry.key}::${t.model}`, Date.now() + classified.cooldownMs);
        }
      } else {
        keyModelCooldownUntil.set(`${entry.key}::${tier.model}`, Date.now() + classified.cooldownMs);
      }
      // On timeout (504) or model-wide overload (503), move immediately to the next model tier
      if (res.status === 504 || res.status === 503 || /high demand|overloaded|unavailable/i.test(errText)) {
        break;
      }
    }
  }

  if (!attemptedAny && keys.length > 0) {
    const fallbackTier = tiers[0];
    const genConfig = fallbackTier.thinkingLevel ? { thinking_level: fallbackTier.thinkingLevel } : undefined;
    const callStart = Date.now();
    const res = await callGeminiInteraction(keys[cursor % keys.length].key, buildBody(fallbackTier.model, genConfig), timeoutMs);
    telemetry.recordModelCall({
      model: fallbackTier.model,
      endpoint,
      ok: res.ok && Boolean(extractInteractionText(res.data)),
      latencyMs: Date.now() - callStart,
      usage: extractTokenUsage(res.data),
    });
    return res;
  }
  return lastRes;
}

const TUTOR_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    reply: { type: 'string' },
    switchView: { type: 'string' },
    boardCommands: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string' },
          id: { type: 'string' },
          text: { type: 'string' },
          subtext: { type: 'string' },
          color: { type: 'string' },
          fromId: { type: 'string' },
          toId: { type: 'string' },
        },
        required: ['type', 'id'],
      },
    },
    noteTitle: { type: 'string' },
    noteBullets: { type: 'array', items: { type: 'string' } },
    formulas: {
      type: 'array',
      items: {
        type: 'object',
        properties: { expression: { type: 'string' }, meaning: { type: 'string' } },
        required: ['expression', 'meaning'],
      },
    },
    flashcards: {
      type: 'array',
      items: {
        type: 'object',
        properties: { front: { type: 'string' }, back: { type: 'string' } },
        required: ['front', 'back'],
      },
    },
  },
  required: ['title', 'reply', 'boardCommands', 'noteBullets', 'formulas', 'flashcards'],
};

const SCENE_3D_OBJECT_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    label: { type: 'string' },
    shape: {
      type: 'string',
      description:
        'earth | sun | satellite | rocket | station | orbit_ring | leaf | atom | sphere | box | cylinder | cone | torus | capsule | octahedron | cloud | ring | wave',
    },
    color: { type: 'string' },
    position: { type: 'array', items: { type: 'number' } },
    scale: { type: 'array', items: { type: 'number' } },
    rotation: { type: 'array', items: { type: 'number' } },
    animation: { type: 'string' },
    animSpeed: { type: 'number' },
    emissive: { type: 'boolean' },
    opacity: { type: 'number' },
  },
  required: ['id', 'label', 'shape', 'color', 'position', 'scale', 'animation'],
};

const VIDEO_LESSON_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    summary: { type: 'string' },
    scenes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          narration: { type: 'string' },
          durationSec: { type: 'number' },
          backdropColor: { type: 'string' },
          cameraAngle: { type: 'string' },
          equation: { type: 'string' },
          keyPoints: { type: 'array', items: { type: 'string' } },
          objects: { type: 'array', items: SCENE_3D_OBJECT_SCHEMA },
          flows: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                fromId: { type: 'string' },
                toId: { type: 'string' },
                color: { type: 'string' },
                particleCount: { type: 'number' },
                speed: { type: 'number' },
                arcHeight: { type: 'number' },
              },
              required: ['id', 'fromId', 'toId', 'color'],
            },
          },
        },
        required: ['id', 'title', 'narration', 'durationSec', 'backdropColor', 'cameraAngle', 'keyPoints', 'objects', 'flows'],
      },
    },
    noteBullets: { type: 'array', items: { type: 'string' } },
    formulas: {
      type: 'array',
      items: {
        type: 'object',
        properties: { expression: { type: 'string' }, meaning: { type: 'string' } },
        required: ['expression', 'meaning'],
      },
    },
    flashcards: {
      type: 'array',
      items: {
        type: 'object',
        properties: { front: { type: 'string' }, back: { type: 'string' } },
        required: ['front', 'back'],
      },
    },
  },
  required: ['title', 'summary', 'scenes', 'noteBullets', 'formulas', 'flashcards'],
};

const LIVE_SKETCH_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    subjectTag: { type: 'string' },
    summary: { type: 'string' },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          stepTitle: { type: 'string' },
          captionBeats: { type: 'array', items: { type: 'string' } },
          noteText: { type: 'string' },
          keyConcept: { type: 'string' },
          detailText: { type: 'string' },
          exampleText: { type: 'string' },
          formula: { type: 'string' },
          teacherTip: { type: 'string' },
          clearPrevious: { type: 'boolean' },
          visualMode: {
            type: 'string',
            description:
              'DEFAULT to "diagram" for ~80-100% of steps (target at least 4 of 5 steps as "diagram"). Draw EVERY science, physics, astronomy, geography, tides (Sun-Earth-Moon), gravity, forces, vectors, circuits, biology, math (triangles, graphs, number lines, curves, free-body diagrams), technology, vehicles, and comparison step as a 2D "diagram"! Use "slide" ONLY (at most 0-1 step in a visual lesson) when there is genuinely NOTHING visual/diagrammatic to draw — e.g. Constitution articles, legal clauses, history essays, grammar rules, literature, or pure text policy lists.',
          },
          slideSubtitle: {
            type: 'string',
            description: 'Optional concise 1-line subtitle when visualMode is "slide"',
          },
          slidePoints: {
            type: 'array',
            items: { type: 'string' },
            description: '3 to 4 crisp, structured teacher lecture bullet points when visualMode is "slide"',
          },
          slideHighlight: {
            type: 'string',
            description: 'Optional key takeaway callout when visualMode is "slide"',
          },
          strokes: {
            type: 'array',
            description:
              'ALWAYS draw 8 to 14 crisp, recognizable, textbook-quality multi-part vector strokes in 900x580 space for visualMode "diagram" (smooth curved SVG paths, layered shading fills, internal details, force/flow arrows — NEVER cop out with [] for tides, astronomy, physics, forces, math graphs, laws, or comparisons!). Leave strokes as [] ONLY when visualMode is "slide" for truly non-visual text topics. ALWAYS include 1 or 2 strokes with kind:"label" AND matching-color leader arrows pointing to exact parts! Left labels: arrow x1:220,y1:Y -> target, label x:206,y:Y,align:"right". Right labels: arrow x1:680,y1:Y -> target, label x:694,y:Y,align:"left".',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                kind: {
                  type: 'string',
                  description: 'MUST be one of: line | arrow | rect | circle | ellipse | polyline | polygon | curve | path | label',
                },
                color: {
                  type: 'string',
                  description: 'Semantic hex ink: #1D4ED8 (main frame), #0284C7 (water/sky/orbit), #B45309 (energy/fuel/sun), #DC2626 (force/heat/blood), #9D174D (core/chamber), #15803D (thrust/land/output), #7C3AED (waves/field), #1E293B (text)',
                },
                fill: { type: 'string', description: 'Soft translucent fill like rgba(29,78,216,0.12)' },
                dashed: { type: 'boolean' },
                flow: { type: 'boolean', description: 'True to animate moving dashes along orbits, waves, or force arrows' },
                strokeWidth: { type: 'number' },
                x1: { type: 'number' },
                y1: { type: 'number' },
                x2: { type: 'number' },
                y2: { type: 'number' },
                cx: { type: 'number' },
                cy: { type: 'number' },
                x: { type: 'number', description: 'Left x for rect, or text anchor x for kind:"label"' },
                y: { type: 'number', description: 'Top y for rect, or text baseline y for kind:"label"' },
                width: { type: 'number' },
                height: { type: 'number' },
                rx: { type: 'number' },
                r: { type: 'number' },
                ry: { type: 'number' },
                points: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
                d: { type: 'string', description: 'Valid SVG path string (M, L, Q, C, H, V, Z) inside 900x580' },
                text: { type: 'string', description: 'REQUIRED when kind:"label" — short 1-3 word part name in response language' },
                fontSize: { type: 'number', description: '13 to 18 for kind:"label"' },
                align: { type: 'string', description: 'left | center | right (required for kind:"label")' },
              },
              required: ['id', 'kind', 'color'],
            },
          },
        },
        required: ['id', 'stepTitle', 'captionBeats', 'strokes'],
      },
    },
    noteBullets: { type: 'array', items: { type: 'string' } },
    formulas: {
      type: 'array',
      items: {
        type: 'object',
        properties: { expression: { type: 'string' }, meaning: { type: 'string' } },
        required: ['expression', 'meaning'],
      },
    },
    flashcards: {
      type: 'array',
      items: {
        type: 'object',
        properties: { front: { type: 'string' }, back: { type: 'string' } },
        required: ['front', 'back'],
      },
    },
  },
  required: ['title', 'subjectTag', 'summary', 'steps', 'noteBullets', 'formulas', 'flashcards'],
};

export async function handleApiRequest(
  request: Request,
  env: Env,
  runtime: 'cloudflare-pages' | 'cloudflare-workers' = 'cloudflare-pages'
): Promise<Response> {
  const url = new URL(request.url);
  const subPath = url.pathname.replace(/^\/api\/?/, '');
  const apiKeys = getApiKeyPool(env);
  const hasApiKey = apiKeys.length > 0;

  const envKeyNames = getEnvKeyNames(env);

  if (request.method === 'GET' && subPath === 'health') {
    const now = Date.now();
    const snap = telemetry.getSnapshot({
      totalKeys: apiKeys.length,
      countReadyKeysForModel: (model) => {
        if (model === 'gemini-3.8-flash-lite-tts') {
          return apiKeys.filter((e) => (ttsBlockedPerKey.get(e.key) || 0) <= now).length;
        }
        return apiKeys.filter((e) => (keyModelCooldownUntil.get(`${e.key}::${model}`) || 0) <= now).length;
      },
    });
    return jsonResponse({
      ok: true,
      hasApiKey,
      keyPoolSize: apiKeys.length,
      envKeyNames,
      modelPool: getModelTiersForTask('sketch').map((t) => t.model),
      runtime,
      telemetry: snap,
    });
  }

  if (request.method === 'GET' && subPath === 'quota') {
    const now = Date.now();
    const utcNow = new Date(now);
    const dailyResetAt = Date.UTC(
      utcNow.getUTCFullYear(),
      utcNow.getUTCMonth(),
      utcNow.getUTCDate() + 1,
      0,
      0,
      0,
      0
    );
    const ttsUntil = getAllTtsBlockedUntil(apiKeys);
    return jsonResponse({
      dailyLimit: null,
      used: 0,
      remaining: 999999,
      dateKey: utcNow.toISOString().slice(0, 10),
      dailyResetAt,
      aiBurstUsed: 0,
      aiBurstLimit: 24,
      aiBurstRemaining: 24,
      aiResetAt: null,
      aiRetryAfterSec: 0,
      ttsBurstUsed: 0,
      ttsBurstLimit: 60,
      ttsBurstRemaining: 60,
      ttsResetAt: null,
      geminiTtsLimitedUntil: ttsUntil > now ? ttsUntil : null,
      serverNow: now,
    });
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Not found' }, 404);
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  if (subPath === 'teach') {
    const cleanPrompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 2000) : '';
    const language = body.language === 'bn' ? 'bn' : 'en';
    if (!cleanPrompt) return jsonResponse({ error: 'Please provide a question or topic.' }, 400);
    if (isUnsafeEducationalPrompt(cleanPrompt)) {
      return jsonResponse(
        {
          error:
            language === 'bn'
              ? 'RESTART AI শুধুমাত্র পড়াশোনা ও শিক্ষামূলক প্রশ্নের জন্য তৈরি।'
              : 'RESTART AI is strictly for educational learning.',
        },
        400
      );
    }
    if (!hasApiKey) {
      return jsonResponse(
        {
          error:
            language === 'bn'
              ? 'Cloudflare-এ GEMINI_API_KEY/GEMINI_API_KEYS সেট করা নেই।'
              : 'GEMINI_API_KEY/GEMINI_API_KEYS is not configured in Cloudflare secrets.',
        },
        503
      );
    }

    const langLabel = language === 'bn' ? 'Bengali (বাংলা)' : 'English';
    const contextSnippet =
      typeof body.studyContext === 'string' && body.studyContext.trim()
        ? `\n\nStudent Study Material Context:\n${body.studyContext.trim().slice(0, 4000)}`
        : '';
    const systemInstruction = [
      `You are RESTART AI, a warm, crystal-clear interactive 2D whiteboard teacher.`,
      `Respond strictly in ${langLabel} for all text fields. Keep formulas symbolic.`,
      `Include 1 heading, 3 connected nodes (n1, n2, n3) with arrows (n1->n2, n2->n3), note bullets, formulas, and flashcards.`,
    ].join(' ');

    const imagePayload = sanitizeBase64Image(body.boardImage);
    const inputContent = imagePayload
      ? [
          { type: 'image', mime_type: imagePayload.mimeType, data: imagePayload.data },
          { type: 'text', text: `${cleanPrompt}${contextSnippet}` },
        ]
      : `${cleanPrompt}${contextSnippet}`;

    const res = await callGeminiWithFailover(
      apiKeys,
      (model, generationConfig) => ({
        model,
        input: inputContent,
        system_instruction: systemInstruction,
        ...(generationConfig ? { generation_config: generationConfig } : {}),
        store: false,
        response_format: { type: 'text', mime_type: 'application/json', schema: TUTOR_RESPONSE_SCHEMA },
      }),
      14000,
      'teach',
      '/api/teach'
    );

    if (!res.ok) {
      const isBusy = res.status === 503 || res.status === 504;
      return jsonResponse(
        {
          error: isBusy && language === 'bn'
            ? 'AI সার্ভারে এখন সাময়িক চাপ বেশি। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।'
            : res.error,
        },
        res.status === 429 ? 429 : isBusy ? 503 : 500
      );
    }
    const rawText = extractInteractionText(res.data);
    if (!rawText) return jsonResponse({ error: 'Empty tutor response.' }, 502);

    const parsed = parseJsonSafe(rawText);
    if (!parsed) return jsonResponse({ error: 'Invalid JSON tutor response.' }, 502);
    return jsonResponse({
      title: typeof parsed.title === 'string' ? parsed.title : cleanPrompt.slice(0, 60),
      reply: typeof parsed.reply === 'string' ? parsed.reply : '',
      switchView: VALID_VIEWS.has(String(parsed.switchView)) ? parsed.switchView : undefined,
      boardCommands: Array.isArray(parsed.boardCommands) ? parsed.boardCommands.slice(0, 14) : [],
      noteTitle: typeof parsed.noteTitle === 'string' ? parsed.noteTitle : parsed.title,
      noteBullets: Array.isArray(parsed.noteBullets)
        ? parsed.noteBullets.filter((b) => typeof b === 'string').slice(0, 8)
        : [],
      formulas: Array.isArray(parsed.formulas) ? parsed.formulas.slice(0, 5) : [],
      flashcards: Array.isArray(parsed.flashcards) ? parsed.flashcards.slice(0, 5) : [],
    });
  }

  if (subPath === 'generate-lesson-video') {
    const cleanPrompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 1500) : '';
    const language = body.language === 'bn' ? 'bn' : 'en';
    if (!cleanPrompt) return jsonResponse({ error: 'Please enter a question.' }, 400);
    const hasContext = typeof body.studyContext === 'string' && body.studyContext.trim().length > 0;
    const cacheKey = normalizeServerCacheKey(language, cleanPrompt);
    if (!hasContext && videoCache.has(cacheKey)) {
      telemetry.recordCacheHit('/api/generate-lesson-video', 1);
      return jsonResponse({ ...videoCache.get(cacheKey)!, cached: true });
    }
    if (!hasApiKey) {
      return jsonResponse(
        { error: language === 'bn' ? 'GEMINI_API_KEY সেট করা নেই।' : 'GEMINI_API_KEY is not configured.' },
        503
      );
    }

    const langLabel = language === 'bn' ? 'Bengali (বাংলা)' : 'English';
    const systemInstruction = [
      `You are RESTART AI, an elite 3D educational video director.`,
      `Create a 4-scene animated 3D lesson in ${langLabel}.`,
      `Prefer realistic composite shapes (earth, sun, satellite, rocket, station, orbit_ring, leaf, atom) and sleek dark space backdrops (#090D16).`,
    ].join(' ');

    const res = await callGeminiWithFailover(
      apiKeys,
      (model, generationConfig) => ({
        model,
        input: `Create a 4-scene animated 3D video lesson answering: "${cleanPrompt}"`,
        system_instruction: systemInstruction,
        ...(generationConfig ? { generation_config: generationConfig } : {}),
        store: false,
        response_format: { type: 'text', mime_type: 'application/json', schema: VIDEO_LESSON_SCHEMA },
      }),
      22000,
      'video',
      '/api/generate-lesson-video'
    );

    if (!res.ok) {
      const isBusy = res.status === 503 || res.status === 504;
      return jsonResponse(
        {
          error: isBusy && language === 'bn'
            ? 'AI সার্ভারে এখন সাময়িক চাপ বেশি। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।'
            : res.error,
        },
        res.status === 429 ? 429 : isBusy ? 503 : 500
      );
    }
    const rawText = extractInteractionText(res.data);
    if (!rawText) return jsonResponse({ error: 'Empty video blueprint.' }, 502);
    const parsed = parseJsonSafe(rawText);
    if (!parsed) return jsonResponse({ error: 'Invalid JSON video blueprint.' }, 502);
    if (!hasContext) lruSet(videoCache, cacheKey, parsed, 40);
    return jsonResponse(parsed);
  }

  if (subPath === 'generate-live-sketch') {
    const cleanPrompt = typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 1500) : '';
    const language = body.language === 'bn' ? 'bn' : 'en';
    if (!cleanPrompt) return jsonResponse({ error: 'Please ask a question to sketch.' }, 400);
    if (isUnsafeEducationalPrompt(cleanPrompt)) {
      return jsonResponse(
        {
          error:
            language === 'bn'
              ? 'RESTART AI শুধুমাত্র শিক্ষামূলক বিষয়ের জন্য। অনুগ্রহ করে পড়াশোনা বিষয়ক প্রশ্ন লিখুন।'
              : 'RESTART AI only supports educational topics. Please ask a study question.',
        },
        400
      );
    }
    const hasContext = typeof body.studyContext === 'string' && body.studyContext.trim().length > 0;
    const cacheKey = normalizeServerCacheKey(language, cleanPrompt);
    if (!hasContext && sketchCache.has(cacheKey)) {
      telemetry.recordCacheHit('/api/generate-live-sketch', 1);
      return jsonResponse({ ...sketchCache.get(cacheKey)!, cached: true });
    }
    if (!hasApiKey) {
      return jsonResponse(
        { error: language === 'bn' ? 'GEMINI_API_KEY সেট করা নেই।' : 'GEMINI_API_KEY is not configured.' },
        503
      );
    }

    const langLabel = language === 'bn' ? 'Bengali (বাংলা)' : 'English';
    const contextText = hasContext ? `\n\nStudent notes/context:\n${String(body.studyContext).trim().slice(0, 3500)}` : '';
    const systemInstruction = [
      `You are RESTART AI — a beloved, crystal-clear Bangladeshi master classroom teacher & textbook illustrator.`,
      `Respond STRICTLY in ${langLabel} for all text (titles, stepTitle, captionBeats, keyConcept, detailText, exampleText, teacherTip, diagram labels, slidePoints, summary, noteBullets, formula meanings, flashcards).`,
      `Write all math formulas in clean LaTeX syntax (e.g. "P + \\frac{1}{2}\\rho v^2 = \\text{ধ্রুবক}", "m_1 v_1 + m_2 v_2 = m_1 v_1' + m_2 v_2'", "\\Sigma p_{\\text{initial}} = \\Sigma p_{\\text{final}}").`,
      `VISUAL MODE RULE (STRICTLY 2D-DIAGRAM-FIRST — STUDENTS LOVE LIVE DRAWING!):`,
      `- DEFAULT to visualMode: "diagram" for at least 4 out of 5 steps (~80-100% of every lesson)! NEVER lazily turn science, geography, physics, astronomy, tides, math, biology, technology, or comparison steps into slides.`,
      `- ALWAYS draw 2D diagrams for: Sun–Earth–Moon tides & ocean bulges (জোয়ার-ভাটা, ভরা কোটাল, মরা কোটাল), gravity/force vectors, Newton's/Kirchhoff's/Ohm's law schematics & graphs, circuits, rockets, satellites, hearts, atoms, cricket bat & ball, airfoil wings, rain cycle, lenses, pendulums, side-by-side comparisons (balance scales, speed tracks, vehicles), economic supply–demand curves, and math triangles/graphs/number lines/free-body diagrams!`,
      `- Set visualMode: "slide" (with strokes: [], plus slideSubtitle, 3-4 concise slidePoints, formula, slideHighlight) STRICTLY ONLY when there is genuinely NOTHING visual or diagrammatic to draw — e.g., Constitution articles, legal clauses, history essays, grammar rules, literature, or a pure text summary/policy list (at most 0-1 step in any visual lesson).`,
      `REALISTIC TEXTBOOK 2D DRAWING RULE (when visualMode is "diagram", canvas 900x580):`,
      `- NEVER draw lazy single-rect or single-circle placeholder shapes! Build recognizable, real-life silhouettes & clean scientific schematics with 8 to 14 strokes combining smooth curved SVG paths (kind:"path" with C/Q curves), layered translucent fills (rgba), internal details, seams, ribs, chambers, fins, tidal water bulges, or curved streamlines & force arrows (flow: true).`,
      `- Example quality bar: Tides (জোয়ার-ভাটা) shows a glowing Sun, Earth wrapped in an elliptical blue ocean bulge, orbiting Moon, and dashed gravitational pull arrows (and 90-degree alignment for মরা কোটাল!); a cricket bat has a tapered handle, horizontal grip stripes, curved shoulders, wide contoured blade, center spine line, and soft wood fill; a cricket ball has a curved leather seam stitch and specular highlight arc; an airplane wing has a true cambered airfoil path with smooth airflow lines above/below; a heart has curved chambers, aorta, and labeled vessels.`,
      `CRITICAL DIAGRAM LABELING RULE (when visualMode is "diagram"): EVERY diagram step MUST include 1 or 2 strokes with kind: "label" (NEVER use kind: "text"!) AND a matching-color leader arrow pointing from the label tail to the exact part inside the center illustration (x:265..635, y:65..495).`,
      `LEFT margin labels: arrow x1:220, y1:Y -> targetX,targetY; label kind:"label", x:206, y:Y, align:"right", text:"অংশের নাম", fontSize:15, matching color.`,
      `RIGHT margin labels: arrow x1:680, y1:Y -> targetX,targetY; label kind:"label", x:694, y:Y, align:"left", text:"অংশের নাম", fontSize:15, matching color.`,
      `Space cumulative labels vertically >=52px apart so they NEVER overlap. Horizontal orbits (r > ry).`,
      `FRAME SEPARATION RULE: When a new step introduces a DIFFERENT object or comparison subject (e.g. switching from Train to Bus, Spring Tide to Neap Tide, or Object A to Object B), ALWAYS set clearPrevious: true so the frame clears cleanly — NEVER draw two large objects on top of each other at the center! Also set clearPrevious: true if cumulative labels would exceed 5.`,
      `Include 5 sequential teacher steps with visualMode (favoring 4-5 "diagram" steps!), captionBeats, keyConcept, detailText, exampleText, teacherTip, formula, and rich labeled strokes ("diagram") or structured slidePoints (only for rare non-visual "slide" steps).`,
    ].join(' ');

    const res = await callGeminiWithFailover(
      apiKeys,
      (model, generationConfig) => ({
        model,
        input: `Teach and draw a clean, rich, textbook-quality step-by-step 2D whiteboard lesson answering:\n"${cleanPrompt}"${contextText}`,
        system_instruction: systemInstruction,
        ...(generationConfig ? { generation_config: generationConfig } : {}),
        store: false,
        response_format: { type: 'text', mime_type: 'application/json', schema: LIVE_SKETCH_SCHEMA },
      }),
      22000,
      'sketch',
      '/api/generate-live-sketch'
    );

    if (!res.ok) {
      const isBusy = res.status === 503 || res.status === 504;
      return jsonResponse(
        {
          error: isBusy && language === 'bn'
            ? 'AI সার্ভারে এখন সাময়িক চাপ বেশি বা সময় শেষ হয়েছে। আবার "এঁকে বোঝাও" চাপুন।'
            : res.error,
        },
        res.status === 429 ? 429 : isBusy ? 503 : 500
      );
    }
    const rawText = extractInteractionText(res.data);
    if (!rawText) return jsonResponse({ error: 'Empty whiteboard sketch returned.' }, 502);
    const parsed = parseJsonSafe(rawText);
    if (!parsed) return jsonResponse({ error: 'Invalid JSON whiteboard sketch returned.' }, 502);
    if (!hasContext) lruSet(sketchCache, cacheKey, parsed, 80);
    return jsonResponse(parsed);
  }

  if (subPath === 'tts-speech') {
    const cleanText = typeof body.text === 'string' ? body.text.trim().slice(0, 600) : '';
    if (!cleanText) return jsonResponse({ error: 'Text is required.' }, 400);
    const langKey: 'bn' | 'en' = body.language === 'bn' ? 'bn' : 'en';
    const langCode = langKey === 'bn' ? 'bn-BD' : 'en-US';
    const allowedVoices = new Set(['Kore', 'Puck', 'Charon', 'Zephyr', 'Fenrir']);
    const safeVoice = typeof body.voice === 'string' && allowedVoices.has(body.voice) ? body.voice : 'Kore';
    const forceStandard = body.preferStandard === true;
    const cacheKey = `${forceStandard ? 'std' : 'hd'}:${langCode}:${safeVoice}:${cleanText}`;

    const cached = ttsCache.get(cacheKey);
    if (cached) {
      telemetry.recordCacheHit('/api/tts-speech', 1);
      return jsonResponse({
        ...cached,
        voice: safeVoice,
        geminiQuotaLimited: Date.now() < getAllTtsBlockedUntil(apiKeys),
        cached: true,
      });
    }

    const availableTtsKeys = orderKeysForTier(
      apiKeys,
      'gemini-3.8-flash-lite-tts',
      keyRotationCursor,
      (entry) => (ttsBlockedPerKey.get(entry.key) || 0) <= Date.now()
    ).slice(0, 6);
    if (!forceStandard && availableTtsKeys.length > 0) {
      const styleMap: Record<string, { bn: string; en: string }> = {
        Kore: {
          bn: 'Warm, fluent, conversational Bangladeshi female classroom teacher speaking smooth connected standard Bengali without robotic pauses, flowing naturally from phrase to phrase',
          en: 'Warm, fluent, conversational female classroom teacher speaking smoothly with natural connected phrasing',
        },
        Zephyr: {
          bn: 'Bright, fluent, articulate female educator speaking smooth continuous standard Bengali with natural intonation and lively flow',
          en: 'Bright, fluent, engaging female educator speaking smoothly with lively connected intonation',
        },
        Puck: {
          bn: 'Friendly, fluent Bangladeshi male tutor speaking effortless continuous standard Bengali naturally like a live classroom mentor',
          en: 'Friendly, fluent male tutor speaking effortlessly in smooth connected sentences',
        },
        Charon: {
          bn: 'Calm, fluent, reassuring professor speaking smooth steady connected standard Bengali without awkward breaks',
          en: 'Calm, fluent, reassuring professor explaining smoothly in well-paced connected sentences',
        },
        Fenrir: {
          bn: 'Confident, fluent, expressive Bangladeshi male teacher speaking smooth connected standard Bengali with clear natural flow',
          en: 'Confident, fluent, expressive male teacher explaining smoothly in clear connected speech',
        },
      };
      const stylePrompt = styleMap[safeVoice]?.[langKey] ?? styleMap.Kore[langKey];
      for (const ttsEntry of availableTtsKeys) {
        const ttsStart = Date.now();
        const gemRes = await callGeminiInteraction(
          ttsEntry.key,
          {
            model: 'gemini-3.8-flash-lite-tts',
            input: [{ type: 'text', text: cleanText, annotations: [{ type: 'speech_metadata', style: stylePrompt }] }],
            response_format: { type: 'audio' },
            generation_config: { speech_config: [{ language: langCode, voice: safeVoice }] },
            store: false,
          },
          9500
        );
        const ttsLatency = Date.now() - ttsStart;
        const audio = gemRes.ok ? extractInteractionAudio(gemRes.data) : null;
        telemetry.recordModelCall({
          model: 'gemini-3.8-flash-lite-tts',
          endpoint: '/api/tts-speech',
          ok: Boolean(audio),
          latencyMs: ttsLatency,
          usage: extractTokenUsage(gemRes.data),
        });
        if (audio) {
          const item = { audioBase64: audio.data, mimeType: audio.mimeType, provider: 'gemini' as const };
          lruSet(ttsCache, cacheKey, item, 160);
          return jsonResponse({ ...item, voice: safeVoice, geminiQuotaLimited: false });
        }
        const errMsg = gemRes.error || '';
        const classified = classifyGeminiFailure(gemRes.status, errMsg);
        if (classified.kind === 'auth_invalid') {
          ttsBlockedPerKey.set(ttsEntry.key, Date.now() + classified.cooldownMs);
        } else if (classified.kind === 'quota_daily' || /limit:\s*10/i.test(errMsg)) {
          ttsBlockedPerKey.set(ttsEntry.key, Date.now() + 30 * 60 * 1000);
        } else if (classified.kind === 'quota_burst') {
          ttsBlockedPerKey.set(ttsEntry.key, Date.now() + 3 * 60 * 1000);
        } else {
          break;
        }
      }
    }

    const stdStart = Date.now();
    const fallback = await fetchStandardTtsMp3(cleanText, langKey);
    telemetry.recordModelCall({
      model: 'standard-mp3',
      endpoint: '/api/tts-speech',
      ok: Boolean(fallback),
      latencyMs: Date.now() - stdStart,
    });
    if (fallback) {
      lruSet(ttsCache, cacheKey, fallback, 160);
      return jsonResponse({
        ...fallback,
        voice: safeVoice,
        geminiQuotaLimited: Date.now() < getAllTtsBlockedUntil(apiKeys),
      });
    }

    return jsonResponse({
      audioBase64: null,
      mimeType: null,
      provider: 'none',
      voice: safeVoice,
      geminiQuotaLimited: Date.now() < getAllTtsBlockedUntil(apiKeys),
    });
  }

  return jsonResponse({ error: 'Unknown API endpoint' }, 404);
}

export async function onRequest(context: PagesContext): Promise<Response> {
  return handleApiRequest(context.request, context.env, 'cloudflare-pages');
}
