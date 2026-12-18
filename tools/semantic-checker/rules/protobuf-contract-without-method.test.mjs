import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';

const ruleId = 'protobuf-contract-without-method';
const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === ruleId);
const extensions = await loadExtensions(rules);
const check = declarations => runChecker({
  entities: [{
    id: 'products-proto',
    type: 'Contract',
    displayId: 'ProductQueryService.protobuf',
    data: { _contractType: 'protobuf', file: 'products.proto', ...declarations },
  }],
  relations: [],
}, rules, {}, extensions);

test('advises on a protobuf contract with no listed RPCs', () => {
  assert.deepEqual(check({ expose: ['catalog.QRY901'] }), []);
  assert.deepEqual(check({ call: ['catalog.QRY901'] }), []);
  const issues = check({ expose: [] });
  assert.equal(issues.length, 1);
  assert.equal(issues[0].ruleId, ruleId);
  assert.equal(issues[0].severity, 'warn');
  assert.match(issues[0].message, /ProductQueryService.protobuf.*lists no RPC methods/);
});

test('scopes the advice to protobuf contracts with no dependence on file access', () => {
  assert.deepEqual(check({ _contractType: 'openrpc' }), []);
  assert.equal(check({ file: '../../missing.proto' }).length, 1);
});
