import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stringify } from 'yaml';
import { loadSchemaRegistry } from '../validator/core/schema-registry.mjs';
import { validateModelTexts } from '../validator/core/validate.mjs';
import * as rules from './telemetry-routes.mjs';

/** A small shop: an agent and a gateway collector, two stores with one stream each, a viewer. */
function model({ flows = [], resources = {}, services = {} } = {}) {
  const resource = (id, data) => ({ id: `infra-${id}`, displayId: id, type: 'InfraResource', data: { id, ...data, ...(resources[id] ?? {}) } });
  const entities = [
    resource('IR101', { telemetry_roles: { collector: { placement: 'agent' } } }),
    resource('IR102', { telemetry_roles: { collector: { placement: 'gateway' } }, environments: { ENV001: {} } }),
    resource('IR103', { telemetry_roles: { store: { streams: [{ id: 'TSM001', name: 'Logs', signal: 'logs' }] } } }),
    resource('IR104', { telemetry_roles: { store: { streams: [{ id: 'TSM002', name: 'Metrics', signal: 'metrics' }] } } }),
    resource('IR105', { observability: { logs_to: ['Shop Log Analytics'], metrics_to: ['platform metrics'] } }),
    resource('IR106', { telemetry_roles: { viewer: { queries: [{ store_ref: 'IR103' }] } } }),
    { id: 'stream-TSM001', displayId: 'TSM001', type: 'TelemetryStream', data: { id: 'TSM001', signal: 'logs', _store: 'IR103' } },
    { id: 'stream-TSM002', displayId: 'TSM002', type: 'TelemetryStream', data: { id: 'TSM002', signal: 'metrics', _store: 'IR104' } },
    { id: 'svc-api', displayId: 'checkout-api', type: 'Service', data: { id: 'SVC001', imports: ['PKG001'], ...(services.SVC001 ?? {}) } },
    { id: 'pkg-1', displayId: 'PKG001', type: 'Package', data: { id: 'PKG001' } },
    { id: 'pkg-2', displayId: 'PKG002', type: 'Package', data: { id: 'PKG002' } },
    ...flows.map((flow) => ({ id: `flow-${flow.id}`, displayId: flow.id, type: 'TelemetryFlow', data: flow })),
  ];
  return { entities, relations: [] };
}

/** The base route: the API pushes logs to the gateway, which forwards them to the log store. */
const BASE = [
  { id: 'TFL001', signal: 'logs', source: 'SVC001', target: 'IR102', environment_refs: ['ENV001'], convention_ref: 'LGC001', instrumentation_refs: ['PKG001'] },
  { id: 'TFL002', signal: 'logs', source: 'IR102', target: 'IR103', stream_ref: 'TSM001', environment_refs: ['ENV001'], convention_ref: 'LGC001', fed_by: ['TFL001'] },
];

/** Run one rule on one flow of the base route with `change` applied to that flow. */
function onFlow(rule, id, change = {}, options = {}) {
  const flows = BASE.map((flow) => (flow.id === id ? { ...flow, ...change } : flow)).concat(options.extra ?? []);
  const built = model({ ...options, flows });
  const subject = built.entities.find((entity) => entity.displayId === id);
  return rules[rule](built, subject);
}

describe('the base route is silent under every flow rule', () => {
  for (const name of Object.keys(rules).filter((key) => !/Viewer|Viewpoint/.test(key))) {
    test(name, () => {
      for (const flow of BASE) assert.deepEqual(onFlow(name, flow.id), { ok: true });
    });
  }
});

