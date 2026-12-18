import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';

const ruleId = 'contract-counterpart-transport-mismatch';
const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === ruleId);
const extensions = await loadExtensions(rules);
const edge = (type, source, transport, target = 'query') => ({
  type, source, target, data: { transport },
});

function modelOf({ call = 'http', providers = ['http'], external = false } = {}) {
  const operation = { id: 'query', displayId: 'customers.QRY002', type: 'Operation', data: {} };
  if (external) operation.data.task_type = 'external';
  return {
    entities: [
      operation,
      { id: 'client', displayId: 'OrderService.httpClient', type: 'Contract' },
      { id: 'server', displayId: 'CustomerService.openapi', type: 'Contract' },
    ],
    relations: [
      edge('contract_calls', 'client', call),
      ...providers.map(channel => edge('contract_exposes', 'server', channel)),
    ],
  };
}

const check = model => runChecker(model, rules, {}, extensions);

test('reports the called operation and the different modeled transport', () => {
  const clean = modelOf();
  const broken = modelOf({ call: 'openrpc' });
  assert.deepEqual(clean.relations[1], broken.relations[1]);
  assert.deepEqual(broken.relations[0], edge('contract_calls', 'client', 'openrpc'));
  assert.deepEqual(check(clean), []);
  const issues = check(broken);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].ruleId, ruleId);
  assert.equal(issues[0].severity, 'warn');
  assert.match(issues[0].message, /customers.QRY002.*openrpc.*CustomerService.openapi.*http/);
});

test('accepts a matching provider among alternatives and keeps external endpoints usable', () => {
  assert.deepEqual(check(modelOf({ providers: ['protobuf', 'http'] })), []);
  assert.deepEqual(check(modelOf({ providers: [] })), []);
  assert.deepEqual(check(modelOf({ providers: ['protobuf'], external: true })), []);
  assert.equal(check(modelOf({ call: 'openrpc', providers: ['protobuf'] })).length, 1);
});

for (const provider of ['contract_exposes', 'contract_sends', 'contract_provides']) {
  test(`${provider} is a provider while a document write is not`, () => {
    const fixture = modelOf({ providers: [] });
    assert.deepEqual(check({ ...fixture, relations: [...fixture.relations, edge(provider, 'server', 'http')] }), []);
    assert.equal(check({ ...fixture, relations: [...fixture.relations, edge(provider, 'server', 'openrpc')] }).length, 1);
    assert.deepEqual(check({ ...fixture, relations: [...fixture.relations, edge('contract_writes', 'server', 'openrpc')] }), []);
  });
}

test('both provider rules import the shared relation predicate', () => {
  for (const file of ['contract-counterpart-transport-mismatch', 'operation-exposed-by-many']) {
    const source = readFileSync(new URL(`${file}.mjs`, import.meta.url), 'utf8');
    assert.match(source, /import\s*\{[^}]*\bisProviderRelation\b[^}]*\}\s*from\s*['"]\.\/provider-relations\.mjs['"]/, file);
  }
});
