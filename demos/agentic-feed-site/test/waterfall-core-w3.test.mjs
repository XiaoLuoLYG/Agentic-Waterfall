import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {runEpisode} from '../lib/waterfall/waterfall-core.mjs';
import {SOURCE_SHA256} from '../lib/waterfall/waterfall-version.mjs';

const ok = obj => ({status: 'success', finish_reason: 'stop', content: JSON.stringify(obj), attempt_id: 't'});

test('waterfall-version.mjs SOURCE_SHA256 matches waterfall-core.mjs bytes', () => {
  const sha = createHash('sha256').update(readFileSync(new URL('../lib/waterfall/waterfall-core.mjs', import.meta.url))).digest('hex');
  assert.equal(SOURCE_SHA256, sha);
});

test('acquire mode keeps recent-20 folding and skips fixed-candidate batching/verification', async () => {
  const input = {
    observation: {
      schema_version: 'agentic-waterfall-v1', decision_id: 'acq1', user_id: 'u1', session_id: 's1',
      observed_at: null, trigger: 'feed', dialogue: [],
      behavior_events: Array.from({length: 30}, (_, i) => ({id: `ev${i}`, type: 'play', payload: {watch_ratio: 3, text: 'x'.repeat(2500)}})),
      user_state: {version: 0, records: []},
      environment: {candidate_pool: [{id: 'c1', title: 'A'}], pending_queue: [], visible_item_ids: [], sources: [{id: 's', modes: ['search']}]},
    },
    protocol: {mode: 'acquire', top_k: 5, require_full_ranking: false, max_model_calls: 4, max_tool_calls: 5, max_acquired_items: 20, max_output_tokens: 4096},
  };
  let seenBodies = [];
  const res = await runEpisode(input, {
    experiment: 'kuairec',
    modelCall: async req => {
      const body = JSON.parse(req.messages.at(-1).content);
      seenBodies.push(body);
      if (seenBodies.length === 1) {
        return ok({decision_id: 'acq1', actions: [{action_id: 'u1', kind: 'update_state', arguments: {base_version: 0, edits: [{op: 'upsert', record: {id: 'r1', kind: 'preference', key: 'k', value: 'v', scope: 'user', scope_id: 'u1', status: 'active', basis: 'observed', evidence_refs: ['ev0']}}]}, evidence_refs: ['ev0'], depends_on: []}]});
      }
      return ok({decision_id: 'acq1', actions: [{action_id: 'rec1', kind: 'recommend', arguments: {ordered_candidate_indices: [1], delivery: 'replace_pending'}, evidence_refs: [], depends_on: []}]});
    },
  });
  assert.equal(res.status, 'submitted');
  assert.equal(seenBodies[1].observation.behavior_events.recent_20_events.length, 20);
  assert.equal(res.model_request_count, 2);
});

test('fixed_candidates compact cold-start ranks in 1 call with cold-start calibration', async () => {
  const input = {
    observation: {
      schema_version: 'agentic-waterfall-v1', decision_id: 'cs1', user_id: 'u1', session_id: 's1',
      observed_at: null, trigger: 'bench', dialogue: [], behavior_events: [], user_state: {version: 0, records: []},
      environment: {candidate_pool: Array.from({length: 20}, (_, i) => ({id: `c${i + 1}`, title: `Item ${i + 1}`})), pending_queue: [], visible_item_ids: [], sources: []},
    },
    protocol: {mode: 'fixed_candidates', top_k: 20, require_full_ranking: true, max_model_calls: 6, max_tool_calls: 0, max_acquired_items: 0, max_output_tokens: 4096},
  };
  let promptText = '';
  const res = await runEpisode(input, {
    experiment: 'agentrecbench',
    modelCall: async req => {
      promptText = req.messages.at(-1).content;
      return ok({decision_id: 'cs1', actions: [{action_id: 'r1', kind: 'recommend', arguments: {ordered_candidate_indices: Array.from({length: 20}, (_, i) => i + 1), delivery: 'replace_pending'}, evidence_refs: [], depends_on: []}]});
    },
  });
  assert.equal(res.status, 'submitted');
  assert.equal(res.model_request_count, 1);
  assert.match(promptText, /COLD-START CALIBRATION/);
});