describe('each flow rule reports what it names and nothing else', () => {
  test('a target with no collector or store role', () => {
    assert.equal(onFlow('telemetryTargetWithoutRole', 'TFL001', { target: 'IR105' }).ok, false);
    assert.deepEqual(onFlow('telemetryTargetWithoutRole', 'TFL001', { target: 'IR199' }), { ok: true }, 'an unresolved target is a cross-reference error');
  });

  test('a stream of another store, and a stream of another signal', () => {
    assert.deepEqual(onFlow('telemetryStreamNotInTarget', 'TFL002', { stream_ref: 'TSM002' }).context,
      { flow: 'TFL002', stream: 'TSM002', store: 'IR104', target: 'IR103' });
    assert.deepEqual(onFlow('telemetryStreamSignalMismatch', 'TFL002', { stream_ref: 'TSM002' }), { ok: true }, 'reported once, as the wrong store');
    const metrics = onFlow('telemetryStreamSignalMismatch', 'TFL002', { signal: 'metrics' });
    assert.deepEqual(metrics.context, { flow: 'TFL002', stream: 'TSM001', held: 'logs', signal: 'metrics' });
  });

  test('a collector output with no input is reported; a service source is not a collector', () => {
    assert.equal(onFlow('telemetryCollectorOutputWithoutInputs', 'TFL002', { fed_by: undefined }).ok, false);
    assert.deepEqual(onFlow('telemetryCollectorOutputWithoutInputs', 'TFL001'), { ok: true });
  });

  test('an input that ends elsewhere, and one of another signal', () => {
    const extra = [{ id: 'TFL003', signal: 'metrics', source: 'SVC001', target: 'IR101' }];
    assert.match(onFlow('telemetryFedByNotIncoming', 'TFL002', { fed_by: ['TFL001', 'TFL003'] }, { extra }).context.inputs, /^TFL003 \(ends at IR101\)$/);
    assert.match(onFlow('telemetryFedBySignalMismatch', 'TFL002', { fed_by: ['TFL001', 'TFL003'] }, { extra }).context.inputs, /^TFL003 \(metrics\)$/);
    assert.deepEqual(onFlow('telemetryFedByNotIncoming', 'TFL002', { fed_by: ['TFL001', 'TFL099'] }), { ok: true }, 'an unresolved input is a cross-reference error');
  });

  test('only a collector can forward an incoming flow', () => {
    const store = { store: {} };
    const resources = { IR102: { telemetry_roles: store } };
    const result = onFlow('telemetryFedByNotIncoming', 'TFL002', {}, { resources });
    assert.deepEqual(result, {
      ok: false,
      context: { flow: 'TFL002', source: 'IR102', inputs: 'TFL001 (IR102 has no collector role)' },
    });
    const dualRole = { IR102: { telemetry_roles: { ...store, collector: { placement: 'gateway' } } } };
    assert.deepEqual(onFlow('telemetryFedByNotIncoming', 'TFL002', {}, { resources: dualRole }), { ok: true });
    assert.deepEqual(onFlow('telemetryFedByNotIncoming', 'TFL002', { fed_by: undefined }, { resources }), { ok: true });
  });

  test('each transform kind can only select declared inputs of its own flow', () => {
    const extra = [{ id: 'TFL003', signal: 'logs', source: 'SVC001', target: 'IR102' }];
    for (const kind of ['parse', 'map', 'redact', 'filter', 'sample', 'aggregate']) {
      const transforms = [{ kind, applies_to: ['TFL001', 'TFL003'] }];
      const result = onFlow('telemetryFedByNotIncoming', 'TFL002', { transforms }, { extra });
      assert.deepEqual(result, {
        ok: false,
        context: { flow: 'TFL002', source: 'IR102', inputs: `TFL003 (${kind} applies outside fed_by)` },
      });
      assert.equal(onFlow('telemetryFedByNotIncoming', 'TFL002', { transforms, fed_by: undefined }, { extra }).ok, false);
      assert.deepEqual(onFlow('telemetryFedByNotIncoming', 'TFL002', {
        transforms: [{ kind, applies_to: ['TFL001'] }, { kind }, { kind, applies_to: [] }],
      }, { extra }), { ok: true });
    }
  });

  test('an input sharing no environment; unstated environments are not compared', () => {
    assert.equal(onFlow('telemetryRouteCrossesEnvironments', 'TFL002', { environment_refs: ['ENV002'] }).ok, false);
    assert.deepEqual(onFlow('telemetryRouteCrossesEnvironments', 'TFL002', { environment_refs: ['ENV001', 'ENV002'] }), { ok: true });
    assert.deepEqual(onFlow('telemetryRouteCrossesEnvironments', 'TFL002', { environment_refs: undefined }), { ok: true });
  });

  test('an as-is hop over a to-be input or endpoint', () => {
    const toBe = { implementation: 'to-be' };
    assert.match(onFlow('telemetryAsIsRouteOverPlannedParts', 'TFL002', { implementation: 'as-is' }, { extra: [], resources: { IR102: toBe } }).context.parts, /IR102 \(to-be\)/);
    assert.match(onFlow('telemetryAsIsRouteOverPlannedParts', 'TFL001', { implementation: 'as-is' }, { services: { SVC001: toBe } }).context.parts, /SVC001 \(to-be\)/);
    assert.deepEqual(onFlow('telemetryAsIsRouteOverPlannedParts', 'TFL002', { implementation: 'to-be' }, { resources: { IR102: toBe } }), { ok: true });
  });

  test('a convention change needs a parse or map step for that input', () => {
    const plain = [{ id: 'TFL003', signal: 'logs', source: 'SVC001', target: 'IR102', convention_ref: 'LGC002' }];
    const fed = { fed_by: ['TFL001', 'TFL003'] };
    assert.match(onFlow('telemetryConventionChangeWithoutTransform', 'TFL002', fed, { extra: plain }).context.inputs, /^TFL003 \(LGC002\)$/);
    assert.deepEqual(onFlow('telemetryConventionChangeWithoutTransform', 'TFL002', { ...fed, transforms: [{ kind: 'parse', applies_to: ['TFL003'] }] }, { extra: plain }), { ok: true });
    assert.deepEqual(onFlow('telemetryConventionChangeWithoutTransform', 'TFL002', { ...fed, transforms: [{ kind: 'map' }] }, { extra: plain }), { ok: true });
    assert.equal(onFlow('telemetryConventionChangeWithoutTransform', 'TFL002', { ...fed, transforms: [{ kind: 'redact' }] }, { extra: plain }).ok, false);
  });

  test('an endpoint not configured in the flow environment; ALL and names configure every one', () => {
    assert.deepEqual(onFlow('telemetryEndpointNotInEnvironment', 'TFL001', { environment_refs: ['ENV002'] }).context, { flow: 'TFL001', missing: 'IR102 in ENV002' });
    assert.deepEqual(onFlow('telemetryEndpointNotInEnvironment', 'TFL001', { environment_refs: ['ENV002'] }, { resources: { IR102: { environments: { ALL: {} } } } }), { ok: true });
    assert.deepEqual(onFlow('telemetryEndpointNotInEnvironment', 'TFL001', { environment_refs: ['ENV002'] }, { resources: { IR102: { environments: { production: {} } } } }), { ok: true });
  });

  test('a tail into a gateway; a tail into an agent is the intended shape', () => {
    assert.equal(onFlow('telemetryTailIntoGateway', 'TFL001', { acquisition: 'tail' }).ok, false);
    assert.deepEqual(onFlow('telemetryTailIntoGateway', 'TFL001', { acquisition: 'tail', target: 'IR101' }), { ok: true });
  });

  test('a legacy sink quote must match an entry of the list for its signal', () => {
    const route = { source: 'IR105', target: 'IR103', fed_by: undefined };
    assert.deepEqual(onFlow('telemetryLegacySinkUnmatched', 'TFL002', { ...route, legacy_sink: 'Shop Log Analytics' }), { ok: true });
    assert.equal(onFlow('telemetryLegacySinkUnmatched', 'TFL002', { ...route, legacy_sink: 'Shop LogAnalytics' }).ok, false);
    assert.equal(onFlow('telemetryLegacySinkUnmatched', 'TFL002', { ...route, legacy_sink: 'platform metrics' }).ok, false, 'a metrics label on a log flow');
    assert.match(onFlow('telemetryLegacySinkUnmatched', 'TFL002', { ...route, signal: 'traces', legacy_sink: 'Shop Log Analytics' }).context.list, /traces/);
  });

  test('instrumentation a service does not import', () => {
    assert.deepEqual(onFlow('telemetryInstrumentationNotImported', 'TFL001', { instrumentation_refs: ['PKG001', 'PKG002'] }).context,
      { flow: 'TFL001', service: 'SVC001', packages: 'PKG002' });
    assert.deepEqual(onFlow('telemetryInstrumentationNotImported', 'TFL002', { instrumentation_refs: ['PKG002'] }), { ok: true }, 'a resource source declares no imports');
  });
});

