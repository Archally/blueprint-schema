import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';

const ruleId = 'binding-ambiguous-winner';
const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === ruleId);
const extensions = await loadExtensions(rules);
const service = (data) => ({
  id: 'service',
  type: 'Service',
  displayId: 'SVC001',
  name: 'ProductQueryService',
  data,
});

test('reports the service need, environment, winning IDs and differing fields', () => {
  const fact = {
    need: 'ProductQueryService-runtime',
    environment: 'ENV001',
    bindings: ['BND001', 'BND999'],
    differences: ['resource_ref', 'params'],
  };
  const clean = { entities: [service({})], relations: [] };
  const broken = { entities: [service({ _bindingAmbiguities: [fact] })], relations: [] };
  assert.deepEqual(runChecker(clean, rules, {}, extensions), []);
  const issues = runChecker(broken, rules, {}, extensions);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].ruleId, ruleId);
  assert.equal(issues[0].severity, 'warn');
  assert.match(issues[0].message, /SVC001.*ProductQueryService-runtime.*ENV001.*BND001, BND999.*resource_ref, params/);
});
