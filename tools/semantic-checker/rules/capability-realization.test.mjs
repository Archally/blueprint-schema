import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadRules, loadExtensions, runChecker } from '@archally/semantic-checker';
import { realizedCapabilityHandles } from './capability-realization.mjs';

const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === 'capability-realization-unresolved');
const extensions = await loadExtensions(rules);
const record = (id, type, data = {}) => ({ id, type, data: { id, name: id, ...data } });
const edge = (source, type, target) => ({ source, type, target });
const check = model => runChecker(model, rules, {}, extensions);
const context = record('BC001', 'Context');

function infrastructureModel(role) {
  const feature = record('CAP003', 'Capability', { kind: 'feature', realized_in: ['BC001'] });
  const branch = record('CAP002', 'Capability', { children: [feature.data] });
  const root = record('CAP001', 'Capability', { children: [branch.data] });
  const resource = record('RES001', 'InfraResource', { iac_refs: [{ locator: 'module.checkout:queue', role }] });
  return { entities: [root, branch, feature, context, resource], relations: [
    edge(feature.id, 'capability_realized_in', context.id),
    edge(resource.id, 'resource_serves_context', context.id),
  ] };
}

test('existing IaC in a realizing context supplies the complete ancestor chain', () => {
  const model = infrastructureModel('defines');
  assert.deepEqual([...realizedCapabilityHandles(model)], ['CAP003', 'CAP002', 'CAP001']);
  assert.deepEqual(check(model), []);
});

test('one IaC role change to planned removes evidence and produces a warning on the claim', () => {
  for (const role of ['planned', 'gap']) {
    const model = infrastructureModel(role);
    assert.deepEqual([...realizedCapabilityHandles(model)], []);
    const issues = check(model);
    assert.deepEqual(issues.map(issue => [issue.ruleId, issue.severity]), [['capability-realization-unresolved', 'warn']]);
    assert.match(issues[0].message, /CAP003.*\/realized_in/);
  }
});

test('unrelated resources with IaC do not establish realization', () => {
  const model = infrastructureModel('defines');
  model.relations.pop();
  assert.equal(check(model).length, 1);
});

test('only a resolved operation target supplies operation realization', () => {
  const feature = record('CAP003', 'Capability', { operations: ['shop.CMD001'] });
  const operation = record('CMD001', 'Operation');
  const placeholder = record('missing', 'Missing');
  const model = { entities: [feature, operation, placeholder], relations: [
    edge(feature.id, 'capability_operation', operation.id),
  ] };
  assert.deepEqual(check(model), []);
  const broken = { ...model, relations: [edge(feature.id, 'capability_operation', placeholder.id)] };
  assert.equal(check(broken).length, 1);
});

test('an unresolved parent conflict never attributes evidence via a first-parent choice', () => {
  const model = infrastructureModel('defines');
  const feature = model.entities.find(entity => entity.id === 'CAP003');
  model.entities.push(record('CAP004', 'Capability', { children: [feature.data] }));
  assert.deepEqual([...realizedCapabilityHandles(model)], ['CAP003']);
});
