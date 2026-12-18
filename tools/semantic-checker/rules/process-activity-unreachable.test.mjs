import assert from 'node:assert/strict';
import test from 'node:test';
import { processActivityUnreachable } from './process-activity-unreachable.mjs';

const check = (data) => processActivityUnreachable({}, { data });

function aPath({ linked }) {
  return {
    _start: { to: 'PA001', origin: 'first-listed' },
    activities: [
      { id: 'PA001', name: 'Submit Order', ...(linked ? { next: [{ to: 'PA002' }] } : {}) },
      { id: 'PA002', name: 'Reserve Stock', gateway: 'and', next: [{ to: 'PA003' }, { to: 'PA004' }] },
      { id: 'PA003', name: 'Send Confirmation' },
      { id: 'PA004', name: 'Confirm Order' },
    ],
  };
}

test('Wave 3 A-PATH reports Reserve Stock and its downstream activities only after removing their entry link', () => {
  assert.deepEqual(check(aPath({ linked: true })), { ok: true });
  assert.deepEqual(check(aPath({ linked: false })), {
    ok: false,
    context: {
      count: 3,
      activities: 'activities[1] Reserve Stock (PA002), activities[2] Send Confirmation (PA003), activities[3] Confirm Order (PA004)',
    },
  });
});

test('a disconnected ring is unreachable even though every activity has a predecessor', () => {
  const activities = [
    { id: 'PA001', next: [{ to: 'PA002' }] },
    { id: 'PA002', next: [{ to: 'PA001' }] },
    { id: 'PA003', next: [{ to: 'PA004' }] },
    { id: 'PA004', next: [{ to: 'PA003' }] },
  ];
  const gold = { triggers: [{ to: 'PA001' }, { to: 'PA003' }], activities };
  assert.deepEqual(check(gold), { ok: true });
  assert.deepEqual(check({ ...gold, triggers: gold.triggers.slice(0, 1) }), {
    ok: false,
    context: { count: 2, activities: 'activities[2] PA003, activities[3] PA004' },
  });
});

test('an unresolved entry or reachable route cannot prove that a well-formed activity is unreachable', () => {
  const activities = [{ id: 'PA001', next: [{ to: 'missing' }] }, { id: 'PA002' }];
  assert.deepEqual(check({ triggers: [{ to: 'PA001' }], activities }), { ok: true });
  assert.deepEqual(check({ activities }), { ok: true });
  assert.deepEqual(check({
    triggers: [{ to: 'PA001' }, { to: 'missing' }],
    activities: [{ id: 'PA001' }, { id: 'PA002' }],
  }), { ok: true });
});

test('malformed and duplicate disconnected declarations are left to their own diagnostics', () => {
  assert.deepEqual(check({
    triggers: [{ to: 'PA001' }],
    activities: [{ id: 'PA001' }, null, { id: 'PA002' }, { id: 'PA002' }],
  }), { ok: true });
});