test('fixed_candidates long-history large pool retains positive+recent events and runs top-20 verification', async () => {
  const events = Array.from({length: 70}, (_, i) => ({id: `ev${i}`, type: 'exposure', payload: {long_view: i < 45 ? 1 : 0, text: 'x'.repeat(1200)}}));
  const input = {
    observation: {
      schema_version: 'agentic-waterfall-v1', decision_id: 'lh1', user_id: 'u2', session_id: 's2',
      observed_at: null, trigger: 'bench', dialogue: [], behavior_events: events, user_state: {version: 0, records: []},
      environment: {candidate_pool: Array.from({length: 60}, (_, i) => ({id: `c${i + 1}`, title: `V${i + 1}`})), pending_queue: [], visible_item_ids: [], sources: []},
    },
    protocol: {mode: 'fixed_candidates', top_k: 60, require_full_ranking: true, max_model_calls: 8, max_tool_calls: 0, max_acquired_items: 0, max_output_tokens: 4096},
  };
  const calls = [];
  const res = await runEpisode(input, {
    experiment: 'kuairand',
    modelCall: async req => {
      const body = JSON.parse(req.messages.at(-1).content);
      calls.push(body);
      if (calls.length === 1) return ok({decision_id: 'lh1', actions: [{action_id: 's1', kind: 'update_state', arguments: {base_version: 0, edits: [{op: 'upsert', record: {id: 'r1', kind: 'preference', key: 'k', value: 'v', scope: 'user', scope_id: 'u2', status: 'active', basis: 'observed', evidence_refs: ['ev0']}}]}, evidence_refs: ['ev0'], depends_on: []}]});
      if (calls.length === 2) return ok({decision_id: 'lh1', actions: [{action_id: 'rc1', kind: 'recommend', arguments: {candidate_scores: Array.from({length: 60}, (_, i) => [i + 1, 100 - i]), delivery: 'replace_pending'}, evidence_refs: [], depends_on: []}]});
      const shortlist = body.observation.environment.candidate_pool.map(x => x.candidate_index);
      return ok({decision_id: 'lh1', actions: [{action_id: 'rc2', kind: 'recommend', arguments: {ordered_candidate_indices: [...shortlist].reverse(), delivery: 'replace_pending'}, evidence_refs: [], depends_on: []}]});
    },
  });
  assert.equal(res.status, 'submitted');
  assert.equal(calls.length, 3);
  assert.equal(calls[0].context.output_requirements.recommendation_contract.step, 'update_state_only');
  assert.equal(calls[1].observation.behavior_events.recent_20_events.length, 60); // 40 latest positive + 20 latest
  assert.equal(calls[2].context.verification_step, true);
  assert.equal(res.ordered_item_ids.length, 60);
  assert.equal(res.ordered_item_ids[0], 'c20');
  assert.equal(res.ordered_item_ids[20], 'c21');
});

test('fixed_candidates short-history large pool uses bounded batches with index fallback and top-20 verification', async () => {
  const input = {
    observation: {
      schema_version: 'agentic-waterfall-v1', decision_id: 'sh1', user_id: 'u3', session_id: 's3',
      observed_at: null, trigger: 'bench', dialogue: [],
      behavior_events: [{id: 'ev0', type: 'click', payload: {title: 'Tech news'}}],
      user_state: {version: 0, records: []},
      environment: {candidate_pool: Array.from({length: 40}, (_, i) => ({id: `n${i + 1}`, title: `News ${i + 1}`})), pending_queue: [], visible_item_ids: [], sources: []},
    },
    protocol: {mode: 'fixed_candidates', top_k: 40, require_full_ranking: true, max_model_calls: 10, max_tool_calls: 0, max_acquired_items: 0, max_output_tokens: 4096},
  };
  let n = 0;
  const res = await runEpisode(input, {
    experiment: 'mind',
    modelCall: async req => {
      n++;
      const body = JSON.parse(req.messages.at(-1).content);
      const idxs = body.observation.environment.candidate_pool.map(x => x.candidate_index);
      if (n === 1) return ok({decision_id: 'sh1', actions: [{action_id: 's1', kind: 'update_state', arguments: {base_version: 0, edits: [{op: 'upsert', record: {id: 'r1', kind: 'preference', key: 'k', value: 'tech', scope: 'user', scope_id: 'u3', status: 'active', basis: 'observed', evidence_refs: ['ev0']}}]}, evidence_refs: ['ev0'], depends_on: []}]});
      if (n === 2) return ok({decision_id: 'sh1', actions: [{action_id: 'b1', kind: 'recommend', arguments: {candidate_scores: idxs.map((idx, j) => [idx, 90 - j]), delivery: 'replace_pending'}, evidence_refs: [], depends_on: []}]});
      if (n === 3) return ok({decision_id: 'sh1', actions: [{action_id: 'b2', kind: 'recommend', arguments: {ordered_candidate_indices: [...idxs], delivery: 'replace_pending'}, evidence_refs: [], depends_on: []}]});
      return ok({decision_id: 'sh1', actions: [{action_id: 'v1', kind: 'recommend', arguments: {ordered_candidate_indices: idxs, delivery: 'replace_pending'}, evidence_refs: [], depends_on: []}]});
    },
  });
  assert.equal(res.status, 'submitted');
  assert.equal(n, 4); // 1 state + 2 batches (2nd using ordered_candidate_indices fallback) + 1 verify
  assert.equal(res.ordered_item_ids.length, 40);
  assert.equal(new Set(res.ordered_item_ids).size, 40);
});

