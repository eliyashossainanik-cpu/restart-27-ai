import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import {
  classifyGeminiFailure,
  getModelTiersForTask,
  orderKeysForTier,
  parseApiKeyPool,
  type TaskKind,
} from './functions/lib/keyRouter.ts';
import { createRuntimeTelemetry, extractTokenUsage } from './functions/lib/telemetry.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Rate limits: burst protection per minute. Daily cap applies only if DAILY_GEN_LIMIT > 0 is configured.
// Shared cache hits never count against usage.
const DAILY_GEN_LIMIT = Number(process.env.DAILY_GEN_LIMIT || 0);
const BURST_WINDOW_MS = 60_000;
const BURST_LIMIT_AI = 24;
const BURST_LIMIT_TTS = 60;
const MAX_RATE_BUCKETS = 5000;

type BurstBucket = { count: number; resetAt: number };
type DailyBucket = { count: number; dateKey: string };

const burstBuckets = new Map<string, BurstBucket>();
const dailyBuckets = new Map<string, DailyBucket>();

function getUtcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function isUnsafeEducationalPrompt(text: string): boolean {
  return /\b(porn|porno|pornography|xxx|hentai|xvideos|xnxx|onlyfans|nude|nudity|naked|sex video|sex kivabe|blowjob|masturbat|fuck|bitch|dick|pussy)\b/i.test(
    text
  );
}

function getClientIp(req: Request): string {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim().slice(0, 64);
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

// Extracts a hashed rate-limit bucket key from a well-formed Bearer JWT's subject claim.
// This is strictly for fair rate-limit partitioning (never used to grant admin privileges).
function getRateLimitIdentity(req: Request): string {
  const ip = getClientIp(req);
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    const parts = token.split('.');
    if (parts.length === 3 && token.length < 4096) {
      try {
        const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
          sub?: unknown;
          exp?: unknown;
        };
        if (
          typeof payload.sub === 'string' &&
          payload.sub.length >= 6 &&
          payload.sub.length <= 128 &&
          typeof payload.exp === 'number' &&
          payload.exp * 1000 > Date.now()
        ) {
          const digest = crypto.createHash('sha256').update(payload.sub).digest('hex').slice(0, 16);
          return `u:${digest}`;
        }
      } catch {
        // Malformed token — fall back to IP bucket silently without logging token
      }
    }
  }
  return `ip:${crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16)}`;
}

function pruneMap<K, V>(map: Map<K, V>, maxEntries: number): void {
  if (map.size <= maxEntries) return;
  const toDelete = map.size - maxEntries;
  let removed = 0;
  for (const key of map.keys()) {
    map.delete(key);
    removed++;
    if (removed >= toDelete) break;
  }
}

function checkBurstLimit(
  key: string,
  maxRequests: number
): { allowed: boolean; used: number; remaining: number; retryAfterSec: number; resetAt: number } {
  const now = Date.now();
  const existing = burstBuckets.get(key);
  if (!existing || now >= existing.resetAt) {
    const resetAt = now + BURST_WINDOW_MS;
    burstBuckets.set(key, { count: 1, resetAt });
    pruneMap(burstBuckets, MAX_RATE_BUCKETS);
    return { allowed: true, used: 1, remaining: maxRequests - 1, retryAfterSec: 0, resetAt };
  }
  if (existing.count >= maxRequests) {
    return {
      allowed: false,
      used: existing.count,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      resetAt: existing.resetAt,
    };
  }
  existing.count += 1;
  return {
    allowed: true,
    used: existing.count,
    remaining: Math.max(0, maxRequests - existing.count),
    retryAfterSec: 0,
    resetAt: existing.resetAt,
  };
}

function peekBurstLimit(
  key: string,
  maxRequests: number
): { used: number; limit: number; remaining: number; resetAt: number | null; retryAfterSec: number } {
  const now = Date.now();
  const existing = burstBuckets.get(key);
  if (!existing || now >= existing.resetAt) {
    return { used: 0, limit: maxRequests, remaining: maxRequests, resetAt: null, retryAfterSec: 0 };
  }
  const used = Math.min(existing.count, maxRequests);
  return {
    used,
    limit: maxRequests,
    remaining: Math.max(0, maxRequests - used),
    resetAt: existing.resetAt,
    retryAfterSec: used > 0 ? Math.max(1, Math.ceil((existing.resetAt - now) / 1000)) : 0,
  };
}

function getNextUtcMidnightMs(): number {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0);
}

function checkDailyQuota(identity: string, consume = false): { allowed: boolean; used: number; remaining: number } {
  const dateKey = getUtcDateKey();
  const existing = dailyBuckets.get(identity);
  if (!existing || existing.dateKey !== dateKey) {
    const used = consume ? 1 : 0;
    if (consume) {
      dailyBuckets.set(identity, { count: 1, dateKey });
      pruneMap(dailyBuckets, MAX_RATE_BUCKETS);
    }
    const remaining = DAILY_GEN_LIMIT > 0 ? Math.max(0, DAILY_GEN_LIMIT - used) : 999999;
    return { allowed: true, used, remaining };
  }
  if (DAILY_GEN_LIMIT > 0 && existing.count >= DAILY_GEN_LIMIT) {
    return { allowed: false, used: existing.count, remaining: 0 };
  }
  if (consume) existing.count += 1;
  return {
    allowed: true,
    used: existing.count,
    remaining: DAILY_GEN_LIMIT > 0 ? Math.max(0, DAILY_GEN_LIMIT - existing.count) : 999999,
  };
}

