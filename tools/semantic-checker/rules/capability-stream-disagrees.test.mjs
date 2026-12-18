import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadRules, loadExtensions, runChecker } from '@archally/semantic-checker';

const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === 'capability-stream-disagrees');
const extensions = await loadExtensions(rules);
const stream = { id: 'stream', type: 'ValueStream', data: { id: 'VS001', name: 'Deliver an order' } };
const other = { id: 'other', type: 'ValueStream', data: { id: 'VS002', name: 'Return an order' } };
const capability = refs => ({ id: 'cap', type: 'Capability', data: { id: 'CAP001', name: 'Pack an order', value_stream_refs: refs } });
const stage = name => ({ source: stream.id, target: 'cap', type: 'value_stream_capability', data: { stage: name } });
const check = (refs, relations, extra = []) => runChecker({
  entities: [capability(refs), stream, other, ...extra], relations,
}, rules, {}, extensions);

test('a later stage supplies the authoritative backlink, and duplicate matches are harmless', () => {
  assert.deepEqual(check(['VS001', 'VS001'], [stage('Dispatch')]), []);
  assert.deepEqual(check(['VS001'], [stage('Pack'), stage('Dispatch')]), []);
});

test('one additional stated backlink to a different stream warns', () => {
  const issues = check(['VS001', 'VS002'], [stage('Dispatch')]);
  assert.deepEqual(issues.map(issue => [issue.ruleId, issue.severity]), [['capability-stream-disagrees', 'warn']]);
  assert.match(issues[0].message, /VS002 \(Return an order\).*\/value_stream_refs/);
});

test('omission and an empty optional backlink list leave the forward link valid', () => {
  assert.deepEqual(check(undefined, [stage('Dispatch')]), []);
  assert.deepEqual(check([], [stage('Dispatch')]), []);
});

test('an unrelated edge supplies no stage evidence and ambiguous ids are not compared', () => {
  assert.equal(check(['VS001'], [{ ...stage('Dispatch'), type: 'capability_value_stream' }]).length, 1);
  assert.deepEqual(check(['VS001', 'VS404'], [], [{ ...stream, id: 'another-stream' }]), []);
});
