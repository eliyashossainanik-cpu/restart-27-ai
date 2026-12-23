export type TaskKind = 'sketch' | 'video' | 'teach';

export interface ModelTier {
  model: string;
  thinkingLevel?: 'low' | 'medium';
}

export interface ParsedKeyEntry {
  key: string;
  label?: string;
  preferredModel?: string;
}

const VALID_FREE_MODELS = new Set([
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.8-flash-lite-tts',
]);

const FAILING_STATUS_VALUES = new Set([
  'failing',
  'failed',
  'fail',
  'error',
  'invalid',
  'expired',
  'revoked',
  'disabled',
  'dead',
  'blocked',
  'quota_exceeded',
]);

const PLACEHOLDER_KEYS = new Set([
  'MY_GEMINI_API_KEY',
  'YOUR_GEMINI_API_KEY',
  'REPLACE_ME',
]);

export function getModelTiersForTask(task: TaskKind): ModelTier[] {
  if (task === 'sketch') {
    return [
      { model: 'gemini-3.5-flash-lite' },
      { model: 'gemini-3.1-flash-lite' },
      { model: 'gemini-helium', thinkingLevel: 'low' },
      { model: 'gemini-4-hydrogen', thinkingLevel: 'low' },
    ];
  }
  return [
    { model: 'gemini-3.5-flash-lite' },
    { model: 'gemini-3.1-flash-lite' },
    { model: 'gemini-helium', thinkingLevel: 'low' },
    { model: 'gemini-4-hydrogen', thinkingLevel: 'low' },
  ];
}

export function looksLikeApiKey(token: string): boolean {
  const k = token.trim();
  if (k.length < 20 || k.length > 256) return false;
  if (PLACEHOLDER_KEYS.has(k.toUpperCase())) return false;
  if (/^(gemini|gemma|lyria|genie)-[a-z0-9.\-]+$/i.test(k)) return false;
  return /^[A-Za-z0-9_.\-]+$/.test(k);
}

function normalizeFreeModelHint(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().toLowerCase();
  if (VALID_FREE_MODELS.has(cleaned)) return cleaned;
  return undefined;
}

/**
 * Parses API keys from plain comma/whitespace-separated strings OR raw CSV
 * exports (e.g. `label,model,status,key`). Failing CSV rows are automatically
 * skipped so broken keys do not consume pool slots.
 */
