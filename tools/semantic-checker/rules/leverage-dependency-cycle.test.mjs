import assert from 'node:assert/strict';
import { test } from 'node:test';
import { leverageDependencyCycle } from './leverage-dependency-cycle.mjs';

const a = { id: 'a', displayId: 'orders.LP001', type: 'LeveragePoint' };
const b = { id: 'b', displayId: 'returns.LP001', type: 'LeveragePoint' };
const c = { id: 'c', displayId: 'catalog.LP001', type: 'LeveragePoint' };
const link = (source, target, type = 'leverage_depends_on') => ({ type, source, target });
const model = (...relations) => ({ entities: [c, a, b], relations });

test('adding a prerequisite closes a directed cross-scope cycle with a stable witness', () => {
  const clean = [link(a.id, c.id), link(c.id, b.id)];
  assert.deepEqual(leverageDependencyCycle(model(...clean), a), { ok: true });

  const broken = model(link(b.id, a.id), ...clean);
  assert.deepEqual(leverageDependencyCycle(broken, a), {
    ok: false,
    context: {
      path: '/depends_on',
      members: 'orders.LP001, returns.LP001, catalog.LP001',
      witness: 'orders.LP001 → catalog.LP001 → returns.LP001 → orders.LP001',
    },
  });
  assert.deepEqual(leverageDependencyCycle(broken, b), { ok: true });
});

test('self dependencies produce a one-edge witness', () => {
  const result = leverageDependencyCycle(model(link(a.id, a.id)), a);
  assert.equal(result.context.witness, 'orders.LP001 → orders.LP001');
});

test('other relation kinds and missing targets do not close a cycle', () => {
  const control = model(link(a.id, b.id), link(b.id, a.id, 'leverage_interacts_with'), link(b.id, 'missing'));
  assert.deepEqual(leverageDependencyCycle(control, a), { ok: true });
  assert.deepEqual(leverageDependencyCycle(control, b), { ok: true });
});
