import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';

const ruleId = 'shared-store-without-common-resource';
const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === ruleId);
const extensions = await loadExtensions(rules);
const edge = (type, source, target) => ({ type, source, target });

function modelOf({ readStore = 'primary', writeStore = 'primary', readRefs = ['cache'], writeRefs = ['cache'], coupling = 'shareddata' } = {}) {
  const declarations = [
    ['provider', 'Service', { resource_refs: writeRefs }],
    ['consumer', 'Service', { resource_refs: readRefs }],
    ['writer', 'Contract', { _contractType: 'shareddata', store_ref: writeStore }],
    ['reader', 'Contract', { _contractType: coupling, store_ref: readStore }],
    ['document', 'Operation', { kind: 'document' }],
    ['primary', 'InfraResource'], ['secondary', 'InfraResource'], ['cache', 'InfraResource'],
  ];
  const resourceIds = new Set(declarations.filter(([, type]) => type === 'InfraResource').map(([id]) => id));
  return {
    entities: declarations.map(([id, type, data = {}]) => ({ id, type, data, displayId: id })),
    relations: [
      edge('provides', 'provider', 'writer'),
      edge('provides', 'consumer', 'reader'),
      edge('contract_writes', 'writer', 'document'),
      edge('contract_reads', 'reader', 'document'),
      ...writeRefs.filter(ref => resourceIds.has(ref)).map(resource => edge('uses_resource', 'provider', resource)),
      ...readRefs.filter(ref => resourceIds.has(ref)).map(resource => edge('uses_resource', 'consumer', resource)),
      ...[writeStore, readStore].flatMap((resource, index) => ['primary', 'secondary'].includes(resource)
        ? [edge('contract_store', ['writer', 'reader'][index], resource)] : []),
    ],
  };
}

const check = model => runChecker(model, rules, {}, extensions);

test('reports different resolved stores on the same document even when the services share a resource', () => {
  const clean = modelOf();
  const broken = modelOf({ readStore: 'secondary' });
  assert.deepEqual(clean.relations.slice(0, -1), broken.relations.slice(0, -1));
  assert.deepEqual(broken.relations.at(-1), edge('contract_store', 'reader', 'secondary'));
  assert.deepEqual(check(clean), []);
  const issues = check(broken);
  assert.equal(issues.length, 2);
  assert.ok(issues.every(issue => issue.ruleId === ruleId && issue.severity === 'warn'));
  assert.ok(issues.every(issue => /document.*primary.*secondary|document.*secondary.*primary/.test(issue.message)));
});

test('accepts a shared explicit store despite disjoint service resources', () => {
  assert.deepEqual(check(modelOf({ readRefs: ['secondary'], writeRefs: ['primary'] })), []);
});

test('uses service resources as fallback when a store is omitted', () => {
  assert.equal(check(modelOf({ readStore: null, readRefs: ['secondary'] })).length, 2);
  assert.deepEqual(check(modelOf({ readStore: null, readRefs: ['primary'] })), []);
  assert.equal(check(modelOf({ readStore: null, writeStore: null, readRefs: ['secondary'], writeRefs: ['primary'] })).length, 2);
});

test('leaves unresolved explicit references and different coupling kinds quiet', () => {
  assert.deepEqual(check(modelOf({ readStore: 'unknown', readRefs: ['secondary'] })), []);
  assert.deepEqual(check(modelOf({ readStore: 'secondary', coupling: 'scheduledtransfer' })), []);
});

test('defers conflicting resource inventories if either contains an unresolved reference', () => {
  for (const writeStore of [null, 'primary']) {
    const fixture = { readStore: null, writeStore, writeRefs: ['primary'] };
    assert.equal(check(modelOf({ ...fixture, readRefs: ['secondary'] })).length, 2);
    assert.deepEqual(check(modelOf({ ...fixture, readRefs: ['missing'] })), []);
    assert.deepEqual(check(modelOf({ ...fixture, readRefs: ['secondary', 'missing'] })), []);
  }
});
