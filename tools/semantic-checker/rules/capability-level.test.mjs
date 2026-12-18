import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadRules, loadExtensions, runChecker } from '@archally/semantic-checker';
import { capabilityDepths } from './capability-level.mjs';

const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === 'capability-level-disagrees');
const extensions = await loadExtensions(rules);
const cap = (id, level, children = [], kind = 'capability') => ({
  id, type: 'Capability', data: { id, name: id, level, kind, children: children.map(child => child.data) },
});
const check = entities => runChecker({ entities, relations: [] }, rules, {}, extensions);

test('valid levels include the feature at depth three', () => {
  const leaf = cap('CAP003', 3, [], 'feature');
  const branch = cap('CAP002', 2, [leaf]);
  const root = cap('CAP001', 1, [branch]);
  assert.deepEqual(check([leaf, branch, root]), []);
});

test('one authored level change on a feature warns at its actual depth', () => {
  const leaf = cap('CAP003', 2, [], 'feature');
  const branch = cap('CAP002', 2, [leaf]);
  const root = cap('CAP001', 1, [branch]);
  const issues = check([root, branch, leaf]);
  assert.deepEqual(issues.map(issue => [issue.ruleId, issue.severity]), [['capability-level-disagrees', 'warn']]);
  assert.match(issues[0].message, /CAP003.*level 2.*depth 3/);
});

test('a top-level record with level two warns independently of missing declarations', () => {
  const issues = check([cap('CAP001', 2)]);
  assert.equal(issues.length, 1);
  assert.match(issues[0].message, /level 2.*depth 1/);
});

test('conflicted or cyclic placement cannot create an asserted depth for its descendants', () => {
  const leaf = cap('CAP004', 1);
  const child = cap('CAP003', 1, [leaf]);
  const root = cap('CAP001', 1, [child]);
  const other = cap('CAP002', 1, [child]);
  const cycle = cap('CAP005', 1);
  cycle.data.children.push(cycle.data);
  const model = { entities: [cycle, leaf, other, child, root] };
  assert.deepEqual([...capabilityDepths(model)], [['CAP002', 1], ['CAP001', 1]]);
  assert.deepEqual(check(model.entities), []);
});
