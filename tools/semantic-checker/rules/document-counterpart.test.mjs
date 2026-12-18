import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';

const READ = 'shared-document-read-without-writer';
const WRITE = 'shared-document-write-without-reader';
const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => [READ, WRITE].includes(rule.id));
const extensions = await loadExtensions(rules);
const edge = (type, source, target) => ({ type, source, target });

function modelOf({ readOperation = 'snapshot', coupling = 'shareddata', reader = 'consumer', extra = [] } = {}) {
  const declarations = [
    ['provider', 'Service'], ['consumer', 'Service'], ['third', 'Service'],
    ['write-contract', 'Contract', { _contractType: 'shareddata' }],
    ['read-contract', 'Contract', { _contractType: coupling }],
    ['third-contract', 'Contract', { _contractType: 'shareddata' }],
    ['snapshot', 'Operation', { kind: 'document' }],
    ['daily', 'Operation', { kind: 'document' }],
  ];
  return {
    entities: declarations.map(([id, type, data = {}]) => ({ id, type, data, displayId: id })),
    relations: [
      edge('provides', 'provider', 'write-contract'),
      edge('provides', reader, 'read-contract'),
      edge('provides', 'third', 'third-contract'),
      edge('contract_writes', 'write-contract', 'snapshot'),
      edge('contract_reads', 'read-contract', readOperation),
      ...extra,
    ],
  };
}

function findings(model) {
  return runChecker(model, rules, {}, extensions).map(result => {
    assert.equal(result.severity, 'warn');
    return [result.ruleId, result.message];
  });
}

test('pairs resolved contracts on the same document, coupling and distinct services', () => {
  const clean = modelOf();
  assert.deepEqual(clean.relations.slice(0, 2), [
    edge('provides', 'provider', 'write-contract'),
    edge('provides', 'consumer', 'read-contract'),
  ]);
  assert.deepEqual(clean.relations.slice(3), [
    edge('contract_writes', 'write-contract', 'snapshot'),
    edge('contract_reads', 'read-contract', 'snapshot'),
  ]);
  assert.deepEqual(findings(clean), []);

  const broken = modelOf({ readOperation: 'daily' });
  assert.deepEqual(broken.relations.slice(0, -1), clean.relations.slice(0, -1));
  assert.deepEqual(broken.relations.at(-1), edge('contract_reads', 'read-contract', 'daily'));
  const byRule = new Map(findings(broken));
  assert.match(byRule.get(READ), /daily.*read-contract/);
  assert.match(byRule.get(WRITE), /snapshot.*write-contract/);
});

for (const [label, change] of [
  ['another coupling', { coupling: 'scheduledtransfer' }],
  ['the same service', { reader: 'provider' }],
]) {
  test(`reports both unmatched ends when the counterpart is on ${label}`, () => {
    const byRule = new Map(findings(modelOf(change)));
    assert.match(byRule.get(READ), /snapshot.*read-contract/);
    assert.match(byRule.get(WRITE), /snapshot.*write-contract/);
  });
}

test('reports an unmatched reader even when another reader of that operation matches', () => {
  const extra = [edge('contract_reads', 'third-contract', 'snapshot')];
  const result = findings(modelOf({ coupling: 'scheduledtransfer', extra }));
  assert.equal(result.length, 1);
  assert.equal(result[0][0], READ);
  assert.match(result[0][1], /read-contract/);
});

test('leaves unresolved service and operation endpoints to reference validation', () => {
  const model = modelOf({ reader: 'missing', readOperation: 'absent' });
  const result = findings(model);
  assert.equal(result.length, 1);
  assert.equal(result[0][0], WRITE);
});
