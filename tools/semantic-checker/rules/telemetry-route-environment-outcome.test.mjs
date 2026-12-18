import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as facts from './telemetry-route-facts.mjs';
import { telemetryRouteCrossesEnvironments } from './telemetry-routes.mjs';

test('advises only on disjoint declared input and output environments', () => {
  const subject = { type: 'TelemetryFlow', displayId: 'TFL002', data: {
    environment_refs: ['ENV001', 'ENV002'], fed_by: ['TFL001'],
  } };
  const input = { type: 'TelemetryFlow', displayId: 'TFL001', data: { environment_refs: ['ENV002'] } };
  const disjoint = { ...input, data: { environment_refs: ['ENV003'] } };
  assert.deepEqual(telemetryRouteCrossesEnvironments({ entities: [subject, input] }, subject), { ok: true });
  assert.equal(facts.telemetryEnvironmentsDisjoint(subject.data.environment_refs, []), false);
  assert.equal(facts.telemetryEnvironmentsDisjoint(subject.data.environment_refs, disjoint.data.environment_refs), true);
  assert.match(telemetryRouteCrossesEnvironments({ entities: [subject, disjoint] }, subject).context.inputs, /TFL001 \(ENV003\)/);
});
