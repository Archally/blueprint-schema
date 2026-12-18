import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as facts from './telemetry-route-facts.mjs';
import { telemetryFedByNotIncoming } from './telemetry-routes.mjs';

test('a resolved input must end at the collector that forwards it', () => {
  const subject = { type: 'TelemetryFlow', displayId: 'TFL002', data: {
    signal: 'logs', source: 'IR102', target: 'IR103', fed_by: ['TFL001'],
  } };
  const input = { type: 'TelemetryFlow', displayId: 'TFL001', data: { signal: 'logs', target: 'IR102' } };
  const collector = { type: 'InfraResource', displayId: 'IR102', data: { telemetry_roles: { collector: {} } } };
  assert.deepEqual(telemetryFedByNotIncoming({ entities: [subject, input, collector] }, subject), { ok: true });

  const otherTarget = { ...input, data: { ...input.data, target: 'IR104' } };
  assert.equal(facts.telemetryInputEndsAwayFromSource(otherTarget.data.target, subject.data.source), true);
  assert.match(telemetryFedByNotIncoming({ entities: [subject, otherTarget, collector] }, subject).context.inputs, /TFL001 \(ends at IR104\)/);
});
