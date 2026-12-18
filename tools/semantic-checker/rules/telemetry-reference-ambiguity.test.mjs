import assert from 'node:assert/strict';
import { test } from 'node:test';
import { telemetryFedBySignalMismatch, telemetryViewerStreamNotInStore } from './telemetry-routes.mjs';

test('a same-ID alternative prevents a comparison against either record', () => {
  const subject = { type: 'TelemetryFlow', displayId: 'TFL002', data: { signal: 'logs', fed_by: ['TFL001'] } };
  const incorrect = { type: 'TelemetryFlow', displayId: 'TFL001', data: { signal: 'metrics' } };
  const correct = { ...incorrect, data: { signal: 'logs' } };
  assert.equal(telemetryFedBySignalMismatch({ entities: [subject, incorrect] }, subject).ok, false);
  assert.deepEqual(telemetryFedBySignalMismatch({ entities: [subject, incorrect, correct] }, subject), { ok: true });

  const viewer = { type: 'InfraResource', displayId: 'IR102', data: {
    telemetry_roles: { viewer: { queries: [{ store_ref: 'IR103', stream_refs: ['TSM001'] }] } },
  } };
  const store = { type: 'InfraResource', displayId: 'IR103', data: { telemetry_roles: { store: {} } } };
  const wrongStream = { type: 'TelemetryStream', displayId: 'TSM001', data: { _store: 'IR104' } };
  const rightStream = { ...wrongStream, data: { _store: 'IR103' } };
  assert.equal(telemetryViewerStreamNotInStore({ entities: [viewer, store, wrongStream] }, viewer).ok, false);
  assert.deepEqual(telemetryViewerStreamNotInStore({ entities: [viewer, store, wrongStream, rightStream] }, viewer), { ok: true });
});
