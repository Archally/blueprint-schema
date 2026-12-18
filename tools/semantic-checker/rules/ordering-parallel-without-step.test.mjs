import assert from 'node:assert/strict';
import test from 'node:test';
import { orderingParallelWithoutStep } from './ordering-parallel-without-step.mjs';

const check = (data) => orderingParallelWithoutStep({}, { data: { _dynamics_family: 'ordering', ...data } });

test('an explicit parallel flag needs the step it qualifies', () => {
  assert.deepEqual(check({ parallel: true, step: 0 }), { ok: true });
  assert.deepEqual(check({ parallel: true }), { ok: false });
  assert.deepEqual(check({ parallel: false }), { ok: false });
  assert.deepEqual(check({ _dynamics_family: 'parallelism', parallel: true }), { ok: true });
});

test('explicit operation peers can state concurrency by themselves', () => {
  const peers = { operations: ['orders.CMD001'], can_parallel_with: ['orders.QRY001'] };
  assert.deepEqual(check(peers), { ok: true });
  assert.deepEqual(check({ ...peers, parallel: true }), { ok: false });
});