export function parseApiKeyPool(rawValues: (string | undefined)[], maxKeys = 2000): ParsedKeyEntry[] {
  const byKey = new Map<string, ParsedKeyEntry>();

  const upsert = (entry: ParsedKeyEntry) => {
    if (!looksLikeApiKey(entry.key)) return;
    if (maxKeys > 0 && byKey.size >= maxKeys && !byKey.has(entry.key)) return;
    const prev = byKey.get(entry.key);
    if (!prev) {
      byKey.set(entry.key, entry);
    } else if (!prev.preferredModel && entry.preferredModel) {
      byKey.set(entry.key, { ...prev, preferredModel: entry.preferredModel });
    }
  };

  for (const val of rawValues) {
    if (!val || typeof val !== 'string') continue;
    const lines = val.split(/\r?\n/);

    let csvMap: { labelIdx: number; modelIdx: number; statusIdx: number; keyIdx: number } | null = null;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;

      const cols = line.split(',').map((c) => c.trim().replace(/^["']|["']$/g, ''));
      const lowerCols = cols.map((c) => c.toLowerCase());

      // Detect CSV header row such as: label,model,status,key
      if (
        cols.length >= 2 &&
        lowerCols.includes('key') &&
        (lowerCols.includes('status') || lowerCols.includes('model') || lowerCols.includes('label'))
      ) {
        csvMap = {
          labelIdx: lowerCols.indexOf('label'),
          modelIdx: lowerCols.indexOf('model'),
          statusIdx: lowerCols.indexOf('status'),
          keyIdx: lowerCols.indexOf('key'),
        };
        continue;
      }

      // Parse structured CSV row if header was seen OR row looks like `label,model,status,key`
      const looksLikeUnheadedCsvRow =
        !csvMap &&
        cols.length >= 3 &&
        cols.length <= 6 &&
        cols.some((c) => looksLikeApiKey(c)) &&
        !cols.every((c) => looksLikeApiKey(c));

      if (csvMap || looksLikeUnheadedCsvRow) {
        const statusIdx = csvMap ? csvMap.statusIdx : cols.length >= 4 ? 2 : -1;
        const modelIdx = csvMap ? csvMap.modelIdx : cols.length >= 4 ? 1 : -1;
        const labelIdx = csvMap ? csvMap.labelIdx : 0;
        let keyIdx = csvMap ? csvMap.keyIdx : cols.length - 1;

        if (keyIdx < 0 || keyIdx >= cols.length || !looksLikeApiKey(cols[keyIdx])) {
          keyIdx = cols.findIndex((c) => looksLikeApiKey(c));
        }
        if (keyIdx === -1) continue;

        if (statusIdx >= 0 && statusIdx < cols.length) {
          const status = cols[statusIdx].toLowerCase();
          if (FAILING_STATUS_VALUES.has(status)) {
            continue;
          }
        }

        const key = cols[keyIdx];
        const label = labelIdx >= 0 && labelIdx < cols.length && labelIdx !== keyIdx ? cols[labelIdx] : undefined;
        const preferredModel =
          modelIdx >= 0 && modelIdx < cols.length ? normalizeFreeModelHint(cols[modelIdx]) : undefined;

        upsert({ key, label, preferredModel });
        continue;
      }

      // Fallback: plain list of keys separated by commas, semicolons, whitespace, or JSON/ENV wrappers
      const normalizedLine = line
        .replace(/^export\s+/i, '')
        .replace(/^[A-Z0-9_]*KEY[A-Z0-9_]*\s*=\s*/i, '');
      for (const part of normalizedLine.split(/[\s,;[\]]+/)) {
        const cleaned = part.trim().replace(/^["']|["']$/g, '');
        if (looksLikeApiKey(cleaned)) {
          upsert({ key: cleaned });
        }
      }
    }
  }

  return Array.from(byKey.values());
}

/**
 * Rotates keys fairly starting at `cursor` and prioritizes keys whose CSV
 * model affinity matches the target tier, while retaining all other healthy
 * keys as automatic backup.
 */
export function orderKeysForTier<T extends { preferredModel?: string }>(
  entries: T[],
  model: string,
  cursor: number,
  isReady: (entry: T) => boolean
): T[] {
  if (entries.length === 0) return [];
  const rotated: T[] = [];
  for (let i = 0; i < entries.length; i++) {
    const item = entries[(cursor + i) % entries.length];
    if (isReady(item)) rotated.push(item);
  }
  const exactMatch: T[] = [];
  const general: T[] = [];
  const otherHint: T[] = [];

  for (const item of rotated) {
    if (item.preferredModel === model) {
      exactMatch.push(item);
    } else if (!item.preferredModel) {
      general.push(item);
    } else {
      otherHint.push(item);
    }
  }
  return [...exactMatch, ...general, ...otherHint];
}

export interface FailureClassification {
  retryable: boolean;
  cooldownMs: number;
  kind: 'quota_daily' | 'quota_burst' | 'auth_invalid' | 'model_or_transient' | 'bad_request';
}

export function classifyGeminiFailure(status: number, message: string): FailureClassification {
  if (
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|API key not valid|API key expired|PERMISSION_DENIED|UNAUTHENTICATED|unauthorized|key.*suspended|key.*disabled/i.test(
      message
    )
  ) {
    return {
      retryable: true,
      cooldownMs: 6 * 60 * 60_000,
      kind: 'auth_invalid',
    };
  }
  if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(message)) {
    const isDaily = /per day|daily|limit:\s*0/i.test(message);
    return {
      retryable: true,
      cooldownMs: isDaily ? 15 * 60_000 : 65_000,
      kind: isDaily ? 'quota_daily' : 'quota_burst',
    };
  }
  if (
    status === 404 ||
    status >= 500 ||
    /not found|unsupported|unavailable|timeout|empty output/i.test(message)
  ) {
    return {
      retryable: true,
      cooldownMs: 60_000,
      kind: 'model_or_transient',
    };
  }
  return {
    retryable: false,
    cooldownMs: 0,
    kind: 'bad_request',
  };
}
