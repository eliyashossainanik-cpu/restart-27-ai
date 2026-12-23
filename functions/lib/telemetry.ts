export interface TrackedModelSpec {
  model: string;
  role: string;
  requiresKey: boolean;
}

export const TRACKED_MODELS: TrackedModelSpec[] = [
  {
    model: 'gemini-3.5-flash-lite',
    role: 'Primary · Fast 2D Sketch & Tutor',
    requiresKey: true,
  },
  {
    model: 'gemini-3.1-flash-lite',
    role: 'Tier 2 · Fast Backup Sketch & Tutor',
    requiresKey: true,
  },
  {
    model: 'gemini-helium',
    role: 'Tier 3 · Deep Reasoning Fallback',
    requiresKey: true,
  },
  {
    model: 'gemini-4-hydrogen',
    role: 'Tier 4 · Extra Capacity Fallback',
    requiresKey: true,
  },
  {
    model: 'gemini-3.8-flash-lite-tts',
    role: 'HD Bilingual Teacher Voice',
    requiresKey: true,
  },
  {
    model: 'standard-mp3',
    role: 'Fast Free MP3 Fallback (৳0)',
    requiresKey: false,
  },
];

export const TRACKED_ENDPOINTS = [
  '/api/generate-live-sketch',
  '/api/teach',
  '/api/generate-lesson-video',
  '/api/tts-speech',
] as const;

export interface ModelTelemetrySnapshot {
  model: string;
  role: string;
  requests: number;
  successes: number;
  failures: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  avgLatencyMs: number | null;
  lastLatencyMs: number | null;
  lastUsedAt: number | null;
  readyKeys: number;
  cooldownKeys: number;
  totalKeys: number;
  state: 'active' | 'ready' | 'cooldown' | 'offline';
}

export interface EndpointTelemetrySnapshot {
  endpoint: string;
  calls: number;
  cacheHits: number;
  successes: number;
  failures: number;
  avgLatencyMs: number | null;
  lastLatencyMs: number | null;
}

export interface RecentTelemetryEvent {
  ts: number;
  model: string;
  endpoint: string;
  ok: boolean;
  latencyMs: number;
  tokens: number;
}

export interface HealthTelemetrySnapshot {
  startedAt: number;
  serverNow: number;
  models: ModelTelemetrySnapshot[];
  endpoints: EndpointTelemetrySnapshot[];
  totals: {
    requests: number;
    successes: number;
    failures: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    avgLatencyMs: number | null;
  };
  recentEvents: RecentTelemetryEvent[];
}

