import assert from 'node:assert/strict';
import test from 'node:test';
import { activityCauseWithoutRoute } from './activity-cause-without-route.mjs';

const model = {
  entities: ['orders.EVT001', 'inventory.CMD001', 'inventory.EVT002'].map((id) =>
    ({ id, displayId: id, type: 'Operation' })),
  relations: [{ type: 'reacts_to', source: 'inventory.CMD001', target: 'orders.EVT001' }],
};
function check({ first, last, activities = [] }) {
  return activityCauseWithoutRoute(model, { data: {
    triggers: [{ to: 'PA001' }],
    activities: [
      { id: 'PA001', steps: [{ operation_ref: 'orders.EVT001' }], next: first },
      { id: 'PA002', next: last },
      { id: 'PA003', entry_operation: 'inventory.CMD001' },
      ...activities,
    ],
  } });
}

test('an indirect route carries cross-activity causality, while a broken route does not', () => {
  const first = [{ to: 'PA002' }];
  assert.deepEqual(check({ first, last: [{ to: 'PA003' }] }), { ok: true });
  assert.deepEqual(check({ first, last: [] }), {
    ok: false,
    context: { routes: 'orders.EVT001 (PA001) → inventory.CMD001 (PA003)' },
  });
});

test('a malformed link leaves route absence uncertain and a resolved repeated placement can carry the cause', () => {
  assert.deepEqual(check({ first: [{ to: 'missing' }] }), { ok: true });
  assert.deepEqual(check({
    first: [{ to: 'PA004' }],
    activities: [{ id: 'PA004', entry_operation: 'inventory.CMD001' }],
  }), { ok: true });
});

test('ignores a domain cause that has no authored occurrence in the process', () => {
  assert.deepEqual(activityCauseWithoutRoute(model, { data: {
    triggers: [{ to: 'PA001' }], activities: [{ id: 'PA001', entry_operation: 'inventory.CMD001' }],
  } }), { ok: true });
});
