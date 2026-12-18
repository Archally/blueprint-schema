import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as facts from './telemetry-route-facts.mjs';
import { telemetryEndpointNotInEnvironment } from './telemetry-routes.mjs';

test('endpoint environment exclusions require a typed environment and respect ALL', () => {
  const subject = { type: 'TelemetryFlow', displayId: 'TFL001', data: {
    source: 'SVC102', target: 'IR102', environment_refs: ['ENV001'],
  } };
  const clean = { type: 'InfraResource', displayId: 'IR102', data: { environments: { ENV001: {} } } };
  const broken = { ...clean, data: { environments: { ENV002: {} } } };
  assert.deepEqual(telemetryEndpointNotInEnvironment({ entities: [clean] }, subject), { ok: true });
  assert.equal(facts.telemetryEndpointExcludesEnvironment(broken.data.environments, 'ENV001'), true);
  assert.match(telemetryEndpointNotInEnvironment({ entities: [broken] }, subject).context.missing, /IR102 in ENV001/);
  assert.equal(facts.telemetryEndpointExcludesEnvironment({ ALL: {}, ENV002: {} }, 'ENV001'), false);
  assert.equal(facts.telemetryEndpointExcludesEnvironment({ staging: {} }, 'ENV001'), false);
});
