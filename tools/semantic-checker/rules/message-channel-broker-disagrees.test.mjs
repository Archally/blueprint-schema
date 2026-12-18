import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';

const ruleId = 'message-channel-broker-disagrees';
const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === ruleId);
const extensions = await loadExtensions(rules);
const check = model => runChecker(model, rules, {}, extensions);
const edge = (type, source, target) => ({ type, source, target });

function modelOf({ channelBroker = 'IR006', subscription = true, explicit = true } = {}) {
  const declarations = [
    ['IR006', 'InfraResource', { kind: 'broker' }],
    ['IR999', 'InfraResource', { kind: 'broker' }],
    ['IR001', 'InfraResource', { kind: 'cdn' }],
    ['MCH005', 'MessageChannel', { kind: 'queue', name: 'orders-events' }],
    ['MCH999', 'MessageChannel', { kind: 'queue', name: 'orders-events' }],
    ['orders-events', 'Contract', { _contractType: 'asyncapi' }],
  ];
  return {
    entities: declarations.map(([id, type, data]) => ({ id, type, data, displayId: id })),
    relations: [
      ...(explicit ? [edge('contract_broker', 'orders-events', 'IR006')] : []),
      ...(subscription ? [edge('contract_subscription', 'orders-events', 'MCH005')] : []),
      edge('channel_broker', 'MCH999', 'IR999'),
      edge('channel_broker', 'MCH005', channelBroker),
    ],
  };
}

test('warns when explicit broker IDs differ on a resolved subscription', () => {
  const clean = modelOf();
  const broken = modelOf({ channelBroker: 'IR999' });
  assert.deepEqual(clean.relations.slice(0, -1), broken.relations.slice(0, -1));
  assert.deepEqual(broken.relations.at(-1), edge('channel_broker', 'MCH005', 'IR999'));
  assert.deepEqual(check(clean), []);
  const issues = check(broken);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].ruleId, ruleId);
  assert.equal(issues[0].severity, 'warn');
  assert.match(issues[0].message, /orders-events.*IR006.*MCH005.*IR999/);
});

test('accepts a legacy subscription name, an undeclared contract broker and an invalid broker kind', () => {
  assert.deepEqual(check(modelOf({ subscription: false, channelBroker: 'IR999' })), []);
  assert.deepEqual(check(modelOf({ explicit: false, channelBroker: 'IR999' })), []);
  assert.deepEqual(check(modelOf({ channelBroker: 'IR001' })), []);
});