describe('viewer and viewpoint rules', () => {
  const viewer = (queries) => {
    const built = model({ resources: { IR106: { telemetry_roles: { viewer: { queries } } } } });
    return [built, built.entities.find((entity) => entity.displayId === 'IR106')];
  };

  test('a viewer reading a resource with no store role', () => {
    assert.deepEqual(rules.telemetryViewerQueriesNonStore(...viewer([{ store_ref: 'IR103' }])), { ok: true });
    assert.deepEqual(rules.telemetryViewerQueriesNonStore(...viewer([{ store_ref: 'IR105' }])).context, { viewer: 'IR106', stores: 'IR105' });
  });

  test('a viewer reading a stream of another store', () => {
    assert.deepEqual(rules.telemetryViewerStreamNotInStore(...viewer([{ store_ref: 'IR103', stream_refs: ['TSM001'] }])), { ok: true });
    assert.match(rules.telemetryViewerStreamNotInStore(...viewer([{ store_ref: 'IR103', stream_refs: ['TSM002'] }])).context.streams, /TSM002 \(of IR104/);
  });

  test('a viewpoint shown in a resource without a viewer role', () => {
    const built = model();
    const viewpoint = (viewer_refs) => ({ type: 'TelemetryViewpoint', displayId: 'VPT001', data: { id: 'VPT001', viewer_refs } });
    assert.deepEqual(rules.telemetryViewpointViewerWithoutRole(built, viewpoint(['IR106'])), { ok: true });
    assert.deepEqual(rules.telemetryViewpointViewerWithoutRole(built, viewpoint(['IR103', 'IR106'])).context, { viewpoint: 'VPT001', viewers: 'IR103' });
  });
});

test('stream volume units match the signal and whole-store volume can mix signals', () => {
  const schemaDir = fileURLToPath(new URL('../../v2.8/', import.meta.url));
  const { registry } = loadSchemaRegistry(schemaDir);
  const unitsBySignal = {
    logs: ['records/s', 'MB/day', 'GB/day'],
    metrics: ['active-series', 'samples/s'],
    traces: ['spans/s'],
  };
  const measure = (unit) => ({ unit, value: 1, basis: 'estimated' });
  const units = Object.values(unitsBySignal).flat();
  for (const [signal, allowed] of Object.entries(unitsBySignal)) {
    for (const unit of units) {
      const stream = { id: 'TSM001', name: 'Stream', signal, volume: [measure(unit)] };
      const store = { streams: [stream], volume: units.map(measure) };
      const data = { version: '1.0.0', resources: [{ id: 'IR001', kind: 'storage', name: 'Store', telemetry_roles: { store } }] };
      const files = [{ relFile: 'infrastructure.yaml', text: stringify(data) }];
      const { schemaErrors } = validateModelTexts({ registry, files, compat: false, model: 'volume-test' });
      if (allowed.includes(unit)) {
        assert.deepEqual(schemaErrors, [], `${signal} with ${unit}`);
      } else {
        assert.match(schemaErrors.join('\n'), /\/streams\/0\/volume\/0\/unit/, `${signal} with ${unit}`);
      }
    }
  }
});

test('legacy sink mappings distinguish logs and metrics with the same source and label', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'telemetry-legacy-sink-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const data = {
    version: '1.0.0',
    resources: [
      { id: 'IR001', kind: 'service', name: 'Source', observability: { logs_to: ['Sink'], metrics_to: ['Sink'] } },
      { id: 'IR002', kind: 'storage', name: 'Sink', telemetry_roles: { store: {} } },
    ],
    telemetry: { flows: [{ id: 'TFL001', signal: 'logs', source: 'IR001', target: 'IR002', legacy_sink: 'Sink' }] },
  };
  writeFileSync(join(directory, 'infrastructure.yaml'), stringify(data));
  const script = fileURLToPath(new URL('../../../../.prompts/blueprints/2026-11-27-telemetry-map-follows-signals-from-applications-to-readers/step-02-legacy-sink-dry-run.mjs', import.meta.url));
  const output = execFileSync(process.execPath, [script, directory], { encoding: 'utf8' });
  assert.match(output, /\| IR001 \| logs_to \| "Sink" \| - \| typed \|/);
  assert.match(output, /\| IR001 \| metrics_to \| "Sink" \| IR002 \| eligible \|/);
  assert.match(output, /Validation, after the in-memory application: 0 schema error\(s\), 0 cross-reference error\(s\)/);
  assert.match(output, /Second application on the patched model: 0 new flow\(s\)/);
});