function isAllowedOrigin(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // Same-origin curl / server-to-server / native clients
  try {
    const parsed = new URL(origin);
    const forwardedHost = req.headers['x-forwarded-host'];
    const host = (typeof forwardedHost === 'string' ? forwardedHost.split(',')[0] : req.headers.host || '').trim();
    if (!host) return true;
    return parsed.host === host || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

type KeyClientEntry = {
  key: string;
  preferredModel?: string;
  main: GoogleGenAI;
  audio: GoogleGenAI;
  cooldownByModel: Map<string, number>;
  ttsBlockedUntil: number;
};

function getEnvKeyNames(): string[] {
  const names: string[] = [];
  for (const key of Object.keys(process.env)) {
    if (/^GEMINI_API_KEYS?(?:_\d+)?$/i.test(key) && typeof process.env[key] === 'string' && process.env[key]!.trim().length > 0) {
      names.push(key);
    }
  }
  return names.sort();
}

function loadApiKeyPool() {
  const rawValues: (string | undefined)[] = [process.env.GEMINI_API_KEY, process.env.GEMINI_API_KEYS];
  for (let i = 2; i <= 20; i++) {
    rawValues.push(process.env[`GEMINI_API_KEYS_${i}`]);
  }
  for (let i = 2; i <= 50; i++) {
    rawValues.push(process.env[`GEMINI_API_KEY_${i}`]);
  }
  for (const name of getEnvKeyNames()) {
    const v = process.env[name];
    if (v && !rawValues.includes(v)) {
      rawValues.push(v);
    }
  }
  return parseApiKeyPool(rawValues, 2000);
}

const serverTelemetry = createRuntimeTelemetry();

const keyPool: KeyClientEntry[] = loadApiKeyPool().map((parsed) => ({
  key: parsed.key,
  preferredModel: parsed.preferredModel,
  main: new GoogleGenAI({
    apiKey: parsed.key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  }),
  audio: new GoogleGenAI({
    apiKey: parsed.key,
    apiVersion: 'v1beta',
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  }),
  cooldownByModel: new Map<string, number>(),
  ttsBlockedUntil: 0,
}));

let serverKeyCursor = 0;

function getAllTtsBlockedUntil(): number {
  if (keyPool.length === 0) return 0;
  return Math.min(...keyPool.map((e) => e.ttsBlockedUntil));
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

async function runWithMainKeyFailover<T extends { output_text?: string }>(
  fn: (client: GoogleGenAI, model: string, generationConfig?: { thinking_level: 'low' | 'medium' | 'minimal' }) => Promise<T>,
  task: TaskKind = 'teach',
  endpoint = '/api/teach'
): Promise<T> {
  if (keyPool.length === 0) {
    throw new Error('GEMINI_API_KEY is not configured.');
  }
  const now = Date.now();
  const cursor = serverKeyCursor;
  serverKeyCursor = (serverKeyCursor + 1) % keyPool.length;
  const tiers = getModelTiersForTask(task);

  let lastErr: unknown;
  let attemptedAny = false;
  let totalAttempts = 0;
  const maxTotalAttempts = 18;
  const maxPerTier = 8;

  for (const tier of tiers) {
    if (totalAttempts >= maxTotalAttempts) break;
    const readyEntries = orderKeysForTier(
      keyPool,
      tier.model,
      cursor,
      (e) => (e.cooldownByModel.get(tier.model) || 0) <= now
    );
    if (readyEntries.length === 0) continue;

    let tierAttempts = 0;
    for (const entry of readyEntries) {
      if (tierAttempts >= maxPerTier || totalAttempts >= maxTotalAttempts) break;
      attemptedAny = true;
      tierAttempts++;
      totalAttempts++;
      const genConfig = tier.thinkingLevel ? { thinking_level: tier.thinkingLevel } : undefined;
      const callStart = Date.now();
      try {
        const res = await fn(entry.main, tier.model, genConfig);
        const latencyMs = Date.now() - callStart;
        const hasText = Boolean(res.output_text?.trim());
        serverTelemetry.recordModelCall({
          model: tier.model,
          endpoint,
          ok: hasText,
          latencyMs,
          usage: extractTokenUsage(res),
        });
        if (hasText) {
          return res;
        }
        entry.cooldownByModel.set(tier.model, Date.now() + 30_000);
        lastErr = new Error(`Empty output from ${tier.model}`);
      } catch (err: unknown) {
        serverTelemetry.recordModelCall({
          model: tier.model,
          endpoint,
          ok: false,
          latencyMs: Date.now() - callStart,
        });
        lastErr = err;
        const msg = err instanceof Error ? err.message : '';
        const statusMatch = msg.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
        const status = statusMatch ? Number(statusMatch[1]) : 500;
        const classified = classifyGeminiFailure(status, msg);
        if (!classified.retryable) {
          throw err;
        }
        if (classified.kind === 'auth_invalid') {
          for (const t of tiers) {
            entry.cooldownByModel.set(t.model, Date.now() + classified.cooldownMs);
          }
        } else {
          entry.cooldownByModel.set(tier.model, Date.now() + classified.cooldownMs);
        }
      }
    }
  }

  if (!attemptedAny) {
    const fallbackTier = tiers[0];
    const genConfig = fallbackTier.thinkingLevel ? { thinking_level: fallbackTier.thinkingLevel } : undefined;
    const callStart = Date.now();
    try {
      const res = await fn(keyPool[cursor % keyPool.length].main, fallbackTier.model, genConfig);
      serverTelemetry.recordModelCall({
        model: fallbackTier.model,
        endpoint,
        ok: Boolean(res.output_text?.trim()),
        latencyMs: Date.now() - callStart,
        usage: extractTokenUsage(res),
      });
      return res;
    } catch (err: unknown) {
      serverTelemetry.recordModelCall({
        model: fallbackTier.model,
        endpoint,
        ok: false,
        latencyMs: Date.now() - callStart,
      });
      throw err;
    }
  }
  throw lastErr;
}

// Note: TTS caching & per-key quota circuit breaker live next to /api/tts-speech.

const TUTOR_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Short lesson headline' },
    reply: {
      type: 'string',
      description: 'Clear step-by-step explanation as a skilled warm teacher (2-4 concise sentences)',
    },
    switchView: {
      type: 'string',
      description: 'Optional workspace tab to focus: video | whiteboard | notes',
    },
    boardCommands: {
      type: 'array',
      description: 'Structured whiteboard drawing commands to illustrate the answer',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', description: 'heading | node | arrow | formula | bullet | callout' },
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
    noteBullets: {
      type: 'array',
      items: { type: 'string' },
    },
    formulas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          expression: { type: 'string' },
          meaning: { type: 'string' },
        },
        required: ['expression', 'meaning'],
      },
    },
    flashcards: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          front: { type: 'string' },
          back: { type: 'string' },
        },
        required: ['front', 'back'],
      },
    },
  },
  required: ['title', 'reply', 'boardCommands', 'noteBullets', 'formulas', 'flashcards'],
};

const VALID_VIEWS = new Set(['video', 'whiteboard', 'notes']);

