import assert from 'node:assert/strict';
import { test } from 'node:test';
import { roadmapBufferBeforeEnd } from './roadmap-buffer-before-end.mjs';

function evaluate(data) {
  return roadmapBufferBeforeEnd({}, {
    type: 'WorkItem',
    data: {
      _roadmap: {
        path: '/work_items/1',
        cadence: { anchor_sprint: 10, anchor_start: '2026-03-01', sprint_length_days: 14 },
      },
      ...data,
    },
  });
}

test('equal end and buffer sprint bounds are allowed and an earlier fractional buffer warns', () => {
  const clean = { end_sprint: 10, buffer_end_sprint: 10 };
  assert.deepEqual(evaluate(clean), { ok: true });
  assert.deepEqual(evaluate({ ...clean, buffer_end_sprint: 10.5 }), {
    ok: false,
    context: { path: '/work_items/1/buffer_end_sprint', end: 'end_sprint' },
  });
});

test('buffer date overrides its sprint and compares to either form of work end', () => {
  const clean = { end_sprint: 10, buffer_end_sprint: 9, buffer_end: '2026-03-15' };
  assert.deepEqual(evaluate(clean), { ok: true });
  assert.equal(evaluate({ ...clean, buffer_end: '2026-03-14' }).ok, false);
  assert.equal(evaluate({ end_date: '2026-03-15', buffer_end: '2026-03-14' }).ok, false);
  assert.deepEqual(evaluate({ end_sprint: 10 }), { ok: true });
});
