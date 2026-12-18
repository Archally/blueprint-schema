import assert from 'node:assert/strict';
import test from 'node:test';
import { productionModeTargets } from './production-mode-targets.mjs';

const event = { type: 'Operation', id: 'accepted', data: { kind: 'event' } };
const document = { type: 'Operation', id: 'receipt', data: { kind: 'document' } };
const missing = { type: 'Missing', id: 'missing' };
const check = (targets, mode = 'one_of') => {
  const subject = { id: 'submit', data: { produces: { mode }, materializes: [{ concept: 'orders.CN001', action: 'create' }] } };
  const entities = [event, document, missing];
  const relations = targets.map((target) => ({ type: 'produces', source: subject.id, target }));
  return productionModeTargets({ entities, relations }, subject);
};

test('XOR needs two distinct resolved candidates after aliases collapse', () => {
  assert.deepEqual(check([event.id, document.id]), { ok: true });
  assert.deepEqual(check([event.id, event.id]), { ok: false, context: { count: '1' } });
  assert.deepEqual(check([event.id, missing.id]), { ok: false, context: { count: '1' } });
});

test('an empty XOR has no candidates, even when a write gives the operation another outcome', () => {
  assert.deepEqual(check([]), { ok: false, context: { count: '0' } });
  assert.deepEqual(check([], 'all'), { ok: true });
  assert.deepEqual(productionModeTargets({}, { data: {} }), { ok: true });
});
