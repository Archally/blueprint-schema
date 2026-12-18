import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';
import { lifecycleFacts } from './concept-lifecycle.mjs';

const order = (fields = {}) => ({
  id: 'order', type: 'Concept', displayId: 'orders.CN001',
  data: {
    id: 'orders.CN001', states: ['pending', { name: 'confirmed' }, { name: 'shipped' }],
    initial_state: 'pending', terminal_states: ['shipped'], transition_rules: ['orders.TR001', 'orders.TR002'],
    ...fields,
  },
});
const returns = {
  id: 'return', type: 'Concept', displayId: 'returns.CN001',
  data: { id: 'returns.CN001', states: ['pending', 'refunded'], initial_state: 'pending' },
};
const transition = (id, from, to, fields = {}) => ({
  id: `transition-${id}`, type: 'TransitionRule', displayId: id,
  data: { id, concept: 'orders.CN001', from, to, ...fields },
});
const confirm = (fields) => transition('orders.TR001', 'pending', 'confirmed', fields);
const ship = (fields) => transition('orders.TR002', 'confirmed', 'shipped', fields);
const refund = transition('returns.TR001', 'pending', 'refunded', { concept: 'returns.CN001' });
const enumeration = {
  id: 'order-status', type: 'Enumeration', displayId: 'orders.EN001',
  data: { id: 'orders.EN001', values: ['pending', { name: 'confirmed', code: 'PAID' }, 'shipped'] },
};
const model = (concept = order(), first = confirm(), second = ship(), ...extra) => ({
  entities: [concept, returns, first, second, refund, enumeration, ...extra], relations: [],
});
const rules = await loadRules(fileURLToPath(new URL('./concept-lifecycle.yaml', import.meta.url)));
const extensions = await loadExtensions(rules);
const issues = (fixture, ruleId, config = {}) =>
  runChecker(fixture, rules, config, extensions).filter((issue) => issue.ruleId === ruleId);

function pair(ruleId, fault, entityId, message) {
  assert.deepEqual(issues(model(), ruleId), []);
  const found = issues(fault, ruleId);
  assert.equal(found.length, 1);
  assert.equal(found[0].entityId, entityId);
  assert.equal(found[0].severity, 'warn');
  assert.match(found[0].message, message);
}

test('normalizes mixed state forms and separates same-named states by the exact typed owner', () => {
  const clean = model();
  const facts = lifecycleFacts(clean);
  assert.deepEqual([...facts.lifecycles.get('order').states.keys()], ['pending', 'confirmed', 'shipped']);
  assert.deepEqual([...facts.lifecycles.get('return').states.keys()], ['pending', 'refunded']);
  assert.deepEqual(facts.lifecycles.get('order').edges.map((edge) => edge.id), [confirm().id, ship().id]);
  assert.equal(facts.owners.get(refund.id).id, 'return');
  assert.equal(facts.lifecycles.has(enumeration.id), false);
  assert.deepEqual(runChecker(clean, rules, {}, extensions), []);
  const foreign = transition('returns.TR002', 'pending', 'confirmed', { concept: 'returns.CN001' });
  const isolated = model(order(), confirm({ to: 'refunded' }), ship(), foreign);
  isolated.entities[1] = { ...returns, data: { ...returns.data, states: ['pending', 'refunded', 'confirmed'] } };
  assert.match(issues(isolated, 'lifecycle-unknown-transition-to')[0].message, /refunded/);
  assert.match(issues(isolated, 'lifecycle-unreachable-state')[0].message, /confirmed/);
});

test('uses value names from an explicitly bound enumeration and leaves enum-only records outside the index', () => {
  const bound = model(order({ states: undefined, lifecycle_enumeration_ref: 'orders.EN001' }));
  assert.deepEqual([...lifecycleFacts(bound).lifecycles.get('order').states.keys()], ['pending', 'confirmed', 'shipped']);
  assert.deepEqual(runChecker(bound, rules, {}, extensions), []);
  assert.match(issues(model(bound.entities[0], confirm({ to: 'PAID' })), 'lifecycle-unknown-transition-to')[0].message, /PAID/);
  const boundWithInline = order({ states: ['legacy'], lifecycle_enumeration_ref: 'orders.EN001' });
  assert.deepEqual(runChecker(model(boundWithInline), rules, {}, extensions), []);
});

test('withholds state verdicts when vocabulary evidence is missing or ambiguous', () => {
  const broken = confirm({ to: 'lost' });
  for (const fixture of [
    model(order({ states: undefined }), broken),
    model(order({ states: ['pending', { name: 'pending' }] }), broken),
    model(order({ lifecycle_enumeration_ref: 'EN001' }), broken),
    model(order({ lifecycle_enumeration_ref: 'orders.CN001' }), broken),
    model(order({ lifecycle_enumeration_ref: 'orders.EN001' }), broken, ship(), { ...enumeration, id: 'duplicate' }),
  ]) {
    assert.deepEqual(runChecker(fixture, rules, {}, extensions), []);
  }
});

