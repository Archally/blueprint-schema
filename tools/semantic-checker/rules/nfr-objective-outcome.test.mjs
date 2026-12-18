import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as nfr from './nfr-fields.mjs';
import { requirementWithoutObjective } from './requirement-without-objective.mjs';

test('distinguishes a declared comparable objective from absent and invalid evidence', () => {
  const clean = { id: 'slo', type: 'SLO', data: { objective: { comparator: 'lt', value: 1000 } } };
  const broken = { ...clean, data: {} };
  const invalid = { ...clean, data: { objective: { comparator: 'lt', value: '1000' } } };
  const metric = { id: 'metric', displayId: 'MT001', type: 'Metric' };
  const link = { type: 'slo_metric', source: clean.id, target: metric.id };
  const model = { entities: [clean, metric], relations: [link] };

  assert.deepEqual(nfr.objectiveEvidence(clean), { status: 'declared', objective: { comparator: 'lt', value: 1000, statistic: null } });
  assert.deepEqual(nfr.objectiveEvidence(broken), { status: 'absent' });
  assert.deepEqual(nfr.objectiveEvidence(invalid), { status: 'invalid' });
  assert.deepEqual(requirementWithoutObjective(model, clean), { ok: true });
  assert.match(requirementWithoutObjective(model, broken).context.finding, /states no objective/);
  assert.match(requirementWithoutObjective(model, invalid).context.finding, /not a comparable level/);
  assert.deepEqual(requirementWithoutObjective({ ...model, relations: [] }, broken), { ok: true });
});
