import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker';
import {
  extractInteractionAudio,
  extractInteractionText,
  onRequest,
  parseJsonSafe,
} from './functions/api/[[path]]';

test('Cloudflare Worker entry handles /api/health and safely ignores ASSETS binding in key pool', async () => {
  let assetFetchedUrl = '';
  const env = {
    GEMINI_API_KEYS: [
      'label,model,status,key',
      'k1,gemini-3.5-flash-lite,ok,AQ.Ab8RN6MockOkKeyOne111',
      'k2,gemini-3.5-flash-lite,failing,AQ.Ab8RN6MockFailKey222',
      'k3,gemma-4-26b-a4b-it,ok,AQ.Ab8RN6MockOkKeyThree33',
    ].join('\n'),
    ASSETS: {
      async fetch(req: Request) {
        assetFetchedUrl = new URL(req.url).pathname;
        return new Response('<html>SPA</html>', { status: 200 });
      },
    },
  };

  const apiRes = await worker.fetch(new Request('https://restart-27-ai.workers.dev/api/health'), env);
  assert.equal(apiRes.status, 200);
  const json = (await apiRes.json()) as {
    ok: boolean;
    runtime: string;
    hasApiKey: boolean;
    keyPoolSize: number;
    envKeyNames: string[];
    telemetry: { models: unknown[]; endpoints: unknown[] };
  };
  assert.equal(json.ok, true);
  assert.equal(json.runtime, 'cloudflare-workers');
  assert.equal(json.hasApiKey, true);
  assert.equal(json.keyPoolSize, 2);
  assert.deepEqual(json.envKeyNames, ['GEMINI_API_KEYS']);
  assert.ok(Array.isArray(json.telemetry.models));
  assert.equal(assetFetchedUrl, '');

  const spaRes = await worker.fetch(new Request('https://restart-27-ai.workers.dev/dashboard'), env);
  assert.equal(spaRes.status, 200);
  assert.equal(assetFetchedUrl, '/dashboard');
  assert.equal(await spaRes.text(), '<html>SPA</html>');
});

test('Cloudflare Pages onRequest handler reports cloudflare-pages runtime on /api/health', async () => {
  const res = await onRequest({
    request: new Request('https://restartai.pages.dev/api/health'),
    env: {},
    params: { path: ['health'] },
  });
  assert.equal(res.status, 200);
  const json = (await res.json()) as { ok: boolean; runtime: string; hasApiKey: boolean };
  assert.equal(json.ok, true);
  assert.equal(json.runtime, 'cloudflare-pages');
  assert.equal(json.hasApiKey, false);
});

test('extractInteractionText and extractInteractionAudio parse raw REST v1beta/interactions steps payload', () => {
  const textPayload = {
    status: 'completed',
    model: 'gemini-helium',
    steps: [
      { type: 'thought', signature: 'sig123', content: [{ type: 'text', text: 'internal reasoning' }] },
      { type: 'model_output', content: [{ type: 'text', text: '{"title":"Bus Engine","steps":[]}' }] },
    ],
  };
  assert.equal(extractInteractionText(textPayload), '{"title":"Bus Engine","steps":[]}');

  const audioPayload = {
    status: 'completed',
    model: 'gemini-3.8-flash-lite-tts',
    steps: [
      {
        type: 'model_output',
        content: [{ type: 'audio', mime_type: 'audio/wav', data: 'UklGRg==' }],
      },
    ],
  };
  assert.deepEqual(extractInteractionAudio(audioPayload), {
    data: 'UklGRg==',
    mimeType: 'audio/wav',
  });

  assert.deepEqual(parseJsonSafe('```json\n{"hello":"world"}\n```'), { hello: 'world' });
  assert.equal(parseJsonSafe('not json'), null);
});

test('Cloudflare Pages /api/generate-live-sketch succeeds against raw REST steps response', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('generativelanguage.googleapis.com/v1beta/interactions')) {
      return new Response(
        JSON.stringify({
          status: 'completed',
          usage: { total_input_tokens: 120, total_output_tokens: 80, total_tokens: 200 },
          steps: [
            { type: 'thought', signature: 'abc' },
            {
              type: 'model_output',
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    title: 'বাস কীভাবে চলে?',
                    subjectTag: 'পদার্থবিজ্ঞান',
                    summary: 'ইঞ্জিনে জ্বালানি পুড়ে শক্তি তৈরি হয়।',
                    steps: [],
                    noteBullets: ['ইঞ্জিন জ্বালানি পোড়ায়'],
                    formulas: [],
                    flashcards: [],
                  }),
                },
              ],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  try {
    const res = await onRequest({
      request: new Request('https://restartai.pages.dev/api/generate-live-sketch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'bus kmne chole', language: 'bn' }),
      }),
      env: { GEMINI_API_KEYS: 'AQ.Ab8RN6MockValidKey123456' },
      params: { path: ['generate-live-sketch'] },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { title: string };
    assert.equal(body.title, 'বাস কীভাবে চলে?');
  } finally {
    globalThis.fetch = originalFetch;
  }
});
