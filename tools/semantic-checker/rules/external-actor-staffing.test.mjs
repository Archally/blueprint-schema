import assert from 'node:assert/strict';
import test from 'node:test';
import { externalActorStaffing } from './external-actor-staffing.mjs';

const check = (data) => externalActorStaffing({}, { data });

test('an explicit third party may have an owner but should not have a staffing team', () => {
  const clean = { type: 'external', owned_by: 'TM001' };
  assert.deepEqual(check(clean), { ok: true });
  assert.deepEqual(check({ ...clean, staffed_by: 'TM001' }), { ok: false });
});

test('names do not establish that an actor is external', () => {
  for (const type of ['human', 'role', 'system', undefined]) {
    assert.deepEqual(check({ name: 'External Customer', type, staffed_by: 'TM001' }), { ok: true });
  }
});
