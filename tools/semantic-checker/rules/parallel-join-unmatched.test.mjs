import assert from 'node:assert/strict';
import test from 'node:test';
import { parallelJoinUnmatched } from './parallel-join-unmatched.mjs';

function diamond() {
  return {
    triggers: [{ to: 'PA001' }],
    activities: [
      { id: 'PA001', gateway: 'and', next: [{ to: 'PA002' }, { to: 'PA003' }] },
      { id: 'PA002', next: [{ to: 'PA004' }] },
      { id: 'PA003', next: [{ to: 'PA004' }] },
      { id: 'PA004', join: { mode: 'and' } },
    ],
  };
}
const check = (data) => parallelJoinUnmatched({}, { data });

test('an AND split needs a common AND join across its resolved activity branches', () => {
  const data = diamond();
  assert.deepEqual(check(data), { ok: true });
  data.activities[3].join.mode = 'xor';
  assert.deepEqual(check(data), {
    ok: false, context: { forks: 'activities[0].gateway (PA001): PA002 and PA003' },
  });
});

test('returning to the split does not prove that the branch shares the other branch’s join', () => {
  const data = diamond();
  data.activities[1].next = [{ to: 'PA001' }];
  assert.equal(check(data).ok, false);
});

test('a process-wide termination or an incomplete branch leaves synchronization uncertain', () => {
  const data = diamond();
  data.activities[2].next = [{ to: 'missing' }];
  assert.deepEqual(check(data), { ok: true });
  data.activities[2].next = [];
  data.end_states = [{ name: 'Stop the process', type: 'terminate', from: ['PA003'] }];
  assert.deepEqual(check(data), { ok: true });
});
