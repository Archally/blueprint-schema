import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';

const ruleId = 'dependency-direction-unstated';
const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === ruleId);
const extensions = await loadExtensions(rules);
const check = (relationship, direction, targetType = 'Context') => runChecker({
  entities: [
    { id: 'BC001', displayId: 'Orders', type: 'Context', data: {} },
    { id: 'BC002', displayId: 'Customers', type: targetType, data: {} },
  ],
  relations: [{ type: 'context_depends_on', source: 'BC001', target: 'BC002', data: { relationship, direction } }],
}, rules, {}, extensions);

test('asks for polarity only on a directional dependency with a resolved target', () => {
  assert.deepEqual(check('conformist', 'downstream'), []);
  assert.deepEqual(check('conformist', 'peer'), []);
  assert.deepEqual(check('conformist', undefined, 'Missing'), []);
  for (const relationship of ['partnership', 'shared-kernel', 'separate-ways']) {
    assert.deepEqual(check(relationship), []);
  }
  const issues = check('conformist');
  assert.equal(issues.length, 1);
  assert.equal(issues[0].ruleId, ruleId);
  assert.equal(issues[0].severity, 'warn');
  assert.match(issues[0].message, /Orders.*dependencies.*Customers.*direction/);
});
