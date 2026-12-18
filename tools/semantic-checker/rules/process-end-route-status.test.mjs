import assert from 'node:assert/strict';
import test from 'node:test';
import { processEndStateUnattached } from './process-end-state-unattached.mjs';
import { processEndSourceUnresolved } from './process-end-source-unresolved.mjs';

const check = (end_states) => {
  const subject = { data: { activities: [{ id: 'PA001' }], end_states, _ends: end_states } };
  return [processEndStateUnattached({}, subject), processEndSourceUnresolved({}, subject)];
};

test('distinguishes an unplaced end from one whose authored attachment is unresolved', () => {
  const [unattached, clean] = check([{ name: 'Placed', from: ['PA001'] }, { name: 'Stopped', type: 'error' }]);
  assert.deepEqual(unattached, { ok: false, context: { count: 1, end_states: 'Stopped (error)' } });
  assert.deepEqual(clean, { ok: true });

  const [attached, unresolved] = check([{ name: 'Placed', from: ['PA001'] }, { name: 'Stopped', type: 'error', from: ['PA002'] }]);
  assert.deepEqual(attached, {
    ok: false, context: { count: 1, end_states: 'Stopped (error; its from names no activity of this process: PA002)' },
  });
  assert.deepEqual(unresolved, {
    ok: false, context: { sources: 'end_states[1].from[0] Stopped: PA002 (unresolved)' },
  });
});

test('one valid source does not conceal another unresolved source', () => {
  const [unattached, unresolved] = check([{ name: 'Stopped', from: ['PA001', 'PA002'] }]);
  assert.deepEqual(unattached, { ok: true });
  assert.deepEqual(unresolved, {
    ok: false, context: { sources: 'end_states[0].from[1] Stopped: PA002 (unresolved)' },
  });
});
