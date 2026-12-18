import assert from 'node:assert/strict';
import test from 'node:test';
import { operationEffectConflict } from './operation-effect-conflict.mjs';

const check = (data) => operationEffectConflict({}, { data });
const telemetry = { writes: [{ target: 'query latency metrics' }] };
const changes = [{ concept: 'orders.CN001', action: 'delete' }];

test('a query can record telemetry but cannot materialize business data', () => {
  const clean = { kind: 'query', side_effects: telemetry };
  assert.deepEqual(check(clean), { ok: true });
  assert.deepEqual(check({ ...clean, materializes: changes }), {
    ok: false, context: { intent: 'a query', fields: 'materializes' },
  });
});

test('claiming purity conflicts with explicit writes or materializations', () => {
  const clean = { kind: 'command', traits: { pure: true } };
  assert.deepEqual(check(clean), { ok: true });
  assert.deepEqual(check({ ...clean, side_effects: { writes: [{ target: 'orders' }] } }), {
    ok: false, context: { intent: 'a pure operation', fields: 'side_effects.writes' },
  });
  assert.deepEqual(check({ ...clean, materializes: changes }), {
    ok: false, context: { intent: 'a pure operation', fields: 'materializes' },
  });
  assert.deepEqual(check({ kind: 'command', materializes: changes }), { ok: true });
});

test('a query write to a uniquely declared concept is a business mutation', () => {
  const concept = { id: 'order', type: 'Concept', displayId: 'orders.CN001' };
  const query = { data: { kind: 'query', side_effects: { writes: [{ target: 'orders.CN001' }] } } };
  assert.deepEqual(operationEffectConflict({ entities: [concept] }, query), {
    ok: false, context: { intent: 'a query', fields: 'side_effects.writes' },
  });
  assert.deepEqual(operationEffectConflict({ entities: [concept, { ...concept, id: 'other' }] }, query), { ok: true });
});
