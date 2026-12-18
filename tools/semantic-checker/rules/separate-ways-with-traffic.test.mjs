import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';

const ruleId = 'separate-ways-with-traffic';
const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === ruleId);
const extensions = await loadExtensions(rules);
const check = (relationship, traffic = true, endpoints = ['BC001', 'BC002']) => runChecker({
  entities: endpoints.map(id => ({ id, displayId: id, type: 'Context', data: {} })),
  relations: [
    { type: 'context_depends_on', source: 'BC001', target: 'BC002', data: { relationship } },
    ...(traffic ? [{ type: 'contract_traffic', source: 'BC002', target: 'BC001', data: { operation_count: 1 } }] : []),
  ],
}, rules, {}, extensions);

test('compares separate ways with resolved contract traffic in either direction', () => {
  assert.deepEqual(check('conformist'), []);
  assert.deepEqual(check('separate-ways', false), []);
  assert.deepEqual(check('separate-ways', true, ['BC001']), []);
  const issues = check('separate-ways');
  assert.equal(issues.length, 1);
  assert.equal(issues[0].ruleId, ruleId);
  assert.equal(issues[0].severity, 'warn');
  assert.match(issues[0].message, /BC001.*dependencies.*BC002/);
});
