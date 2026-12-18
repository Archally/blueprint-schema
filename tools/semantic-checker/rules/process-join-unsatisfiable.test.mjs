import assert from 'node:assert/strict';
import test from 'node:test';
import { processJoinUnsatisfiable } from './process-join-unsatisfiable.mjs';

const check = (data) => processJoinUnsatisfiable({}, { data });

function diamond(gateway = 'and') {
  return {
    triggers: [{ to: 'PA001' }],
    activities: [
      { id: 'PA001', next: [{ to: 'PA002' }, { to: 'PA003' }], gateway },
      { id: 'PA002', next: [{ to: 'PA004' }] },
      { id: 'PA003', next: [{ to: 'PA004' }] },
      { id: 'PA004', join: { mode: 'and' } },
    ],
  };
}

test('an exclusive split cannot satisfy an AND join on a closed diamond', () => {
  assert.deepEqual(check(diamond()), { ok: true });
  assert.deepEqual(check(diamond('xor')), {
    ok: false,
    context: { count: 1, joins: 'activities[3].join (PA004) waits for PA002 and PA003 from XOR fork PA001' },
  });
});

test('accepts a join that takes one alternative and cases with independent or uncertain entry evidence', () => {
  const cases = [
    (data) => { data.activities[3].join.mode = 'xor'; },
    (data) => { data.triggers.push({ to: 'PA003' }); },
    (data) => { data.activities.push({ id: 'PA005', next: [{ to: 'PA004' }] }); },
    (data) => { data.activities[2].next.push({ to: 'missing' }); },
    (data) => { data.activities[3].next = [{ to: 'PA001' }]; },
    (data) => { data.end_states = [{ name: 'Exit', from: ['PA003'] }]; },
  ];
  for (const change of cases) {
    const data = diamond('xor');
    change(data);
    assert.deepEqual(check(data), { ok: true });
  }
});

test('recognizes the same closed diamond after a single entry activity', () => {
  const data = diamond('xor');
  data.triggers[0].to = 'PA005';
  data.activities.push({ id: 'PA005', next: [{ to: 'PA001' }] });
  assert.equal(check(data).ok, false);
});

test('exact copies on the split or either leg leave the same impossible join', () => {
  const expected = check(diamond('xor'));
  assert.equal(expected.ok, false);
  for (const index of [0, 1, 2]) {
    const data = diamond('xor');
    const { next } = data.activities[index];
    next.push({ ...next[0] });
    assert.deepEqual(check(data), expected, `copied route on activity ${index}`);
  }
});

test('different conditions on the same destination remain distinct routes in the proof', () => {
  for (const index of [0, 1, 2]) {
    const data = diamond('xor');
    const { next } = data.activities[index];
    next.push({ ...next[0], condition: 'only with approval' });
    assert.deepEqual(check(data), { ok: true }, `separate route on activity ${index}`);
  }
});
