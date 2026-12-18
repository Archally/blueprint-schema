import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as facts from './telemetry-route-facts.mjs';
import { telemetryStreamNotInTarget, telemetryViewerStreamNotInStore } from './telemetry-routes.mjs';

test('a stream must belong to a resolved flow target or viewer query store', () => {
  const flow = { type: 'TelemetryFlow', displayId: 'TFL001', data: { target: 'IR102', stream_ref: 'TSM001' } };
  const store = { type: 'InfraResource', displayId: 'IR102', data: { telemetry_roles: { store: {} } } };
  const viewer = { type: 'InfraResource', displayId: 'IR103', data: {
    telemetry_roles: { viewer: { queries: [{ store_ref: store.displayId, stream_refs: ['TSM001'] }] } },
  } };
  const stream = { type: 'TelemetryStream', displayId: 'TSM001', data: { _store: 'IR102' } };
  const otherStore = { ...stream, data: { _store: 'IR104' } };
  const clean = { entities: [store, viewer, stream] };
  const broken = { entities: [store, viewer, otherStore] };

  assert.deepEqual(telemetryStreamNotInTarget(clean, flow), { ok: true });
  assert.deepEqual(telemetryViewerStreamNotInStore(clean, viewer), { ok: true });
  assert.equal(facts.telemetryStreamOutsideStore(otherStore.data._store, store.displayId), true);
  assert.match(telemetryStreamNotInTarget(broken, flow).context.store, /IR104/);
  assert.match(telemetryViewerStreamNotInStore(broken, viewer).context.streams, /TSM001 \(of IR104, queried as IR102\)/);
  assert.deepEqual(telemetryStreamNotInTarget({ entities: [otherStore] }, flow), { ok: true });
  assert.deepEqual(telemetryViewerStreamNotInStore({ entities: [viewer, otherStore] }, viewer), { ok: true });
});
