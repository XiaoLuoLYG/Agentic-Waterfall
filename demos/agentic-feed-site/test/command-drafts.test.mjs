import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commandDraft, feedChange } from '../public/command-drafts.js';
import { seeds } from '../lib/waterfall/core.mjs';

test('focus and broaden drafts use editable text and topics that exist in the sample catalog', () => {
  const focus = commandDraft('focus', { sample: true, interests: ['摄影'] });
  const broaden = commandDraft('broaden', { sample: true });
  const matches = text => seeds().filter(item => text.includes(item.topic)).map(item => item.topic);
  assert.deepEqual(matches(focus.text), [focus.topic]);
  assert.ok(matches(broaden.text).length > 1);
  assert.match(commandDraft('focus', { interests: ['摄影'] }).text, /摄影/);
});

test('restore reuses the earlier literal command with or without a subsequent prefetch', () => {
  const old = '请推荐雨天摄影的构图技巧。', current = '也看看风光。';
  const earlier = [{ command: '前一条' }, { command: old }];
  const request = snapshot => commandDraft('restore', { snapshot });
  assert.equal(request({ command: current, recent_commands: earlier }).text, old);
  assert.equal(request({ command: '', recent_commands: [...earlier, { command: current }] }).text, old);
  assert.match(request().hint, /不会回滚/);
  assert.equal(request({ command: '', recent_commands: [{ command: old }] }).text, request().text);
});

test('receipts count only net changes in rendered cards and omit undisplayed topics', () => {
  const before = new Set(['read', 'old', 'retained']);
  const after = new Set(['early', 'read', 'new', 'retained']);
  const slate = [{id:'retained', topic:'阅读'}, {id:'new', topic:'自然'}, {id:'absent', topic:'设计'}];
  const { added, summary } = feedChange(before, after, slate);
  assert.deepEqual([...added], ['early', 'new']);
  assert.match(summary, /新增 2 条（自然），移除 1 条未读/);
  assert.match(feedChange(after, after, slate).summary, /没有新增或移除/);
});