test('withholds endpoint and inverse verdicts for missing, wrong-kind and ambiguous owners', () => {
  const ruleIds = ['lifecycle-unknown-transition-from', 'lifecycle-unknown-transition-to', 'lifecycle-transition-wrong-owner'];
  for (const fixture of [
    model(order(), confirm({ concept: 'CN001', from: 'lost', to: 'lost' })),
    model(order(), confirm({ concept: 'order', from: 'lost', to: 'lost' })),
    model(order(), confirm({ concept: 'orders.EN001', from: 'lost', to: 'lost' })),
    model(order(), confirm({ from: 'lost', to: 'lost' }), ship(), { ...order(), id: 'duplicate' }),
  ]) {
    for (const id of ruleIds) assert.deepEqual(issues(fixture, id), []);
  }
});

test('SMR-Q1 reports an unknown initial_state and withholds reachability', () => {
  const fault = model(order({ initial_state: 'lost' }));
  pair('lifecycle-unknown-initial-state', fault, 'orders.CN001', /initial_state.*lost/);
  assert.deepEqual(issues(fault, 'lifecycle-unreachable-state'), []);
});

test('SMR-Q1 checks each terminal_states item and retains its exact position', () => {
  const fault = model(order({ terminal_states: ['shipped', 'lost', 'unknown'] }));
  pair('lifecycle-unknown-terminal-state', fault, 'orders.CN001', /terminal_states\[1\].*lost.*terminal_states\[2\].*unknown/);
});

test('SMR-Q1 reports an unknown from even when to is also unknown', () => {
  pair('lifecycle-unknown-transition-from', model(order(), confirm({ from: 'lost' })),
    'orders.TR001', /from.*lost/);
  assert.equal(issues(model(order(), confirm({ from: 'lost', to: 'also-lost' })), 'lifecycle-unknown-transition-from').length, 1);
});

test('SMR-Q1 reports an unknown to even when from is also unknown', () => {
  const fault = model(order(), confirm({ to: 'missingState' }));
  pair('lifecycle-unknown-transition-to', fault, 'orders.TR001', /to.*missingState/);
  assert.equal(issues(model(order(), confirm({ from: 'lost', to: 'missingState' })), 'lifecycle-unknown-transition-to').length, 1);
  const promoted = issues(fault, 'lifecycle-unknown-transition-to', {
    rules: { 'lifecycle-unknown-transition-to': 'error' },
  });
  assert.equal(promoted[0].severity, 'error');
});

test('SMR-Q1 finds a disconnected cycle and accepts cycles reached from the initial state', () => {
  const concept = order({ states: [...order().data.states, 'held', 'released'] });
  const held = transition('orders.TR003', 'held', 'released');
  const released = transition('orders.TR004', 'released', 'held');
  const fault = model(concept, confirm(), ship(), held, released);
  pair('lifecycle-unreachable-state', fault, 'orders.CN001', /states\[3\].*held.*states\[4\].*released/);
  assert.deepEqual(issues(fault, 'lifecycle-isolated-state'), []);
  const connected = model(concept, confirm(), ship(), held, released, transition('orders.TR005', 'confirmed', 'held'));
  assert.deepEqual(issues(connected, 'lifecycle-unreachable-state'), []);
});

test('SMR-Q1 ignores invalid incident edges and reports an unreachable state as isolated too', () => {
  const concept = order({ states: [...order().data.states, 'held'] });
  const invalid = transition('orders.TR003', 'held', 'missing');
  const fault = model(concept, confirm(), ship(), invalid);
  pair('lifecycle-isolated-state', fault, 'orders.CN001', /states\[3\].*held/);
  assert.equal(issues(fault, 'lifecycle-unreachable-state').length, 1);
  assert.equal(issues(model(order({ initial_state: undefined }), confirm({ to: 'missing' })), 'lifecycle-unreachable-state').length, 0);
});

test('SMR-Q1 advises on a valid outgoing transition from a terminal state', () => {
  const fault = model(order(), confirm(), ship(), transition('orders.TR003', 'shipped', 'pending'));
  pair('lifecycle-outgoing-terminal', fault, 'orders.TR003', /from.*shipped/);
});

test('CORE-F8 reports a resolved inverse entry listing another concept’s transition', () => {
  const faultyOrder = order({ transition_rules: [...order().data.transition_rules, 'returns.TR001'] });
  pair('lifecycle-transition-wrong-owner', model(faultyOrder), 'orders.CN001',
    /transition_rules\[2\].*returns\.TR001.*returns\.CN001/);
  assert.deepEqual(issues(model(faultyOrder, confirm(), ship(), { ...refund, id: 'duplicate' }), 'lifecycle-transition-wrong-owner'), []);
  assert.deepEqual(issues(model(order({ transition_rules: ['TR001', 'orders.EN001'] })), 'lifecycle-transition-wrong-owner'), []);
});

test('SMR-Q1 reports a single substituted terminal independently', () => {
  const fault = model(order({ terminal_states: ['lost'] }));
  pair('lifecycle-unknown-terminal-state', fault, 'orders.CN001', /terminal_states\[0\].*lost/);
});

test('SMR-Q1 reports one added isolated state without changing the transitions', () => {
  const fault = model(order({ states: [...order().data.states, 'held'] }));
  pair('lifecycle-isolated-state', fault, 'orders.CN001', /states\[3\].*held/);
});
