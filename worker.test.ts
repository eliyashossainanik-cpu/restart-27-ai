import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker';
import { onRequest } from './functions/api/[[path]]';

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
