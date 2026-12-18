import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';

const ruleId = 'context-owner-ambiguous';
const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === ruleId);
const extensions = await loadExtensions(rules);
const owner = (source, target, arm, inherited = false) => ({ type: 'owned_by', source, target, data: { arm, inherited } });
const check = (relations, data = {}) => runChecker({
  entities: [
    { id: 'context', displayId: 'Orders', type: 'Context', data },
    { id: 'other', displayId: 'Cart', type: 'Context', data: {} },
    { id: 'team', displayId: 'TM001', type: 'Team', data: {} },
    { id: 'dept', displayId: 'DPT001', type: 'Department', data: {} },
    { id: 'unknown', displayId: 'PRT999', type: 'Missing', data: {} },
  ],
  relations,
}, rules, {}, extensions);

test('reports competing owner arms and keeps a name beside a reference as descriptive evidence', () => {
  const clean = [owner('context', 'team', 'team')];
  assert.deepEqual(check(clean, { owned_by: { team: 'TM001', name: 'Orders team' } }), []);
  const issues = check([...clean, owner('context', 'dept', 'department')]);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].ruleId, ruleId);
  assert.equal(issues[0].severity, 'warn');
  assert.match(issues[0].message, /Orders.*owned_by.*department: DPT001.*team: TM001/);
});

test('allows an inherited owner and a shared owner across contexts', () => {
  const inherited = owner('context', 'team', 'team', true);
  assert.deepEqual(check([inherited, inherited, owner('other', 'team', 'team')]), []);
  assert.deepEqual(check([inherited, owner('context', 'dept', 'department')]), []);
  assert.deepEqual(check([inherited, owner('context', 'unknown', 'party', true)]), []);
});
