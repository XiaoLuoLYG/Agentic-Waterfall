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
  assert.match(src, /Derive a complete, concise current list[\s\S]*at most 8 consolidated preference chunks per category/);
});

test('prepare reuses frozen candidates & pending job, guards shared reveal anonymity, and restores latest study', async () => {
  const {selectResearchCandidates, publicCandidateBasis} = await import('../lib/waterfall/research-candidate-pool.mjs');
  const cards = Array.from({length: 25}, (_, i) => ({id: `c${i}`, content_id: `c${i}`, title: `Camera ${i}`}));
  const pool = {cards, byContentId: new Map(), byContentHash: new Map(), byAlias: new Map(), tagFrequency: new Map([['camera', 25]]), tagCards: new Map([['camera', cards]]), termFrequency: new Map(), search: [], lineage: {corpus_sha256: 'b'.repeat(64)}};
  const attachSampler = f => {
    f.env.RESEARCH_BACKEND.previewCandidates = async input => {
      const s = selectResearchCandidates(pool, input);
      return {candidate_ids: s.candidate_ids, candidate_set_sha256: s.candidate_set_sha256, basis: publicCandidateBasis(s)};
    };
  };

  // 1. Tag recall + same checkpoint reuses candidate_set_sha256 & 1 backend start
  const f1 = makeEnv(); attachSampler(f1);
  const a1 = await account(f1.env, 'tag-reuse-user', 'human');
  const st1 = new CloudStore(f1.env.DB); await st1.load(a1.user);
  await st1.record('feedback', a1.sid, {track: 'feed', value: 'like', content_id: 'liked-1', title: 'Camera', tags: ['camera']});
  const r1 = await begin(a1, 'rating'); assert.equal(r1.status, 201);
  const b1 = await begin(a1, 'blind'); assert.equal(b1.status, 201);
  assert.equal(f1.starts, 1);

  // Shared reveal blocked while blind companion is unsealed; allowed once both stopped
  await a1.api('/api/research/stop', {sessionId: a1.sid, studyId: r1.body.study.id});
  const earlyDetails = await a1.api(`/api/research/details?sessionId=${a1.sid}&studyId=${r1.body.study.id}`);
  assert.equal(earlyDetails.status, 409);
  await a1.api('/api/research/stop', {sessionId: a1.sid, studyId: b1.body.study.id});
  const okDetails = await a1.api(`/api/research/details?sessionId=${a1.sid}&studyId=${r1.body.study.id}`);
  assert.equal(okDetails.status, 200);

  // 2. Refresh /current restores latest reused rating study instead of older stopped job
  const b2 = await begin(a1, 'blind'); assert.equal(b2.status, 201);
  assert.equal(f1.starts, 2); // prior run was revealed -> fresh unrevealed run!
  const r2 = await begin(a1, 'rating'); assert.equal(r2.status, 201);
  assert.equal(f1.starts, 2); // reuses b2's unrevealed run!
  const cur = await a1.api(`/api/research/current?sessionId=${a1.sid}&mode=rating`);
  assert.equal(cur.body.study.id, r2.body.study.id);
  assert.equal(cur.body.study.stopped, false);
  await a1.api('/api/research/stop', {sessionId: a1.sid, studyId: r2.body.study.id});
  await a1.api('/api/research/stop', {sessionId: a1.sid, studyId: b2.body.study.id});
  const r3 = await begin(a1, 'rating');
  assert.notEqual(r3.body.study.id, r2.body.study.id);
  assert.equal(r3.body.study.stopped, false);

  // 3. In-flight pending job in rating is shared when switching to blind (1 start, not 2)
  const f2 = fixture();
  f2.env.WATERFALL_CONFIG = JSON.stringify({apiKey: 'sk-test', apiBase: 'https://api.example.test/v1', modelName: 'DeepSeek-V4.1-Flash-1214'});
  const a2 = await account(f2.env, 'pending-reuse-user', 'human');
  const pR = await begin(a2, 'rating'); assert.equal(pR.status, 202);
  const pB = await begin(a2, 'blind'); assert.equal(pB.status, 202);
  assert.equal(f2.starts, 1);
});

test('account and session exports obey shared reveal timing and prevent post-export blind reuse', async () => {
  const {gunzipSync} = await import('node:zlib');

  // A. Rating stopped while shared blind is still active -> account export hides shared methods/slates
  const f1 = makeEnv();
  const a1 = await account(f1.env, 'export-shared-lock', 'human');
  const r1 = await begin(a1, 'rating'); assert.equal(r1.status, 201);
  const b1 = await begin(a1, 'blind'); assert.equal(b1.status, 201);
  assert.equal(f1.starts, 1);
  await a1.api('/api/research/stop', {sessionId: a1.sid, studyId: r1.body.study.id});
  const accRaw = await a1.raw('/api/export');
  assert.equal(accRaw.status, 200);
  const accData = JSON.parse(gunzipSync(Buffer.from(await accRaw.arrayBuffer())).toString('utf8'));
  assert.equal(accData.tables.studies.length, 0);
  assert.equal(accData.tables.slates.length, 0);
  assert.equal(accData.manifest.selection.unfinished_studies, 2);

  // B. Exporting a sealed rating (account export) marks run revealed -> subsequent blind gets a fresh run
  const f2 = makeEnv();
  const a2 = await account(f2.env, 'export-account-reveal', 'human');
  const r2 = await begin(a2, 'rating'); assert.equal(r2.status, 201);
  await a2.api('/api/research/stop', {sessionId: a2.sid, studyId: r2.body.study.id});
  const acc2 = await a2.raw('/api/export'); assert.equal(acc2.status, 200);
  const b2 = await begin(a2, 'blind'); assert.equal(b2.status, 201);
  assert.equal(f2.starts, 2);

  // C. Session JSON export on a sealed rating also marks run revealed -> subsequent blind gets a fresh run
  const f3 = makeEnv();
  const a3 = await account(f3.env, 'export-session-reveal', 'human');
  const r3 = await begin(a3, 'rating'); assert.equal(r3.status, 201);
  await a3.api('/api/research/stop', {sessionId: a3.sid, studyId: r3.body.study.id});
  const ses3 = await a3.api(`/api/export?sessionId=${a3.sid}&format=json`); assert.equal(ses3.status, 200);
  const b3 = await begin(a3, 'blind'); assert.equal(b3.status, 201);
  assert.equal(f3.starts, 2);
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
