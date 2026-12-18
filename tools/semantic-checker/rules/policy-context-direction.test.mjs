import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';

const ruleId = 'policy-context-direction';
const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === ruleId);
const extensions = await loadExtensions(rules);
const edge = (type, source, target, data) => ({ type, source, target, data });
const membership = [
  edge('handled_by', 'CMD001', 'BC001'),
  edge('handled_by', 'EVT001', 'BC002'),
  edge('reacts_to', 'CMD001', 'EVT001', { policy: 'apply' }),
];
const check = (relations, omit = '') => runChecker({
  entities: [
    { id: 'BC001', displayId: 'Reactor', type: 'Context', data: {} },
    { id: 'BC002', displayId: 'Trigger', type: 'Context', data: {} },
    { id: 'CMD001', displayId: 'CMD001', type: 'Operation', data: {} },
    { id: 'EVT001', displayId: 'EVT001', type: 'Operation', data: {} },
  ].filter(entity => entity.id !== omit),
  relations: [...membership, ...relations],
}, rules, {}, extensions);
const dependency = (direction, relationship = 'conformist') =>
  edge('context_depends_on', 'BC001', 'BC002', { direction, relationship });

test('asks for a compatible policy host and compares the declared polarity', () => {
  const traffic = edge('contract_traffic', 'BC001', 'BC002');
  assert.deepEqual(check([dependency('downstream'), traffic]), []);
  const [issue] = check([dependency('upstream'), traffic]);
  assert.equal(issue.ruleId, ruleId);
  assert.equal(issue.severity, 'warn');
  assert.match(issue.message, /EVT001.*Reactor.*Trigger.*upstream/);
  assert.match(check([])[0].message, /no compatible dependency/);
  assert.deepEqual(check([traffic]), []);
  assert.deepEqual(check([dependency('upstream', 'partnership')]), []);
  assert.deepEqual(check([dependency('upstream')], 'EVT001'), []);
});

test('excludes separate ways from policy hosts', () => {
  assert.match(check([dependency('peer', 'separate-ways')])[0].message, /no compatible dependency/);
});