test('top-20 verification rejects missing or out-of-shortlist indices and preserves tail ranks 21..N', async () => {
  const make26 = () => ({
    observation: {
      schema_version: 'agentic-waterfall-v1', decision_id: 'v26', user_id: 'u4', session_id: 's4',
      observed_at: null, trigger: 'bench', dialogue: [],
      behavior_events: [{id: 'ev0', type: 'click', payload: {title: 'Science'}}],
      user_state: {version: 0, records: []},
      environment: {candidate_pool: Array.from({length: 26}, (_, i) => ({id: `n${i + 1}`, title: `News ${i + 1}`})), pending_queue: [], visible_item_ids: [], sources: []},
    },
    protocol: {mode: 'fixed_candidates', top_k: 26, require_full_ranking: true, max_model_calls: 20, max_tool_calls: 0, max_acquired_items: 0, max_output_tokens: 4096},
  });
  for (const mode of ['valid', 'missing_one', 'full_reverse_26', 'extra_recommend', 'conflicting_ids']) {
    let n = 0, initTop20 = null, initTail = null;
    const res = await runEpisode(make26(), {
      experiment: 'mind',
      modelCall: async req => {
        n++;
        const body = JSON.parse(req.messages.at(-1).content);
        const idxs = body.observation.environment.candidate_pool.map(x => x.candidate_index);
        if (n === 1) return ok({decision_id: 'v26', actions: [{action_id: 's1', kind: 'update_state', arguments: {base_version: 0, edits: [{op: 'upsert', record: {id: 'r1', kind: 'preference', key: 'k', value: 'science', scope: 'user', scope_id: 'u4', status: 'active', basis: 'observed', evidence_refs: ['ev0']}}]}, evidence_refs: ['ev0'], depends_on: []}]});
        if (n === 2 || n === 3) return ok({decision_id: 'v26', actions: [{action_id: `b${n}`, kind: 'recommend', arguments: {candidate_scores: idxs.map(idx => [idx, 100 - idx]), delivery: 'replace_pending'}, evidence_refs: [], depends_on: []}]});
        assert.equal(body.context.verification_step, true);
        initTop20 = body.observation.environment.candidate_pool.map(x => x.id);
        initTail = Array.from({length: 26}, (_, i) => `n${i + 1}`).filter(id => !initTop20.includes(id));
        const fullReverse = Array.from({length: 26}, (_, i) => 26 - i);
        const order = mode === 'missing_one' ? idxs.slice(0, 19) : mode === 'full_reverse_26' ? fullReverse : [...idxs].reverse();
        const rec = {action_id: 'verify', kind: 'recommend', arguments: {ordered_candidate_indices: order, delivery: 'replace_pending'}, evidence_refs: [], depends_on: []};
        if (mode === 'conflicting_ids') rec.arguments.ordered_item_ids = [...body.observation.environment.pending_queue].reverse();
        const actions = [rec];
        if (mode === 'extra_recommend') actions.push({...rec, action_id: 'second', arguments: {...rec.arguments, ordered_candidate_indices: fullReverse}, depends_on: ['verify']});
        return ok({decision_id: 'v26', actions});
      },
    });
    assert.equal(res.status, 'submitted');
    assert.equal(n, 4);
    assert.equal(res.ordered_item_ids.length, 26);
    assert.deepEqual(res.ordered_item_ids.slice(20), res.initial_ordered_item_ids.slice(20));
    if (mode === 'valid') {
      assert.deepEqual(res.ordered_item_ids.slice(0, 20), [...initTop20].reverse());
    } else {
      assert.deepEqual(res.ordered_item_ids, res.initial_ordered_item_ids);
      for (const tailId of initTail) assert.ok(!res.ordered_item_ids.slice(0, 20).includes(tailId));
    }
  }
});
