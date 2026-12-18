import assert from 'node:assert/strict';
import test from 'node:test';
import { processOperationLaneConflict } from './process-operation-lane-conflict.mjs';

const model = {
  entities: [{ id: 'command', displayId: 'orders.CMD001', type: 'Operation' }],
};
const check = (data) => processOperationLaneConflict(model, { data: { scope: 'orders', ...data } });

test('two lanes claiming the same resolved operation conflict even when references use different spellings', () => {
  const activities = [{ id: 'PA001', entry_operation: 'orders.CMD001' }];
  const first = { actor: 'ACT001', operations: ['orders.CMD001', 'CMD001'] };
  assert.deepEqual(check({ activities, lanes: [first] }), { ok: true });
  assert.deepEqual(check({ activities, lanes: [first, { actor: 'ACT002', operations: ['CMD001'] }] }), {
    ok: false,
    context: { conflicts: 'orders.CMD001 is assigned by lanes[0].operations[0] and lanes[1].operations[0]' },
  });
});

test('explicit activity placement must agree with the lane assigning an operation occurrence', () => {
  const activities = [{ id: 'PA001', steps: [{ operation_ref: 'orders.CMD001' }] }];
  const first = { actor: 'ACT001', operations: ['CMD001'], activities: ['PA001'] };
  assert.deepEqual(check({ activities, lanes: [first] }), { ok: true });
  assert.deepEqual(check({
    activities, lanes: [{ ...first, activities: [] }, { actor: 'ACT002', activities: ['PA001'] }],
  }), {
    ok: false,
    context: { conflicts: 'activities[0].steps[0].operation_ref (PA001) runs orders.CMD001 in lanes[1], assigned by lanes[0].operations[0]' },
  });
});

test('reusing an operation across separately assigned activities establishes no operation-level conflict', () => {
  const activities = [
    { id: 'PA001', entry_operation: 'CMD001' }, { id: 'PA002', entry_operation: 'CMD001' },
  ];
  assert.deepEqual(check({
    activities,
    lanes: [{ actor: 'ACT001', activities: ['PA001'] }, { actor: 'ACT002', activities: ['PA002'], operations: ['missing'] }],
  }), { ok: true });
});
