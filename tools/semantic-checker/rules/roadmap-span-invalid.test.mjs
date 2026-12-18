import assert from 'node:assert/strict';
import { test } from 'node:test';
import { roadmapSpanInvalid } from './roadmap-span-invalid.mjs';

const cadence = { anchor_sprint: 10, anchor_start: '2026-03-01', sprint_length_days: 14 };

function evaluate(data) {
  return roadmapSpanInvalid({}, {
    type: 'WorkItem',
    data: { _roadmap: { cadence, path: '/work_items/0/children/0' }, ...data },
  });
}

test('date interval compares the authored child without parent rollups', () => {
  const clean = { start_date: '2026-03-10', end_date: '2026-03-11' };
  assert.deepEqual(evaluate(clean), { ok: true });
  assert.deepEqual(evaluate({ ...clean, end_date: '2026-03-09' }), {
    ok: false,
    context: { path: '/work_items/0/children/0/end_date', start: 'start_date' },
  });
});

test('fractional sprint end is exact and an integer end includes its whole sprint', () => {
  const clean = { start_sprint: 10.75, end_sprint: 10 };
  assert.deepEqual(evaluate(clean), { ok: true });
  assert.equal(evaluate({ ...clean, end_sprint: 10.5 }).ok, false);
});

test('one item has known sprint order even without a calendar anchor', () => {
  const clean = { _roadmap: {}, start_sprint: 10.75, end_sprint: 10 };
  assert.deepEqual(evaluate(clean), { ok: true });
  assert.equal(evaluate({ ...clean, end_sprint: 10.5 }).ok, false);
  assert.deepEqual(evaluate({ ...clean, end_date: '2026-03-01' }), { ok: true });
});

test('mixed bounds compare on the same UTC axis and equality is valid', () => {
  const clean = { start_date: '2026-03-15', end_sprint: 10 };
  assert.deepEqual(evaluate(clean), { ok: true });
  assert.equal(evaluate({ ...clean, start_date: '2026-03-16' }).ok, false);
});

test('calendar equality survives fractional sprint arithmetic', () => {
  const data = {
    start_sprint: 10.4,
    end_date: '1970-01-05',
    _roadmap: { cadence: { anchor_sprint: 10, anchor_start: '1970-01-01', sprint_length_days: 10 } },
  };
  assert.deepEqual(evaluate(data), { ok: true });
});

test('an explicit bound overrides its sprint and partial or invalid dates stay unknown', () => {
  const clean = { start_sprint: 11, end_sprint: 9, end_date: '2026-03-16' };
  assert.deepEqual(evaluate(clean), { ok: true });
  assert.deepEqual(evaluate({ ...clean, end_date: '2026-03' }), { ok: true });
  assert.deepEqual(evaluate({ ...clean, end_date: '2026-02-30' }), { ok: true });
  assert.deepEqual(evaluate({ end_date: '2026-03-01' }), { ok: true });
});
