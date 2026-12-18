import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadRules, loadExtensions, runChecker } from '@archally/semantic-checker';
import { capabilityParentIndex } from './capability-parentage.mjs';

const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === 'capability-parentage-conflict');
const extensions = await loadExtensions(rules);
const capability = (id, children = [], data = {}, fileOrigin = 'capability.yaml') => ({
  id: `${fileOrigin}:${id}`, fileOrigin, type: 'Capability',
  data: { id, name: id, children: children.map(child => child.data), ...data },
});
const check = model => runChecker({ relations: [], ...model }, rules, {}, extensions);

test('one authored placement including a feature leaf survives serialization', () => {
  const leaf = capability('CAP003', [], { kind: 'feature' });
  const parent = capability('CAP001', [leaf]);
  const model = JSON.parse(JSON.stringify({ entities: [parent, leaf] }));
  assert.deepEqual([...capabilityParentIndex(model).parents.get(leaf.id)], [parent.id]);
  assert.deepEqual(check(model), []);
});

test('one additional parent warns once before either parent can be selected', () => {
  const leaf = capability('CAP003', [], { kind: 'feature' });
  const first = capability('CAP001', [leaf]);
  const second = capability('CAP002', [leaf]);
  const model = { entities: [second, first, leaf] };
  assert.deepEqual(new Set(capabilityParentIndex(model).parents.get(leaf.id)), new Set([first.id, second.id]));
  const issues = check(model);
  assert.deepEqual(issues.map(issue => [issue.ruleId, issue.severity]), [['capability-parentage-conflict', 'warn']]);
  assert.match(issues[0].message, /CAP001.*CAP002/);
});

test('a repeated declaration under one parent remains visible after identical handles collapse', () => {
  const leaf = capability('CAP003');
  const parent = capability('CAP001', [leaf, leaf]);
  const issues = check({ entities: [parent, leaf] });
  assert.equal(issues.length, 1);
  assert.match(issues[0].message, /2 declarations or nested placements/);
});

test('cloned child references stay file-local without inventing a unique identity', () => {
  const first = capability('CAP003');
  const second = capability('CAP003', [], {}, 'another.yaml');
  const sameFileDuplicate = { ...first, id: 'alternate-handle' };
  const parent = capability('CAP001', [first]);
  const model = JSON.parse(JSON.stringify({ entities: [parent, first, second, sameFileDuplicate] }));
  const index = capabilityParentIndex(model);
  assert.equal(index.parents.size, 0);
  assert.ok(index.uncertain.has(first.id));
  assert.ok(index.uncertain.has(sameFileDuplicate.id));
  const issues = check(model);
  assert.equal(issues.length, 2);
  assert.ok(issues.some(issue => /\/children\/0\/id names CAP003 \(ambiguous\)/.test(issue.message)));
});

function resolvedChain() {
  const second = capability('CAP002');
  const first = capability('CAP001', [second]);
  return { first, second, entities: [first, second] };
}

test('changing one child ID on a resolved chain emits only its unresolved path', () => {
  const { first, entities } = resolvedChain();
  assert.deepEqual(check({ entities }), []);
  first.data.children[0] = { ...first.data.children[0], id: 'CAP404' };
  const issues = check({ entities });
  assert.deepEqual(issues.map(issue => [issue.ruleId, issue.severity]), [['capability-parentage-conflict', 'warn']]);
  assert.match(issues[0].message, /\/children\/0\/id names CAP404 \(unresolved\)/);
  assert.doesNotMatch(issues[0].message, /parent claims|parent cycle|declarations or nested placements/);
});

test('one closing edge on a resolved chain emits only a directed cycle witness', () => {
  const { first, second, entities } = resolvedChain();
  assert.deepEqual(check({ entities }), []);
  second.data.children.push(first.data);
  const issues = check({ entities });
  assert.deepEqual(issues.map(issue => [issue.ruleId, issue.severity]), [['capability-parentage-conflict', 'warn']]);
  assert.match(issues[0].message, /parent cycle: CAP001 \(CAP001\) → CAP002 \(CAP002\) → CAP001 \(CAP001\)/);
  assert.doesNotMatch(issues[0].message, /parent claims|unresolved|declarations or nested placements/);
});

test('one competing parent claim preserves the resolved cycle witness', () => {
  const { first, second, entities } = resolvedChain();
  second.data.children.push(first.data);
  const outsider = capability('CAP003');
  const control = check({ entities: [...entities, outsider] });
  assert.equal(control.length, 1);
  assert.match(control[0].message, /parent cycle/);
  assert.doesNotMatch(control[0].message, /parent claims/);

  outsider.data.children.push(first.data);
  const issues = check({ entities: [...entities, outsider] });
  assert.deepEqual(issues.map(issue => [issue.ruleId, issue.severity]), [['capability-parentage-conflict', 'warn']]);
  assert.match(issues[0].message, /parent claims: CAP002 \(CAP002\), CAP003 \(CAP003\)/);
  assert.match(issues[0].message, /parent cycle: CAP001 \(CAP001\) → CAP002 \(CAP002\) → CAP001 \(CAP001\)/);
});
