import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';

const ruleId = 'received-without-publisher';
const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === ruleId);
const extensions = await loadExtensions(rules);
const edge = (type, source, target) => ({ type, source, target });

function modelOf({ sender = true, external = false, kind = 'event' } = {}) {
  const operation = { id: 'notice', displayId: 'orders.EVT001', type: 'Operation', data: { kind } };
  if (external) operation.data.task_type = 'external';
  return {
    entities: [
      operation,
      { id: 'receive', displayId: 'InventoryService.asyncapi', type: 'Contract' },
      { id: 'publish', displayId: 'OrderService.asyncapi', type: 'Contract' },
      { id: 'api', displayId: 'OrderService.openapi', type: 'Contract' },
    ],
    relations: [
      edge('contract_receives', 'receive', 'notice'),
      edge('contract_exposes', 'api', 'notice'),
      ...(sender ? [edge('contract_sends', 'publish', 'notice')] : []),
    ],
  };
}

const check = model => runChecker(model, rules, {}, extensions);

test('requires a send edge for a received operation even when another transport exposes it', () => {
  const clean = modelOf();
  const broken = modelOf({ sender: false });
  assert.deepEqual(clean.relations.slice(0, -1), broken.relations);
  assert.deepEqual(check(clean), []);
  const issues = check(broken);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].ruleId, ruleId);
  assert.equal(issues[0].severity, 'warn');
  assert.match(issues[0].message, /orders.EVT001.*InventoryService.asyncapi/);
});

test('accepts explicit third-party execution and also checks commands', () => {
  assert.deepEqual(check(modelOf({ sender: false, external: true })), []);
  assert.equal(check(modelOf({ sender: false, kind: 'command' })).length, 1);
  const model = modelOf({ sender: false });
  model.relations.shift();
  assert.deepEqual(check(model), []);
});
