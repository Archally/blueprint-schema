import assert from 'node:assert/strict';
import { test } from 'node:test';
import { roadmapSprintWithoutCadence } from './roadmap-sprint-without-cadence.mjs';

const path = '/work_items/1/children/0';
const sprintBounds = { start_sprint: 10, end_sprint: 10.5, buffer_end_sprint: 11 };
const dates = { start_date: '2026-03-01', end_date: '2026-03-08', buffer_end: '2026-03-15' };

function evaluate(data) {
  return roadmapSprintWithoutCadence({}, { type: 'WorkItem', data });
}

test('reports every effective sprint bound at the authored child location', () => {
  const data = { _roadmap: { path }, ...sprintBounds };
  assert.deepEqual(evaluate({ ...data, ...dates }), { ok: true });
  assert.deepEqual(evaluate({ ...data, end_date: dates.end_date }), {
    ok: false,
    context: { paths: `${path}/start_sprint, ${path}/buffer_end_sprint` },
  });
  assert.deepEqual(evaluate(data), {
    ok: false,
    context: { paths: `${path}/start_sprint, ${path}/end_sprint, ${path}/buffer_end_sprint` },
  });
});

test('accepts a declared cadence and leaves cadence unknown in an older snapshot', () => {
  const cadence = { anchor_sprint: 10, anchor_start: '2026-03-01', sprint_length_days: 14 };
  assert.deepEqual(evaluate({ ...sprintBounds, _roadmap: { path, cadence } }), { ok: true });
  assert.deepEqual(evaluate(sprintBounds), { ok: true });
});
