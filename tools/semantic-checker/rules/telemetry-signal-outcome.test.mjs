import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as facts from './telemetry-route-facts.mjs';
import { telemetryFedBySignalMismatch, telemetryStreamSignalMismatch } from './telemetry-routes.mjs';

test('input and retained stream signal disagreements use the same comparison', () => {
  const subject = { type: 'TelemetryFlow', displayId: 'TFL002', data: {
    signal: 'logs', source: 'IR102', target: 'IR103', fed_by: ['TFL001'], stream_ref: 'TSM001',
  } };
  const input = { type: 'TelemetryFlow', displayId: 'TFL001', data: { signal: 'logs', target: 'IR102' } };
  const stream = { type: 'TelemetryStream', displayId: 'TSM001', data: { signal: 'logs', _store: 'IR103' } };
  const store = { type: 'InfraResource', displayId: 'IR103', data: { telemetry_roles: { store: {} } } };
  const clean = { entities: [subject, input, stream, store] };
  assert.deepEqual(telemetryFedBySignalMismatch(clean, subject), { ok: true });
  assert.deepEqual(telemetryStreamSignalMismatch(clean, subject), { ok: true });

  const otherSignal = { ...subject, data: { ...subject.data, signal: 'metrics' } };
  assert.equal(facts.telemetrySignalsDisagree(input.data.signal, otherSignal.data.signal), true);
  assert.equal(telemetryFedBySignalMismatch(clean, otherSignal).ok, false);
  assert.equal(telemetryStreamSignalMismatch(clean, otherSignal).ok, false);
});
