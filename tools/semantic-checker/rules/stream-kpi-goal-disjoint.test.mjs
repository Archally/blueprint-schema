import assert from 'node:assert/strict';
import { test } from 'node:test';
import { streamKpiGoalDisjoint } from './goal-kpi-links.mjs';

const stream = { id: 's', displayId: 'VS001', type: 'ValueStream' };
const goal = { id: 'g', displayId: 'GL001', type: 'Goal' };
const other = { id: 'o', displayId: 'GL002', type: 'Goal' };
const kpi = { id: 'k', displayId: 'KPI001', type: 'KPI' };
const direct = { id: 'd', displayId: 'KPI002', type: 'KPI' };
const streamGoal = { type: 'value_stream_goal', source: stream.id, target: goal.id };
const streamKpi = { type: 'value_stream_kpi', source: stream.id, target: kpi.id };
const kpiGoal = target => ({ type: 'kpi_goal', source: kpi.id, target });
const evaluate = (...relations) =>
  streamKpiGoalDisjoint({ entities: [stream, goal, other, kpi, direct], relations }, stream);

test('a stream goal measured by its KPI is direct coverage', () => {
  assert.deepEqual(evaluate(streamGoal, streamKpi, kpiGoal(goal.id)), { ok: true });
});

test('a KPI outside the whole goal set is advisory even alongside a direct KPI', () => {
  const directLinks = [
    { type: 'value_stream_kpi', source: stream.id, target: direct.id },
    { type: 'kpi_goal', source: direct.id, target: goal.id },
  ];
  assert.deepEqual(evaluate(streamGoal, streamKpi, ...directLinks, kpiGoal(other.id)), {
    ok: false,
    context: { path: '/metrics', stream: stream.displayId, metrics: 'KPI001 → GL002', goals: 'GL001' },
  });
});

test('no goal claim or incomplete goal evidence cannot establish disjointness', () => {
  assert.deepEqual(evaluate(streamGoal, streamKpi), { ok: true });
  assert.deepEqual(evaluate(streamKpi, kpiGoal(other.id)), { ok: true });
  assert.deepEqual(evaluate(streamGoal, streamKpi, kpiGoal('missing')), { ok: true });
  assert.deepEqual(evaluate(streamGoal, streamKpi, kpiGoal(other.id), {
    ...streamGoal, target: 'missing',
  }), { ok: true });
});
