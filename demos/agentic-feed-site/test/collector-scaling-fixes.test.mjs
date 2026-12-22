import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CloudStore} from '../lib/waterfall/cloud-store.mjs';
import {fixture, account} from './research-api-fixture.mjs';

function makeEnv(options = {}) {
  const f = fixture(options);
  const start = f.env.RESEARCH_BACKEND.start.bind(f.env.RESEARCH_BACKEND);
  f.env.RESEARCH_BACKEND.start = async input => {
    await start(input);
    f.jobs.get(input.job_id).status = 'succeeded';
    return f.env.RESEARCH_BACKEND.poll(input.job_id);
  };
  f.env.WATERFALL_CONFIG = JSON.stringify({
    apiKey: 'sk-test-key',
    apiBase: 'https://api.example.test/v1',
    modelName: 'DeepSeek-V4.1-Flash-1214',
  });
  return f;
}

async function begin(a, mode) {
  const prep = await a.api('/api/research/prepare', {sessionId: a.sid, mode});
  assert.ok([200, 201].includes(prep.status), JSON.stringify(prep.body));
  return a.api('/api/research/start', {sessionId: a.sid, mode, preparationId: prep.body.preparation.id});
}

test('rating and blind at the same frozen checkpoint reuse one 7-method run without drift', async () => {
  const f = makeEnv();
  const a = await account(f.env, 'paired-freeze-user', 'human');

  const r1 = await begin(a, 'rating');
  assert.equal(r1.status, 201, JSON.stringify(r1.body));
  assert.equal(f.starts, 1);

  const b1 = await begin(a, 'blind');
  assert.equal(b1.status, 201, JSON.stringify(b1.body));
  // Companion mode reuses the exact frozen run instead of re-invoking backend.start!
  assert.equal(f.starts, 1);
  assert.ok(b1.body.study.pairs.length >= 1);

  // Stop both studies and verify they share the exact same artifact_ref and method slates
  await a.api('/api/research/stop', {sessionId: a.sid, studyId: r1.body.study.id});
  await a.api('/api/research/stop', {sessionId: a.sid, studyId: b1.body.study.id});
  const d1 = (await a.api(`/api/research/details?sessionId=${a.sid}&studyId=${r1.body.study.id}`)).body.details;
  const d2 = (await a.api(`/api/research/details?sessionId=${a.sid}&studyId=${b1.body.study.id}`)).body.details;
  assert.equal(d1.artifact_ref.sha256, d2.artifact_ref.sha256);
  assert.deepEqual(d1.methods, d2.methods);

  // Adding new browsing evidence changes the frozen checkpoint -> triggers a fresh backend run
  const store = new CloudStore(f.env.DB);
  await store.load(a.user);
  await store.record('command', a.sid, {track: 'feed', command: '多看一些系统架构文章'});
  const r2 = await begin(a, 'rating');
  assert.equal(r2.status, 201, JSON.stringify(r2.body));
  assert.equal(f.starts, 2);
});

test('MARS live runner allocates 16384 output tokens and consolidates long histories', () => {
  const src = readFileSync(new URL('../scripts/research-live-methods.mjs', import.meta.url), 'utf8');
  assert.match(src, /mars:\{[^}]*max_tokens:16384/);
  assert.match(src, /max_tokens:methodProtocols\.mars\.max_tokens/);
  assert.match(src, /at most 8 consolidated preference chunks per category/);
  assert.match(src, /mars_\$\{stage\}_invalid_json/);
});

test('unavailable blind pair from failed method cannot record a preference win or loss', async () => {
  const item = n => ({id: `item-${n}`, title: `Title ${n}`, summary: 'Summary', source: 'zhihu', modality: 'text', url: `https://example.test/i/${n}`});
  const f = makeEnv({
    makeResult: async ({snapshot}) => ({
      input_snapshot: snapshot,
      methods: ['waterfall', 'clawrec', 'i2agent', 'generic-agent', 'fixed-retrieval'].map((method_id, idx) => ({
        method_id,
        status: idx === 1 ? 'failed' : 'submitted',
        error: idx === 1 ? 'model failed or truncated' : undefined,
        slate: idx === 1 ? [] : [1, 2, 3, 4, 5].map(k => item(idx * 10 + k)),
        trace: [],
      })),
    }),
  });
  const a = await account(f.env, 'unavailable-pair-user', 'human');
  const b = await begin(a, 'blind');
  assert.equal(b.status, 201);
  const badPair = b.body.study.pairs.find(p => p.unavailable);
  assert.ok(badPair, 'failed method pair must be marked unavailable');
  const presentItem = [...badPair.A, ...badPair.B][0];
  await a.api('/api/research/present', {sessionId: a.sid, studyId: b.body.study.id, questionId: badPair.id, itemId: presentItem.id});
  const winAttempt = await a.api('/api/research/answer', {sessionId: a.sid, studyId: b.body.study.id, questionId: badPair.id, choice: 'A'});
  assert.equal(winAttempt.status, 400);
  const okInsufficient = await a.api('/api/research/answer', {sessionId: a.sid, studyId: b.body.study.id, questionId: badPair.id, choice: 'insufficient'});
  assert.equal(okInsufficient.status, 201);
});
