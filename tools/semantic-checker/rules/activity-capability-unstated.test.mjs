import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadRules, loadExtensions, runChecker } from '@archally/semantic-checker';

const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === 'activity-capability-unstated');
const extensions = await loadExtensions(rules);

/** A process as the model builder hands it to the checker; `_ends` is derived on the v2.8 line only. */
function process(activities, { line = 'v2.8' } = {}) {
  return {
    id: 'orders-story-PRC001', displayId: 'orders.PRC001', name: 'Take an order', type: 'Process',
    data: { title: 'Take an order', activities, ...(line === 'v2.8' ? { _ends: [] } : {}) },
  };
}

const check = entities => runChecker({ entities, relations: [] }, rules, {}, extensions);

test('the rule loads at info severity', () => {
  assert.equal(rules.length, 1);
  assert.equal(rules[0].severity, 'info');
});

test('one finding per process names every activity whose list is absent or empty, a manual one included', () => {
  const issues = check([process([
    { id: 'PA001', name: 'Read the request', capabilities: ['CAP001'] },
    { id: 'PA002', name: 'Review', entry_operation: 'orders.CMD001' },
    { id: 'PA003', name: 'File it', capabilities: [] },
  ])]);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].severity, 'info');
  assert.equal(issues[0].entityId, 'orders.PRC001');
  assert.match(issues[0].message, /2 of 3 activities state no capabilities: PA002, PA003\./);
});

test('a process whose every activity states a capability, a manual one included, is silent', () => {
  assert.deepEqual(check([process([
    { id: 'PA001', name: 'Read the request', capabilities: ['CAP001'] },
    { id: 'PA002', name: 'Review', entry_operation: 'orders.CMD001', capabilities: ['CAP002'] },
  ])]), []);
});

test('a process with no activities is silent', () => {
  assert.deepEqual(check([process([])]), []);
});

test('the same process on an older line, where the builder derives no end attachments, is silent', () => {
  assert.deepEqual(check([process([{ id: 'PA001', name: 'Review', entry_operation: 'orders.CMD001' }], { line: 'v2.7' })]), []);
});
