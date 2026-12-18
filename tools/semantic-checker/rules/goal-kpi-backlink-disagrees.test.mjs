import assert from 'node:assert/strict';
import { test } from 'node:test';
import { goalKpiBacklinkDisagrees } from './goal-kpi-links.mjs';

const goal = { id: 'target', displayId: 'customers.GL002', type: 'Goal' };
const other = { id: 'other', displayId: 'customers.GL001', type: 'Goal' };
const kpi = { id: 'indicator', displayId: 'customers.KPI001', type: 'KPI' };
const goalToKpi = { type: 'goal.kpi', source: goal.id, target: kpi.id };
const kpiToGoal = target => ({ type: 'kpi_goal', source: kpi.id, target });
const evaluate = (...relations) => goalKpiBacklinkDisagrees({ entities: [goal, other, kpi], relations }, goal);

test('a matching counterpart and either direction alone are valid', () => {
  assert.deepEqual(evaluate(goalToKpi, kpiToGoal(goal.id)), { ok: true });
  assert.deepEqual(evaluate(goalToKpi), { ok: true });
  assert.deepEqual(evaluate(kpiToGoal(other.id)), { ok: true });
});

test('one added KPI-to-goal edge disagrees with the resolved goal-to-KPI edge', () => {
  assert.deepEqual(evaluate(goalToKpi, kpiToGoal(other.id)), {
    ok: false,
    context: { path: '/kpi', goal: goal.displayId, kpi: kpi.displayId, measured: other.displayId },
  });
});

test('unresolved, wrong-kind, and reverse-direction links do not establish disagreement', () => {
  assert.deepEqual(evaluate(goalToKpi, kpiToGoal('missing')), { ok: true });
  assert.deepEqual(evaluate(goalToKpi, kpiToGoal(kpi.id)), { ok: true });
  assert.deepEqual(evaluate(goalToKpi, { type: 'kpi_goal', source: other.id, target: kpi.id }), { ok: true });
});