function sanitizeBase64Image(dataUrl?: string): { mimeType: string; data: string } | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  if (match[2].length > 6_000_000) return null;
  return { mimeType: match[1], data: match[2] };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Baseline security headers (no X-Frame-Options so AI Studio preview iframe works properly)
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });

  // API-specific hardening: strict non-framing CSP, no-store cache, same-origin guard
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    if (req.method !== 'GET' && req.method !== 'HEAD' && !isAllowedOrigin(req)) {
      res.status(403).json({ error: 'Cross-origin API request rejected.' });
      return;
    }
    next();
  });

  app.use(express.json({ limit: '8mb' }));

  // Clean JSON parse / size error handling without exposing stack traces
  app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, next: NextFunction) => {
    if (err?.type === 'entity.too.large') {
      res.status(413).json({ error: 'Request payload is too large.' });
      return;
    }
    if (err instanceof SyntaxError && 'status' in err && err.status === 400) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    next(err);
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    const now = Date.now();
    const snap = serverTelemetry.getSnapshot({
      totalKeys: keyPool.length,
      countReadyKeysForModel: (model) => {
        if (model === 'gemini-3.8-flash-lite-tts') {
          return keyPool.filter((e) => e.ttsBlockedUntil <= now).length;
        }
        return keyPool.filter((e) => (e.cooldownByModel.get(model) || 0) <= now).length;
      },
    });
    res.json({
      ok: true,
      hasApiKey: keyPool.length > 0,
      keyPoolSize: keyPool.length,
      envKeyNames: getEnvKeyNames(),
      modelPool: getModelTiersForTask('sketch').map((t) => t.model),
      dailyLimit: DAILY_GEN_LIMIT > 0 ? DAILY_GEN_LIMIT : null,
      runtime: 'node-express',
      telemetry: snap,
    });
  });

  app.get('/api/quota', (req: Request, res: Response) => {
    const identity = getRateLimitIdentity(req);
    const daily = checkDailyQuota(identity, false);
    const aiBurst = peekBurstLimit(`ai:${identity}`, BURST_LIMIT_AI);
    const ttsBurst = peekBurstLimit(`tts:${identity}`, BURST_LIMIT_TTS);
    const now = Date.now();
    const ttsUntil = getAllTtsBlockedUntil();
    res.json({
      dailyLimit: DAILY_GEN_LIMIT > 0 ? DAILY_GEN_LIMIT : null,
      used: daily.used,
      remaining: daily.remaining,
      dateKey: getUtcDateKey(),
      dailyResetAt: getNextUtcMidnightMs(),
      aiBurstUsed: aiBurst.used,
      aiBurstLimit: aiBurst.limit,
      aiBurstRemaining: aiBurst.remaining,
      aiResetAt: aiBurst.resetAt,
      aiRetryAfterSec: aiBurst.retryAfterSec,
      ttsBurstUsed: ttsBurst.used,
      ttsBurstLimit: ttsBurst.limit,
      ttsBurstRemaining: ttsBurst.remaining,
      ttsResetAt: ttsBurst.resetAt,
      geminiTtsLimitedUntil: ttsUntil > now ? ttsUntil : null,
      serverNow: now,
    });
  });

  app.post('/api/teach', async (req: Request, res: Response) => {
    try {
      const { prompt, language, activeModel, studyContext, boardImage } = req.body ?? {};
      const identity = getRateLimitIdentity(req);
      const burst = checkBurstLimit(`ai:${identity}`, BURST_LIMIT_AI);
      res.setHeader('X-RateLimit-Remaining', String(burst.remaining));
      if (!burst.allowed) {
        res.setHeader('Retry-After', String(burst.retryAfterSec));
        res.status(429).json({
          error:
            language === 'bn'
              ? `মিনিটের AI প্রশ্ন লিমিট (${BURST_LIMIT_AI}টি) পূর্ণ হয়েছে। ${burst.retryAfterSec} সেকেন্ড পর আবার প্রশ্ন করতে পারবে।`
              : `Minute limit (${BURST_LIMIT_AI} requests) reached. You can ask again in ${burst.retryAfterSec}s.`,
          retryAfterSec: burst.retryAfterSec,
          resetAt: burst.resetAt,
        });
        return;
      }
      const daily = checkDailyQuota(identity, false);
      if (!daily.allowed) {
        const dailyResetAt = getNextUtcMidnightMs();
        res.status(429).json({
          error:
            language === 'bn'
              ? `আজকের দৈনিক লিমিট (${DAILY_GEN_LIMIT}টি) পূর্ণ হয়েছে। আগামীকাল আবার নতুন লিমিট চালু হবে।`
              : `Daily limit (${DAILY_GEN_LIMIT}) reached. Your quota resets tomorrow.`,
          dailyResetAt,
        });
        return;
      }

      const cleanPrompt = typeof prompt === 'string' ? prompt.trim().slice(0, 2000) : '';
      if (!cleanPrompt) {
        res.status(400).json({ error: 'Please provide a question or topic.' });
        return;
      }
      if (isUnsafeEducationalPrompt(cleanPrompt)) {
        res.status(400).json({
          error:
            language === 'bn'
              ? 'RESTART AI শুধুমাত্র পড়াশোনা ও শিক্ষামূলক প্রশ্নের জন্য তৈরি। অনুগ্রহ করে একটি শিক্ষামূলক প্রশ্ন লিখুন।'
              : 'RESTART AI is strictly for educational learning. Please ask an academic or science question.',
        });
        return;
      }

      if (keyPool.length === 0) {
        res.status(503).json({
          error:
            language === 'bn'
              ? 'GEMINI_API_KEY সেট করা নেই। Settings > Secrets প্যানেলে API key যাচাই করুন।'
              : 'GEMINI_API_KEY is not configured. Please check your key in Settings > Secrets.',
        });
        return;
      }

      const langLabel = language === 'bn' ? 'Bengali (বাংলা)' : 'English';
      const contextSnippet =
        typeof studyContext === 'string' && studyContext.trim()
          ? `\n\nStudent Study Material Context:\n${studyContext.trim().slice(0, 4000)}`
          : '';

      const systemInstruction = [
        `You are RESTART AI, a warm, crystal-clear interactive 2D whiteboard teacher.`,
        `Respond strictly in ${langLabel} for all text fields (title, reply, boardCommands text/subtext, noteTitle, noteBullets, formula meanings, flashcards). Keep math/scientific formulas in clean symbolic notation.`,
        `Always build 1 heading, 3 concise connected diagram nodes (ids n1, n2, n3) with 2 arrows (n1->n2, n2->n3), optionally 1 formula, 1-2 bullets, and 1 callout in boardCommands so the live whiteboard draws a helpful visual diagram automatically.`,
        `Also include 2-3 concise study note bullets, 1-2 formulas if relevant, and 1-2 flashcards.`,
      ].join(' ');

      const userPromptText = `${cleanPrompt}${contextSnippet}`;
      const imagePayload = sanitizeBase64Image(boardImage);

      const inputContent = imagePayload
        ? [
            {
              type: 'image' as const,
              mime_type: imagePayload.mimeType,
              data: imagePayload.data,
            },
            {
              type: 'text' as const,
              text: `${userPromptText}\n(The attached image shows the student's current whiteboard sketch—read and respond to it directly.)`,
            },
          ]
        : userPromptText;

      const interaction = await runWithMainKeyFailover(
        (client, model, generationConfig) =>
          client.interactions.create({
            model,
            input: inputContent,
            system_instruction: systemInstruction,
            ...(generationConfig ? { generation_config: generationConfig } : {}),
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: TUTOR_RESPONSE_SCHEMA,
            },
          }),
        'teach',
        '/api/teach'
      );
      const updatedDaily = checkDailyQuota(identity, true);
      res.setHeader('X-DailyLimit-Remaining', String(updatedDaily.remaining));

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'The tutor returned an empty response. Please try again.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      const safeResponse = {
        title: typeof parsed.title === 'string' ? parsed.title : cleanPrompt.slice(0, 60),
        reply: typeof parsed.reply === 'string' ? parsed.reply : '',
        switchView: VALID_VIEWS.has(parsed.switchView) ? parsed.switchView : undefined,
        boardCommands: Array.isArray(parsed.boardCommands) ? parsed.boardCommands.slice(0, 14) : [],
        noteTitle: typeof parsed.noteTitle === 'string' ? parsed.noteTitle : parsed.title,
        noteBullets: Array.isArray(parsed.noteBullets)
          ? parsed.noteBullets.filter((b: unknown) => typeof b === 'string').slice(0, 8)
          : [],
        formulas: Array.isArray(parsed.formulas) ? parsed.formulas.slice(0, 5) : [],
        flashcards: Array.isArray(parsed.flashcards) ? parsed.flashcards.slice(0, 5) : [],
        quota: {
          dailyLimit: DAILY_GEN_LIMIT,
          used: updatedDaily.used,
          remaining: updatedDaily.remaining,
        },
      };

      res.json(safeResponse);
    } catch (err: unknown) {
      console.error('/api/teach error:', err);
      const message = err instanceof Error ? err.message : 'Tutor request failed.';
      const status =
        message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
          ? 429
          : message.includes('403') || message.includes('API_KEY_INVALID')
            ? 403
            : 500;
      const safeError =
        status === 429
          ? 'AI quota temporarily reached. Please try again shortly.'
          : status === 403
            ? 'AI service authorization failed.'
            : 'Unable to process tutor request right now.';
      res.status(status).json({ error: safeError });
    }
  });

  const VIDEO_LESSON_SCHEMA = {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Short engaging title for the explainer video' },
      summary: { type: 'string', description: '1-2 sentence overview of the concept' },
      scenes: {
        type: 'array',
        description: '3 to 5 sequential animated 3D video scenes explaining the random question step by step',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            title: { type: 'string', description: 'Scene heading (e.g. 1. Evaporation)' },
            narration: {
              type: 'string',
              description: 'Natural warm teacher voiceover narration (2-3 clear sentences spoken aloud)',
            },
            durationSec: { type: 'number', description: '6 to 10 seconds' },
            backdropColor: {
              type: 'string',
              description: 'Hex color matching mood (#EFF6FF, #EEF2FF, #F0FDF4, #FFF7ED, #F2F0EA, or #0F172A for space)',
            },
            cameraAngle: { type: 'string', description: 'hero | orbit | top | closeup | side' },
            equation: { type: 'string', description: 'Optional concise math/science equation' },
            keyPoints: { type: 'array', items: { type: 'string' } },
            objects: {
              type: 'array',
              description: '3 to 6 distinct 3D objects placed clearly across x in [-3.5..3.5], y in [-2..2.2], z in [-1.5..1.5]',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  label: { type: 'string', description: 'Short visible 3D label for this object' },
                  shape: {
                    type: 'string',
                    description:
                      'earth | sun | satellite | rocket | station | orbit_ring | leaf | atom | sphere | box | cylinder | cone | torus | capsule | octahedron | cloud | ring | wave',
                  },
                  color: { type: 'string', description: 'Vibrant readable hex color like #0284C7' },
                  position: { type: 'array', items: { type: 'number' } },
                  scale: { type: 'array', items: { type: 'number' } },
                  rotation: { type: 'array', items: { type: 'number' } },
                  animation: {
                    type: 'string',
                    description: 'none | spin | float | bounce | pulse | rise | orbit | slide | expand',
                  },
                  animSpeed: { type: 'number' },
                  emissive: { type: 'boolean' },
                  opacity: { type: 'number' },
                },
                required: ['id', 'label', 'shape', 'color', 'position', 'scale', 'animation'],
              },
            },
            flows: {
              type: 'array',
              description: '1 to 4 animated glowing particle streams connecting objects (fromId -> toId)',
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
          properties: {
            expression: { type: 'string' },
            meaning: { type: 'string' },
          },
          required: ['expression', 'meaning'],
        },
      },
      flashcards: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            front: { type: 'string' },
            back: { type: 'string' },
          },
          required: ['front', 'back'],
        },
      },
    },
    required: ['title', 'summary', 'scenes', 'noteBullets', 'formulas', 'flashcards'],
  };

  const videoLessonCache = new Map<string, Record<string, unknown>>();

  app.post('/api/generate-lesson-video', async (req: Request, res: Response) => {
    try {
      const { prompt, language, studyContext } = req.body ?? {};
      const cleanPrompt = typeof prompt === 'string' ? prompt.trim().slice(0, 1500) : '';
      if (!cleanPrompt) {
        res.status(400).json({ error: 'Please enter a question to generate a video lesson.' });
        return;
      }

      const hasContext = typeof studyContext === 'string' && studyContext.trim().length > 0;
      const cacheKey = normalizeServerCacheKey(language === 'bn' ? 'bn' : 'en', cleanPrompt);
      if (!hasContext && videoLessonCache.has(cacheKey)) {
        const hit = videoLessonCache.get(cacheKey)!;
        // Refresh LRU order — cache hits do NOT consume quota or rate limit
        videoLessonCache.delete(cacheKey);
        videoLessonCache.set(cacheKey, hit);
        serverTelemetry.recordCacheHit('/api/generate-lesson-video', 1);
        res.json({ ...hit, cached: true });
        return;
      }

      const identity = getRateLimitIdentity(req);
      const burst = checkBurstLimit(`ai:${identity}`, BURST_LIMIT_AI);
      res.setHeader('X-RateLimit-Remaining', String(burst.remaining));
      if (!burst.allowed) {
        res.setHeader('Retry-After', String(burst.retryAfterSec));
        res.status(429).json({
          error:
            language === 'bn'
              ? `মিনিটের AI প্রশ্ন লিমিট (${BURST_LIMIT_AI}টি) পূর্ণ হয়েছে। ${burst.retryAfterSec} সেকেন্ড পর আবার চেষ্টা করো।`
              : `Minute limit (${BURST_LIMIT_AI} requests) reached. Try again in ${burst.retryAfterSec}s.`,
          retryAfterSec: burst.retryAfterSec,
          resetAt: burst.resetAt,
        });
        return;
      }

      const daily = checkDailyQuota(identity, false);
      if (!daily.allowed) {
        res.status(429).json({
          error:
            language === 'bn'
              ? `আজকের দৈনিক লিমিট (${DAILY_GEN_LIMIT}টি) পূর্ণ হয়েছে। আগামীকাল আবার নতুন লিমিট চালু হবে।`
              : `Daily limit (${DAILY_GEN_LIMIT}) reached. Your quota resets tomorrow.`,
        });
        return;
      }

      if (keyPool.length === 0) {
        res.status(503).json({
          error:
            language === 'bn'
              ? 'GEMINI_API_KEY সেট করা নেই। Settings > Secrets প্যানেলে API key যাচাই করুন।'
              : 'GEMINI_API_KEY is not configured. Please check your key in Settings > Secrets.',
        });
        return;
      }

      const langLabel = language === 'bn' ? 'Bengali (বাংলা)' : 'English';
      const contextText =
        typeof studyContext === 'string' && studyContext.trim()
          ? `\n\nExtra study context:\n${studyContext.trim().slice(0, 3500)}`
          : '';

      const systemInstruction = [
        `You are RESTART AI, an elite 3D educational video director like 3Blue1Brown and Kurzgesagt.`,
        `For ANY random question asked by the student, design a completely original, crystal-clear 4-scene animated 3D explainer video blueprint.`,
        `Write ALL titles, narration, object labels, keyPoints, summary, noteBullets, formula meanings, and flashcards in ${langLabel}. Keep equations symbolic.`,
        `Use creative spatial layouts: place 3 to 5 clear 3D objects spaced well apart (x in [-3.2, 3.2], y in [-1.8, 2.2], z in [-0.8, 0.8]) so labels never overlap. Prefer realistic composite shapes (earth, sun, satellite, rocket, station, orbit_ring, leaf, atom) whenever matching space/physics/biology, and primitives (cloud, wave, cone, cylinder, capsule, sphere, box) for other concepts! Always use orbit_ring for horizontal orbital paths.`,
        `Connect objects with glowing particle flows showing cause-and-effect motion. Use vibrant readable colors and sleek backdrops (#090D16 for space/astronomy/physics, #EFF6FF, #EEF2FF, #F0FDF4, #FFF7ED).`,
      ].join(' ');

      const interaction = await runWithMainKeyFailover(
        (client, model, generationConfig) =>
          client.interactions.create({
            model,
            input: `Create a 4-scene animated 3D video lesson answering this exact question:\n"${cleanPrompt}"${contextText}`,
            system_instruction: systemInstruction,
            ...(generationConfig ? { generation_config: generationConfig } : {}),
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: VIDEO_LESSON_SCHEMA,
            },
          }),
        'video',
        '/api/generate-lesson-video'
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'The video director returned an empty blueprint.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      const updatedDaily = checkDailyQuota(identity, true);
      res.setHeader('X-DailyLimit-Remaining', String(updatedDaily.remaining));
      if (!hasContext) {
        if (videoLessonCache.size >= 40) {
          const oldest = videoLessonCache.keys().next().value;
          if (oldest) videoLessonCache.delete(oldest);
        }
        videoLessonCache.set(cacheKey, parsed);
      }
      res.json(parsed);
    } catch (err: unknown) {
      console.error('/api/generate-lesson-video error:', err);
      const message = err instanceof Error ? err.message : 'Failed to generate video lesson.';
      const status =
        message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
          ? 429
          : message.includes('403') || message.includes('API_KEY_INVALID')
            ? 403
            : 500;
      const safeError =
        status === 429
          ? 'AI quota temporarily reached. Please try again shortly.'
          : status === 403
            ? 'AI service authorization failed.'
            : 'Unable to generate video lesson right now.';
      res.status(status).json({ error: safeError });
    }
  });

  const LIVE_SKETCH_SCHEMA = {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Short engaging question/topic headline' },
      subjectTag: { type: 'string', description: 'Short category label like প্রশ্ন ও উত্তর or Physics' },
      summary: { type: 'string', description: '1-2 sentence overview' },
      steps: {
        type: 'array',
        description:
          '5 sequential drawing steps on a spacious 900x580 graph-paper whiteboard. Keep diagrams uncluttered; use clearPrevious: true when switching to a fresh graph or formula breakdown in steps 4-5 if cumulative labels exceed 6.',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            stepTitle: { type: 'string', description: 'Short 2-3 word step name shown next to 2D Board badge' },
            captionBeats: {
              type: 'array',
              description: '2 to 3 clear, natural spoken teacher sentences (what it is -> why/how it happens -> quick takeaway)',
              items: { type: 'string' },
            },
            noteText: { type: 'string' },
            keyConcept: { type: 'string', description: 'Crisp 1-line core principle for this step' },
            detailText: { type: 'string', description: 'Clear structured 2-3 sentence textbook explanation' },
            exampleText: { type: 'string', description: 'Short relatable real-world example (everyday or Bangladesh context)' },
            formula: { type: 'string', description: 'Optional clean symbolic formula' },
            teacherTip: { type: 'string', description: 'Short memorable teacher tip or exam shortcut in conversational tone' },
            clearPrevious: { type: 'boolean' },
            visualMode: {
              type: 'string',
              description:
                'DEFAULT to "diagram" for ~80-100% of steps (target at least 4 of 5 steps as "diagram"). Draw EVERY science, physics, astronomy, geography, tides (Sun-Earth-Moon), gravity, forces, vectors, circuits, biology, math (triangles, graphs, number lines, curves, free-body diagrams), technology, vehicles, and comparison step as a 2D "diagram"! Use "slide" ONLY (at most 0-1 step in a visual lesson) when there is genuinely NOTHING visual/diagrammatic to draw — e.g. Constitution articles, legal clauses, history essays, grammar rules, literature, or pure text policy lists.',
            },
            slideSubtitle: { type: 'string' },
            slidePoints: { type: 'array', items: { type: 'string' } },
            slideHighlight: { type: 'string' },
            strokes: {
              type: 'array',
              description:
                'ALWAYS draw 8 to 14 crisp, textbook-quality multi-part vector strokes in 900x580 space for visualMode "diagram" (smooth curved SVG paths, layered fills, internal details, force/flow arrows — NEVER cop out with [] for tides, astronomy, physics, forces, math graphs, laws, or comparisons!). Leave [] ONLY when visualMode is "slide" for truly non-visual text topics. Every margin leader arrow MUST have its matching-color kind:"label" at y = arrow.y1. MAX 2 short labels per step.',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  kind: {
                    type: 'string',
                    description: 'line | arrow | rect | circle | ellipse | polyline | polygon | curve | path | label',
                  },
                  color: {
                    type: 'string',
                    description: 'Semantic hex ink: #1D4ED8 (main frame), #0284C7 (water/sky/orbit), #B45309 (energy/fuel/sun), #DC2626 (force/heat/blood), #9D174D (core/chamber/satellite), #15803D (thrust/earth land/output), #7C3AED (waves/orbit/field), #1E293B (text)',
                  },
                  fill: { type: 'string', description: 'Soft pastel rgba fill like rgba(29,78,216,0.10)' },
                  dashed: { type: 'boolean' },
                  flow: { type: 'boolean', description: 'True to animate moving dashes along orbits, radio waves, currents, or arrows after drawing' },
                  strokeWidth: { type: 'number' },
                  x1: { type: 'number' },
                  y1: { type: 'number' },
                  x2: { type: 'number' },
                  y2: { type: 'number' },
                  cx: { type: 'number' },
                  cy: { type: 'number' },
                  x: { type: 'number' },
                  y: { type: 'number' },
                  width: { type: 'number' },
                  height: { type: 'number' },
                  rx: { type: 'number' },
                  r: { type: 'number' },
                  ry: { type: 'number' },
                  points: {
                    type: 'array',
                    items: { type: 'array', items: { type: 'number' } },
                  },
                  d: {
                    type: 'string',
                    description: 'Valid SVG path string (M, L, Q, C, H, V, Z) inside 900x580 for organic shapes like continents, parabolic dish, radio waves, clouds, gears, or flames',
                  },
                  text: { type: 'string' },
                  fontSize: { type: 'number' },
                  align: { type: 'string', description: 'left | center | right' },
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
          properties: {
            expression: { type: 'string' },
            meaning: { type: 'string' },
          },
          required: ['expression', 'meaning'],
        },
      },
      flashcards: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            front: { type: 'string' },
            back: { type: 'string' },
          },
          required: ['front', 'back'],
        },
      },
    },
    required: ['title', 'subjectTag', 'summary', 'steps', 'noteBullets', 'formulas', 'flashcards'],
  };

  // Shared LRU lesson cache (max 80) — slashes API calls per user for popular topics
  const sketchCache = new Map<string, Record<string, unknown>>();

  app.post('/api/generate-live-sketch', async (req: Request, res: Response) => {
    try {
      const { prompt, language, studyContext } = req.body ?? {};
      const cleanPrompt = typeof prompt === 'string' ? prompt.trim().slice(0, 1500) : '';
      if (!cleanPrompt) {
        res.status(400).json({ error: 'Please ask a question to sketch.' });
        return;
      }
      if (isUnsafeEducationalPrompt(cleanPrompt)) {
        res.status(400).json({
          error:
            language === 'bn'
              ? 'RESTART AI শুধুমাত্র শিক্ষামূলক বিষয়ের জন্য। অনুগ্রহ করে পড়াশোনা বিষয়ক প্রশ্ন লিখুন।'
              : 'RESTART AI only supports educational topics. Please ask a study question.',
        });
        return;
      }

      const langKey = language === 'bn' ? 'bn' : 'en';
      const hasContext = typeof studyContext === 'string' && studyContext.trim().length > 0;
      const cacheKey = normalizeServerCacheKey(langKey, cleanPrompt);
      if (!hasContext && sketchCache.has(cacheKey)) {
        const hit = sketchCache.get(cacheKey)!;
        sketchCache.delete(cacheKey);
        sketchCache.set(cacheKey, hit);
        serverTelemetry.recordCacheHit('/api/generate-live-sketch', 1);
        res.json({ ...hit, cached: true });
        return;
      }

      const identity = getRateLimitIdentity(req);
      const burst = checkBurstLimit(`ai:${identity}`, BURST_LIMIT_AI);
      res.setHeader('X-RateLimit-Remaining', String(burst.remaining));
      if (!burst.allowed) {
        res.setHeader('Retry-After', String(burst.retryAfterSec));
        res.status(429).json({
          error:
            language === 'bn'
              ? `মিনিটের AI প্রশ্ন লিমিট (${BURST_LIMIT_AI}টি) পূর্ণ হয়েছে। ${burst.retryAfterSec} সেকেন্ড পর আবার প্রশ্ন করতে পারবে।`
              : `Minute limit (${BURST_LIMIT_AI} requests) reached. You can ask again in ${burst.retryAfterSec}s.`,
          retryAfterSec: burst.retryAfterSec,
          resetAt: burst.resetAt,
        });
        return;
      }

      const daily = checkDailyQuota(identity, false);
      if (!daily.allowed) {
        res.status(429).json({
          error:
            language === 'bn'
              ? `আজকের দৈনিক লিমিট (${DAILY_GEN_LIMIT}টি) পূর্ণ হয়েছে। আগামীকাল আবার নতুন লিমিট চালু হবে।`
              : `Daily limit (${DAILY_GEN_LIMIT}) reached. Your quota resets tomorrow.`,
        });
        return;
      }

      if (keyPool.length === 0) {
        res.status(503).json({
          error:
            language === 'bn'
              ? 'GEMINI_API_KEY সেট করা নেই। Settings > Secrets প্যানেলে API key যাচাই করুন।'
              : 'GEMINI_API_KEY is not configured. Please check your key in Settings > Secrets.',
        });
        return;
      }

      const langLabel = language === 'bn' ? 'Bengali (বাংলা)' : 'English';
      const contextText =
        typeof studyContext === 'string' && studyContext.trim()
          ? `\n\nStudent notes/context:\n${studyContext.trim().slice(0, 3500)}`
          : '';

      const systemInstruction = [
        `You are RESTART AI — a beloved, crystal-clear Bangladeshi master classroom teacher (like the very best SSC/HSC & university whiteboard teacher) who explains every topic EXACTLY how a great human teacher teaches on a neat, spacious board.`,
        `Respond STRICTLY in ${langLabel} for all text (titles, stepTitle, captionBeats, keyConcept, detailText, exampleText, teacherTip, diagram labels, slidePoints, summary, noteBullets, formula meanings, flashcards). Write all math formulas in clean LaTeX syntax (e.g. "P + \\frac{1}{2}\\rho v^2 = \\text{ধ্রুবক}", "\\Sigma p_{\\text{initial}} = \\Sigma p_{\\text{final}}").`,
        `VISUAL MODE RULE (STRICTLY 2D-DIAGRAM-FIRST — STUDENTS LOVE LIVE DRAWING!): DEFAULT to visualMode: "diagram" for at least 4 out of 5 steps (~80-100% of every lesson)! ALWAYS draw 2D diagrams for science, geography, physics, astronomy, tides (Sun-Earth-Moon ocean bulges, ভরা কোটাল vs মরা কোটাল), gravity/force vectors, Newton's/Kirchhoff's/Ohm's law schematics & graphs, circuits, rockets, satellites, hearts, atoms, bat & ball, airfoils, rain cycle, lenses, pendulums, side-by-side comparisons (vehicles, tracks, balance scales), supply-demand curves, and math triangles/graphs/number lines/free-body diagrams! Set visualMode: "slide" (with strokes: [], slideSubtitle, 3-4 crisp slidePoints, formula, slideHighlight) STRICTLY ONLY when there is genuinely NOTHING visual to draw — e.g., Constitution articles, legal clauses, history essays, grammar rules, literature, or pure text policy lists (at most 0-1 step in any visual lesson).`,
        `REALISTIC TEXTBOOK 2D ILLUSTRATION RULES (when visualMode is "diagram", spacious canvas 900x580):`,
        `- Treat the board as 3 generously spaced columns: LEFT LABEL MARGIN (x:24..210, align:'right'), CENTER ILLUSTRATION (x:265..635, y:65..495), RIGHT LABEL MARGIN (x:690..876, align:'left').`,
        `- NEVER draw lazy single-rect or single-circle placeholder shapes! Build recognizable, real-life silhouettes & crisp scientific schematics with 8 to 14 strokes combining smooth curved SVG paths (kind:"path" with C/Q curves), soft translucent rgba fills, internal details (e.g., tidal water bulges & gravity arrows, bat handle grip stripes, curved blade spine, ball seam stitch, heart chambers, cambered airfoil wing + streamlines), and animated flow arrows (flow: true).`,
        `- CRITICAL LABEL-ARROW PAIRING: Always use kind:"label" (NEVER kind:"text"). Whenever you draw a leader arrow from LEFT margin (x1:220, y1:Y -> target), place its label at (x:206, y:Y, align:'right') with matching color! For RIGHT margin arrow (x1:680, y1:Y -> target), place its label at (x:694, y:Y, align:'left')!`,
        `- MAX 2 short labels per step (1-3 words each, fontSize 13-15), separated vertically by AT LEAST 52px across ALL steps so cumulative labels NEVER touch or crowd.`,
        `- Planetary/satellite orbits MUST be wide horizontal ovals (r > ry, e.g., cx:450, cy:290, r:225, ry:125) — NEVER tall vertical ovals.`,
        `- Set clearPrevious: true whenever a new step introduces a DIFFERENT object or comparison subject (e.g. Train -> Bus, Spring Tide -> Neap Tide, Object A -> Object B) so two large objects NEVER overlap at the center, or when cumulative labels would exceed 5.`,
        `REAL HUMAN TEACHER PEDAGOGY (EXPLAIN LIKE A LIVE TEACHER):`,
        `- Step 1 (সহজ শুরু ও বাস্তব উদাহরণ): Start with a relatable everyday hook ("ভেবে দেখো...", "একটা সহজ উদাহরণ দিই...") and draw the rich central object cleanly.`,
        `- Step 2 (মূল অংশগুলো চিনি): Point out 2 key parts calmly from left/right margins with crisp leader arrows.`,
        `- Step 3 (আসল ঘটনা কী ঘটে?): Explain step-by-step cause and effect ("প্রথমে এটা হয় → এর ফলে ওটা ঘটে → তখন...") and add animated flow:true arrows/streams.`,
        `- Step 4 (কেন হয়? যুক্তি ও সূত্র): Give the intuition/logic BEFORE introducing the formula so the student truly understands *why*!`,
        `- Step 5 (বাস্তব প্রয়োগ ও চটজলদি সারাংশ): Wrap up warmly with a real Bangladesh/everyday example (like বঙ্গবন্ধু-১ স্যাটেলাইট, ঢাকার গরম/বৃষ্টি, ফ্যান, রিকশা, ইত্যাদি) and 1 memorable takeaway line.`,
        `- captionBeats: Write 2 warm, natural, spoken teacher sentences per step ("দেখো তো...", "খেয়াল করো...", "সহজ কথায় মনে রাখো...")—short, clear, easy to pronounce aloud.`,
        `- Always fill keyConcept (1 sharp principle), detailText (2-3 clear step-by-step explanation sentences), exampleText (real relatable example), teacherTip (short exam/memory trick), and formula (when relevant).`,
      ].join(' ');

      const interaction = await runWithMainKeyFailover(
        (client, model, generationConfig) =>
          client.interactions.create({
            model,
            input: `Teach and draw a clean, rich, textbook-quality step-by-step 2D whiteboard lesson (like a real Bangladeshi teacher explaining to a student) answering:\n"${cleanPrompt}"${contextText}`,
            system_instruction: systemInstruction,
            ...(generationConfig ? { generation_config: generationConfig } : {}),
            store: false,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: LIVE_SKETCH_SCHEMA,
            },
          }),
        'sketch',
        '/api/generate-live-sketch'
      );

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Empty whiteboard sketch returned.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      const updatedDaily = checkDailyQuota(identity, true);
      res.setHeader('X-DailyLimit-Remaining', String(updatedDaily.remaining));
      if (!hasContext) {
        if (sketchCache.size >= 80) {
          const oldest = sketchCache.keys().next().value;
          if (oldest) sketchCache.delete(oldest);
        }
        sketchCache.set(cacheKey, parsed);
      }
      res.json({
        ...parsed,
        quota: {
          dailyLimit: DAILY_GEN_LIMIT,
          used: updatedDaily.used,
          remaining: updatedDaily.remaining,
        },
      });
    } catch (err: unknown) {
      console.error('/api/generate-live-sketch error:', err);
      const message = err instanceof Error ? err.message : 'Failed to generate live sketch.';
      const status =
        message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
          ? 429
          : message.includes('403') || message.includes('API_KEY_INVALID')
            ? 403
            : 500;
      const safeError =
        status === 429
          ? 'AI quota temporarily reached. Please try again shortly.'
          : status === 403
            ? 'AI service authorization failed.'
            : 'Unable to generate live sketch right now.';
      res.status(status).json({ error: safeError });
    }
  });

  // Single-flight deduplication + daily quota circuit breaker + real Bengali MP3 fallback
  type TtsResult = {
    audioData: string;
    mimeType: string;
    provider: 'gemini' | 'standard';
  };
  const ttsRichCache = new Map<string, TtsResult>();
  const ttsInflight = new Map<string, Promise<TtsResult | null>>();

  const splitSpeechChunks = (input: string, maxLen = 185): string[] => {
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
  };

  const fetchStandardTtsMp3 = async (text: string, lang: 'bn' | 'en'): Promise<TtsResult | null> => {
    const fetchChunkWithClient = async (chunk: string, client: 'tw-ob' | 'gtx'): Promise<Buffer | null> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5500);
      try {
        const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(chunk)}&tl=${lang}&client=${client}`;
        const resp = await fetch(url, {
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          },
        });
        if (!resp.ok) return null;
        const arr = await resp.arrayBuffer();
        if (arr.byteLength < 256) return null;
        return Buffer.from(arr);
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      const chunks = splitSpeechChunks(text, 185);
      if (chunks.length === 0) return null;
      const buffers: Buffer[] = [];
      for (const chunk of chunks) {
        const buf =
          (await fetchChunkWithClient(chunk, 'tw-ob')) ||
          (await fetchChunkWithClient(chunk, 'gtx'));
        if (!buf) return null;
        buffers.push(buf);
      }
      const merged = Buffer.concat(buffers);
      return {
        audioData: merged.toString('base64'),
        mimeType: 'audio/mpeg',
        provider: 'standard',
      };
    } catch {
      return null;
    }
  };

  const ALLOWED_TTS_VOICES = new Set(['Kore', 'Puck', 'Charon', 'Zephyr', 'Fenrir']);
  const VOICE_STYLE_MAP: Record<string, { bn: string; en: string }> = {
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

  app.post('/api/tts-speech', async (req: Request, res: Response) => {
    try {
      const identity = getRateLimitIdentity(req);
      const burst = checkBurstLimit(`tts:${identity}`, BURST_LIMIT_TTS);
      if (!burst.allowed) {
        res.setHeader('Retry-After', String(burst.retryAfterSec));
        res.json({
          audioBase64: null,
          mimeType: null,
          provider: 'none',
          geminiQuotaLimited: Date.now() < getAllTtsBlockedUntil(),
        });
        return;
      }

      const { text, language, voice, preferStandard } = req.body ?? {};
      const cleanText = typeof text === 'string' ? text.trim().slice(0, 600) : '';
      if (!cleanText) {
        res.status(400).json({ error: 'Text is required for speech synthesis.' });
        return;
      }

      const langKey: 'bn' | 'en' = language === 'bn' ? 'bn' : 'en';
      const langCode = langKey === 'bn' ? 'bn-BD' : 'en-US';
      const safeVoice = typeof voice === 'string' && ALLOWED_TTS_VOICES.has(voice) ? voice : 'Kore';
      const forceStandard = preferStandard === true;
      const cacheKey = `${forceStandard ? 'std' : 'hd'}:${langCode}:${safeVoice}:${cleanText}`;
      const cached = ttsRichCache.get(cacheKey);
      if (cached) {
        serverTelemetry.recordCacheHit('/api/tts-speech', 1);
        res.json({
          audioBase64: cached.audioData,
          mimeType: cached.mimeType,
          provider: cached.provider,
          voice: safeVoice,
          geminiQuotaLimited: Date.now() < getAllTtsBlockedUntil(),
          cached: true,
        });
        return;
      }

      const runTts = async (): Promise<TtsResult | null> => {
        // 1. Gemini 3.8 Flash-Lite TTS across available key pool
        const availableTtsEntries = orderKeysForTier(
          keyPool,
          'gemini-3.8-flash-lite-tts',
          serverKeyCursor,
          (e) => e.ttsBlockedUntil <= Date.now()
        ).slice(0, 6);
        if (!forceStandard && availableTtsEntries.length > 0) {
          const stylePrompt = VOICE_STYLE_MAP[safeVoice]?.[langKey] ?? VOICE_STYLE_MAP.Kore[langKey];

          for (const entry of availableTtsEntries) {
            const ttsStart = Date.now();
            try {
              const geminiPromise = entry.audio.interactions
                .create({
                  model: 'gemini-3.8-flash-lite-tts',
                  input: [
                    {
                      type: 'text',
                      text: cleanText,
                      annotations: [
                        {
                          type: 'speech_metadata',
                          style: stylePrompt,
                        },
                      ],
                    },
                  ],
                  response_format: { type: 'audio' },
                  generation_config: {
                    speech_config: [
                      {
                        language: langCode,
                        voice: safeVoice,
                      },
                    ],
                  },
                  store: false,
                })
                .catch((gemErr: unknown) => {
                  const msg = gemErr instanceof Error ? gemErr.message : '';
                  const classified = classifyGeminiFailure(0, msg);
                  if (classified.kind === 'auth_invalid') {
                    entry.ttsBlockedUntil = Date.now() + classified.cooldownMs;
                  } else if (classified.kind === 'quota_daily' || /limit:\s*10/i.test(msg)) {
                    entry.ttsBlockedUntil = Date.now() + 30 * 60 * 1000;
                  } else if (classified.kind === 'quota_burst') {
                    entry.ttsBlockedUntil = Date.now() + 3 * 60 * 1000;
                  }
                  throw gemErr;
                });

              const interaction = await Promise.race([
                geminiPromise,
                new Promise<never>((_, reject) =>
                  setTimeout(() => reject(new Error('Gemini TTS timeout')), 9500)
                ),
              ]);

              const audioData = interaction.output_audio?.data;
              serverTelemetry.recordModelCall({
                model: 'gemini-3.8-flash-lite-tts',
                endpoint: '/api/tts-speech',
                ok: Boolean(audioData),
                latencyMs: Date.now() - ttsStart,
                usage: extractTokenUsage(interaction),
              });
              if (audioData) {
                return {
                  audioData,
                  mimeType: interaction.output_audio?.mime_type || 'audio/wav',
                  provider: 'gemini',
                };
              }
            } catch {
              serverTelemetry.recordModelCall({
                model: 'gemini-3.8-flash-lite-tts',
                endpoint: '/api/tts-speech',
                ok: false,
                latencyMs: Date.now() - ttsStart,
              });
              // Try next available key or fall back cleanly to standard MP3
            }
          }
        }

        // 2. Reliable Bengali/English MP3 fallback
        const stdStart = Date.now();
        const stdRes = await fetchStandardTtsMp3(cleanText, langKey);
        serverTelemetry.recordModelCall({
          model: 'standard-mp3',
          endpoint: '/api/tts-speech',
          ok: Boolean(stdRes),
          latencyMs: Date.now() - stdStart,
        });
        return stdRes;
      };

      let promise = ttsInflight.get(cacheKey);
      if (!promise) {
        promise = runTts().finally(() => {
          ttsInflight.delete(cacheKey);
        });
        ttsInflight.set(cacheKey, promise);
      }

      const result = await promise;
      if (result) {
        if (ttsRichCache.size >= 160) {
          const firstKey = ttsRichCache.keys().next().value;
          if (firstKey) ttsRichCache.delete(firstKey);
        }
        ttsRichCache.set(cacheKey, result);
        res.json({
          audioBase64: result.audioData,
          mimeType: result.mimeType,
          provider: result.provider,
          voice: safeVoice,
          geminiQuotaLimited: Date.now() < getAllTtsBlockedUntil(),
        });
        return;
      }

      res.json({
        audioBase64: null,
        mimeType: null,
        provider: 'none',
        voice: safeVoice,
        geminiQuotaLimited: Date.now() < getAllTtsBlockedUntil(),
      });
    } catch {
      res.json({
        audioBase64: null,
        mimeType: null,
        provider: 'none',
        geminiQuotaLimited: Date.now() < getAllTtsBlockedUntil(),
      });
    }
  });

  if (!isProduction) {
    // Unregister any previously installed dev service worker so stale /@vite/client caches clear immediately.
    app.get('/dev-dist/sw.js', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(
        `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', async () => {
  const clients = await self.clients.matchAll({ type: 'window' });
  await self.registration.unregister();
  for (const client of clients) client.navigate(client.url);
});
`
      );
    });

    // Vite 8 injects /@vite/client into index.html and CSS modules even when hmr: false,
    // which unconditionally attempts a WebSocket connection to :24678 behind reverse proxies.
    // Serve a compatible ESM client stub with full style-injection support and zero WebSockets.
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
class ErrorOverlay {}
export { ErrorOverlay, createHotContext, injectQuery, removeStyle, updateStyle };
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RESTART AI server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