export interface ExtractedTokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export function extractTokenUsage(payload: unknown): ExtractedTokenUsage {
  if (!payload || typeof payload !== 'object') {
    return { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  }
  const rec = payload as Record<string, unknown>;
  const usageRaw =
    (rec.usage && typeof rec.usage === 'object' ? (rec.usage as Record<string, unknown>) : null) ||
    (rec.usageMetadata && typeof rec.usageMetadata === 'object'
      ? (rec.usageMetadata as Record<string, unknown>)
      : null);

  if (!usageRaw) {
    return { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  }

  const num = (v: unknown): number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0;

  const inputTokens =
    num(usageRaw.total_input_tokens) ||
    num(usageRaw.input_tokens) ||
    num(usageRaw.prompt_token_count) ||
    num(usageRaw.promptTokenCount);
  const outputTokens =
    num(usageRaw.total_output_tokens) ||
    num(usageRaw.output_tokens) ||
    num(usageRaw.candidates_token_count) ||
    num(usageRaw.candidatesTokenCount);
  const explicitTotal =
    num(usageRaw.total_tokens) || num(usageRaw.totalTokenCount) || num(usageRaw.tokens);

  return {
    inputTokens,
    outputTokens,
    totalTokens: explicitTotal > 0 ? explicitTotal : inputTokens + outputTokens,
  };
}

interface InternalModelStats {
  requests: number;
  successes: number;
  failures: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  totalLatencyMs: number;
  lastLatencyMs: number | null;
  lastUsedAt: number | null;
}

interface InternalEndpointStats {
  calls: number;
  cacheHits: number;
  successes: number;
  failures: number;
  totalLatencyMs: number;
  lastLatencyMs: number | null;
}

export function createRuntimeTelemetry() {
  const startedAt = Date.now();
  const modelMap = new Map<string, InternalModelStats>();
  const endpointMap = new Map<string, InternalEndpointStats>();
  const recentEvents: RecentTelemetryEvent[] = [];

  for (const spec of TRACKED_MODELS) {
    modelMap.set(spec.model, {
      requests: 0,
      successes: 0,
      failures: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      totalLatencyMs: 0,
      lastLatencyMs: null,
      lastUsedAt: null,
    });
  }

  for (const ep of TRACKED_ENDPOINTS) {
    endpointMap.set(ep, {
      calls: 0,
      cacheHits: 0,
      successes: 0,
      failures: 0,
      totalLatencyMs: 0,
      lastLatencyMs: null,
    });
  }

  const getOrCreateModel = (model: string): InternalModelStats => {
    let row = modelMap.get(model);
    if (!row) {
      row = {
        requests: 0,
        successes: 0,
        failures: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        totalLatencyMs: 0,
        lastLatencyMs: null,
        lastUsedAt: null,
      };
      modelMap.set(model, row);
    }
    return row;
  };

  const getOrCreateEndpoint = (endpoint: string): InternalEndpointStats => {
    let row = endpointMap.get(endpoint);
    if (!row) {
      row = {
        calls: 0,
        cacheHits: 0,
        successes: 0,
        failures: 0,
        totalLatencyMs: 0,
        lastLatencyMs: null,
      };
      endpointMap.set(endpoint, row);
    }
    return row;
  };

  return {
    recordModelCall(input: {
      model: string;
      endpoint: string;
      ok: boolean;
      latencyMs: number;
      usage?: ExtractedTokenUsage;
    }): void {
      const now = Date.now();
      const safeLatency = Math.max(0, Math.round(input.latencyMs));
      const tokens = input.usage || { inputTokens: 0, outputTokens: 0, totalTokens: 0 };

      const m = getOrCreateModel(input.model);
      m.requests += 1;
      if (input.ok) m.successes += 1;
      else m.failures += 1;
      m.inputTokens += tokens.inputTokens;
      m.outputTokens += tokens.outputTokens;
      m.totalTokens += tokens.totalTokens;
      m.totalLatencyMs += safeLatency;
      m.lastLatencyMs = safeLatency;
      m.lastUsedAt = now;

      const ep = getOrCreateEndpoint(input.endpoint);
      ep.calls += 1;
      if (input.ok) ep.successes += 1;
      else ep.failures += 1;
      ep.totalLatencyMs += safeLatency;
      ep.lastLatencyMs = safeLatency;

      recentEvents.unshift({
        ts: now,
        model: input.model,
        endpoint: input.endpoint,
        ok: input.ok,
        latencyMs: safeLatency,
        tokens: tokens.totalTokens,
      });
      if (recentEvents.length > 20) {
        recentEvents.length = 20;
      }
    },

    recordCacheHit(endpoint: string, latencyMs = 1): void {
      const ep = getOrCreateEndpoint(endpoint);
      ep.calls += 1;
      ep.cacheHits += 1;
      ep.successes += 1;
      const safeLatency = Math.max(1, Math.round(latencyMs));
      ep.totalLatencyMs += safeLatency;
      ep.lastLatencyMs = safeLatency;
    },

    getSnapshot(opts: {
      totalKeys: number;
      countReadyKeysForModel: (model: string) => number;
    }): HealthTelemetrySnapshot {
      const now = Date.now();
      let totalRequests = 0;
      let totalSuccesses = 0;
      let totalFailures = 0;
      let totalInputTokens = 0;
      let totalOutputTokens = 0;
      let totalTokensAll = 0;
      let totalLatencyAll = 0;

      const models: ModelTelemetrySnapshot[] = TRACKED_MODELS.map((spec) => {
        const m = getOrCreateModel(spec.model);
        const totalKeys = spec.requiresKey ? opts.totalKeys : 1;
        const readyKeys = spec.requiresKey ? opts.countReadyKeysForModel(spec.model) : 1;
        const cooldownKeys = Math.max(0, totalKeys - readyKeys);

        let state: ModelTelemetrySnapshot['state'] = 'ready';
        if (spec.requiresKey) {
          if (opts.totalKeys === 0) state = 'offline';
          else if (readyKeys === 0) state = 'cooldown';
          else if (m.lastUsedAt && now - m.lastUsedAt < 5 * 60_000 && m.successes > 0) {
            state = 'active';
          } else {
            state = 'ready';
          }
        } else if (m.successes > 0) {
          state = 'active';
        }

        totalRequests += m.requests;
        totalSuccesses += m.successes;
        totalFailures += m.failures;
        totalInputTokens += m.inputTokens;
        totalOutputTokens += m.outputTokens;
        totalTokensAll += m.totalTokens;
        totalLatencyAll += m.totalLatencyMs;

        return {
          model: spec.model,
          role: spec.role,
          requests: m.requests,
          successes: m.successes,
          failures: m.failures,
          inputTokens: m.inputTokens,
          outputTokens: m.outputTokens,
          totalTokens: m.totalTokens,
          avgLatencyMs: m.requests > 0 ? Math.round(m.totalLatencyMs / m.requests) : null,
          lastLatencyMs: m.lastLatencyMs,
          lastUsedAt: m.lastUsedAt,
          readyKeys,
          cooldownKeys,
          totalKeys,
          state,
        };
      });

      const endpoints: EndpointTelemetrySnapshot[] = TRACKED_ENDPOINTS.map((epName) => {
        const ep = getOrCreateEndpoint(epName);
        return {
          endpoint: epName,
          calls: ep.calls,
          cacheHits: ep.cacheHits,
          successes: ep.successes,
          failures: ep.failures,
          avgLatencyMs: ep.calls > 0 ? Math.round(ep.totalLatencyMs / ep.calls) : null,
          lastLatencyMs: ep.lastLatencyMs,
        };
      });

      return {
        startedAt,
        serverNow: now,
        models,
        endpoints,
        totals: {
          requests: totalRequests,
          successes: totalSuccesses,
          failures: totalFailures,
          inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens,
          totalTokens: totalTokensAll,
          avgLatencyMs: totalRequests > 0 ? Math.round(totalLatencyAll / totalRequests) : null,
        },
        recentEvents: [...recentEvents],
      };
    },
  };
}
