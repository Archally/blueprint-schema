import assert from 'node:assert/strict';
import test from 'node:test';
import { activityForkWithoutGateway } from './activity-fork-without-gateway.mjs';

const check = (data) => activityForkWithoutGateway({}, { data });

test('an explicit end and a successor are distinct branches', () => {
  const activities = [{ id: 'PA001', next: [{ to: 'PA002' }] }, { id: 'PA002' }];
  const gold = { activities, end_states: [{ name: 'Cancelled', type: 'cancel', from: ['PA002'] }] };
  assert.deepEqual(check(gold), { ok: true });
  assert.deepEqual(check({ ...gold, end_states: [{ ...gold.end_states[0], from: ['PA001'] }] }), {
    ok: false, context: { count: 1, forks: 'PA001 -> PA002, end Cancelled (end_states[0])' },
  });
});

test('two explicitly attached ends count, while repeating one attachment does not', () => {
  const activities = [{ id: 'PA001' }];
  const end = { name: 'Cancelled', from: ['PA001', 'PA001'] };
  assert.deepEqual(check({ activities, end_states: [end] }), { ok: true });
  assert.deepEqual(check({ activities, end_states: [end, { name: 'Done', from: ['PA001'] }] }), {
    ok: false, context: { count: 1, forks: 'PA001 -> end Cancelled (end_states[0]), end Done (end_states[1])' },
  });
});

test('distinct conditions to one destination are distinct routes, while exact copies collapse', () => {
  const to = { to: 'PA002', condition: 'accepted online' };
  const activities = [{ id: 'PA001', next: [to, { ...to }] }, { id: 'PA002' }];
  assert.deepEqual(check({ activities }), { ok: true });
  assert.deepEqual(check({
    activities: [{ ...activities[0], next: [to, { ...to, condition: 'accepted by phone' }] }, activities[1]],
  }), {
    ok: false, context: { count: 1, forks: 'PA001 -> PA002 (accepted online), PA002 (accepted by phone)' },
  });
});

test('an inferred continuation, conventional end and unresolved route add no stated branch', () => {
  const activities = [
    { id: 'PA001', next: [{ to: 'PA003' }, { to: 'missing' }], _next: [{ to: 'PA002', origin: 'declared-order' }] },
    { id: 'PA002' }, { id: 'PA003', path_type: 'error' },
  ];
  assert.deepEqual(check({
    activities, _ends: [{ name: 'Done', origin: 'convention', from: ['PA001'] }],
  }), { ok: true });
});
