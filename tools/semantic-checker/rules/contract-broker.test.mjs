import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';

const ruleId = 'broker-ref-target-not-a-broker';
const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === ruleId);
const extensions = await loadExtensions(rules);
const check = model => runChecker(model, rules, {}, extensions);

function modelOf(broker = 'IR006', contract = false) {
  const declarations = [
    ['IR001', 'InfraResource', { kind: 'cdn' }],
    ['IR006', 'InfraResource', { kind: 'broker' }],
    ['MCH001', 'MessageChannel', { kind: 'topic' }],
    ['orders-events', 'Contract', { _contractType: 'asyncapi' }],
  ];
  return {
    entities: declarations.map(([id, type, data]) => ({ id, type, data, displayId: id })),
    relations: [
      { source: 'MCH001', target: broker, type: 'channel_broker' },
      ...(contract ? [{ source: 'orders-events', target: broker, type: 'contract_broker' }] : []),
    ],
  };
}

test('warns when a channel broker edge points to a non-broker resource', () => {
  const clean = modelOf();
  const broken = modelOf('IR001');
  assert.deepEqual(clean.entities, broken.entities);
  assert.deepEqual(clean.relations, [{ source: 'MCH001', target: 'IR006', type: 'channel_broker' }]);
  assert.deepEqual(broken.relations, [{ source: 'MCH001', target: 'IR001', type: 'channel_broker' }]);
  assert.deepEqual(check(clean), []);
  const issues = check(broken);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].ruleId, ruleId);
  assert.equal(issues[0].severity, 'warn');
  assert.match(issues[0].message, /IR001.*channel "MCH001".*cdn/);
});

test('includes both referring declarations once when a contract names the same non-broker', () => {
  const issues = check(modelOf('IR001', true));
  assert.equal(issues.length, 1);
  assert.match(issues[0].message, /contract "orders-events".*channel "MCH001"|channel "MCH001".*contract "orders-events"/);
});
