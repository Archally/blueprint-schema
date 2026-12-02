// @ts-check
/**
 * Integration tests over a synthetic model built from the SHAPES that actually broke
 * in the stress test — undescribed `one_of` counterpart events, `summary`-bearing
 * actors, map-form collections, prefixed ids, filler prose — plus the mechanics the
 * gate depends on: patch scoping, the ratchet, and deferral validation.
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { collectObservations } from './collect.mjs';
import { evaluate, nextBaseline } from './evaluate.mjs';
import { loadSpec, loadProjectConfig, writeBaseline } from './config.mjs';
import { sliceOf, normalizeSliceArg, observedSlices, ROOT_SLICE } from './slice.mjs';
import { rollupEntities, selectEntity, selectFile } from './entities.mjs';

const TOOL_DIR = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.join(TOOL_DIR, 'cli.mjs');

test('copied portable gate measures raw evidence without workspace builds and joins only matching graph input', () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'evd01-portable-'));
  try {
    const gate = path.join(temporary, 'tools', 'quality-gate');
    fs.cpSync(TOOL_DIR, gate, { recursive: true });
    const require = createRequire(import.meta.url);
    fs.cpSync(path.dirname(require.resolve('yaml/package.json')), path.join(temporary, 'node_modules', 'yaml'), { recursive: true });
    fs.cpSync(path.resolve(TOOL_DIR, '../../v2.8'), path.join(temporary, 'schema', 'v2.8'), { recursive: true });
    const model = path.join(temporary, 'fixture', '.blueprint', 'v2.8');
    fs.mkdirSync(model, { recursive: true });
    fs.writeFileSync(path.join(model, 'concepts.yaml'), 'name: fixture\nversion: 1.0.0\nschemaVersion: 2.8.0\nconcepts:\n  - id: CN001\n    name: Order\n    provenance:\n      evidence:\n        - kind: documentation\n          source: manual\n          summary: An order records a purchase.\n');
    const run = (...flags) => JSON.parse(execFileSync(process.execPath, [path.join(gate, 'cli.mjs'), model, '--json', ...flags], { cwd: temporary, encoding: 'utf8', env: { ...process.env, BLUEPRINT_SCHEMAS: '', BLUEPRINT_TOOLS_ROOT: '' } })).runs[0];
    const baseline = run();
    assert.equal(baseline.evidence.raw.entities.total, 1);
    assert.equal(baseline.evidence.raw.entities.withEvidence, 1);
    assert.equal(baseline.evidence.graph.status, 'unavailable');
    const input = { contractVersion: 1, scope: structuredClone(baseline.evidence.scope), entities: [], relations: [] };
    const inputFile = path.join(temporary, 'graph.json');
    fs.writeFileSync(inputFile, JSON.stringify(input));
    assert.equal(run('--graph-census', inputFile).evidence.graph.status, 'available');
    input.scope.project = 'another-project';
    fs.writeFileSync(inputFile, JSON.stringify(input));
    assert.throws(() => run('--graph-census', inputFile), error => error.status === 2 && /project mismatch/.test(String(error.stderr)));
    input.scope = structuredClone(baseline.evidence.scope);
    fs.appendFileSync(path.join(model, 'concepts.yaml'), '\n# changed after graph extraction\n');
    fs.writeFileSync(inputFile, JSON.stringify(input));
    assert.throws(() => run('--graph-census', inputFile), error => error.status === 2 && /fileSetIdentity mismatch/.test(String(error.stderr)));
    fs.writeFileSync(path.join(model, 'domain.yaml'), JSON.stringify({
      schemaVersion: '2.8.0',
      operations: [
        { id: 'CMD001', kind: 'command', materializes: [{ concept: 'CN001', action: 'update' }] },
        { id: 'CMD002', kind: 'command', side_effects: { writes: [{ target: 'activity-log' }] } },
        { id: 'CMD003', kind: 'command', produces: { mode: 'all', operations: [] } },
      ],
    }));
    const outcomes = scoreOf(run(), 'domain.command.produces');
    assert.equal(outcomes.total, 3);
    assert.equal(outcomes.covered, 2, 'the copied public tool counts concept changes and log writes');
    assert.equal(outcomes.missing, 1, 'an empty produces container leaves a gap');
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
});

/** @type {string} */
let fixtureRoot;

const FIXTURE_FILES = {
  'blueprint.yaml': `
schemaVersion: "2.7.0"
name: fixture
`,
  // Map-form operations with an undescribed `one_of` failure counterpart — the exact
  // asymmetry observed in the stress test (happy path described, failure half bare).
  'shop/domain.yaml': `
schemaVersion: "2.7.0"
operations:
  PlaceOrder:
    id: shop.C001
    kind: command
    description: "Places a customer order and reserves stock."
    produces: shop.E001
    exchange: { channel: orders }
  OrderPlaced:
    id: shop.E001
    kind: event
    description: "Emitted once an order is durably persisted and stock reserved."
  OrderRejected:
    id: shop.E002
    kind: event
errors:
  StockUnavailable:
    id: shop.ER01
    description: "Raised when reserved stock falls below the requested quantity."
`,
  // Actors carry prose under `summary`, not `description`. Treating
  // `description` as the only carrier would report these as gaps.
  'shop/concepts.yaml': `
schemaVersion: "2.7.0"
concepts:
  - id: shop.CN001
    term: Order
    description: "A customer's confirmed intent to purchase, priced and payable."
    attributes:
      total:
        id: shop.CAT01
        description: "Order grand total in the order's settlement currency."
        example: 42.5
      status:
        description: "The status field."
actors:
  - id: shop.AC01
    name: Shopper
    summary: "A person buying goods through the storefront checkout."
`,
  'shop/models.yaml': `
schemaVersion: "2.7.0"
components:
  schemas:
    PlaceOrderPayload:
      description: "Wire payload accepted by the PlaceOrder command endpoint."
      purpose: command-payload
      represents: [{ concept_ref: shop.CN001 }]
      type: object
      properties:
        orderId:
          type: string
          description: "Stable identifier assigned to the order at placement."
          example: "ord_10233"
        criteria:
          type: string
          description: "The criteria field."
        note:
          type: string
        currency:
          type: string
          enum: [PLN, EUR]
          description: "TODO"
`,
  'shop/rules.yaml': `
schemaVersion: "2.7.0"
validation:
  - id: shop.RL01
    statement: "An order must contain at least one line item to be placeable."
`,
  'shop/test-cases.yaml': `
schemaVersion: "2.7.0"
happy_path:
  - id: shop.TC01
    name: Places an order
    summary: "A shopper with a valid cart places an order and receives confirmation."
    provenance: { origin: authored }
`,
  // A typed entity no specific collector claims — the safety net must still see it.
  'shop/leverage.yaml': `
schemaVersion: "2.7.0"
leverage_points:
  - id: shop.LP01
    title: Checkout latency
`,
  // A SECOND slice — needed to prove slice scoping isolates one folder from another.
  // Its property descriptions are deliberately bare so the two slices score differently.
  'warehouse/models.yaml': `
schemaVersion: "2.7.0"
components:
  schemas:
    RestockPayload:
      description: "Wire payload accepted by the Restock command endpoint."
      purpose: command-payload
      type: object
      properties:
        sku:
          type: string
          description: "Stock-keeping unit identifying the product line to restock."
        quantity:
          type: integer
          description: "Number of units to add to on-hand inventory for the SKU."
`,
};

before(() => {
  fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-quality-'));
  for (const [relativePath, content] of Object.entries(FIXTURE_FILES)) {
    const target = path.join(fixtureRoot, relativePath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
});

after(() => fs.rmSync(fixtureRoot, { recursive: true, force: true }));

/** @param {string[]} args */
function runCli(args) {
  try {
    const stdout = execFileSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });
    return { code: 0, stdout };
  } catch (error) {
    return { code: error.status ?? -1, stdout: String(error.stdout ?? '') + String(error.stderr ?? '') };
  }
}

function scoreOf(result, metricId) {
  const metric = result.metrics.find((candidate) => candidate.id === metricId);
  assert.ok(metric, `metric ${metricId} missing from result`);
  return metric;
}

describe('collection — the shapes that broke in the stress test', () => {
  test('finds the undescribed `one_of` counterpart event', () => {
    const { observations } = collectObservations(fixtureRoot);
    const events = observations.filter((observation) => observation.metric === 'domain.event.description');
    assert.equal(events.length, 2, 'both halves of the one_of pair must be observed');
    const bare = events.find((observation) => observation.subject === 'OrderRejected');
    assert.equal(bare?.value, undefined, 'the failure counterpart has no description');
  });

  test('an actor documented via `summary` counts as covered', () => {
    const { observations } = collectObservations(fixtureRoot);
    const actor = observations.find((observation) => observation.metric === 'concept.actor.description');
    assert.ok(String(actor?.value).includes('buying goods'), 'summary must be read as the prose carrier');
  });

  test('map-form collections are collected and keep their key as the subject name', () => {
    const { observations } = collectObservations(fixtureRoot);
    const operations = observations.filter((observation) => observation.metric === 'domain.operation.description');
    assert.deepEqual(operations.map((observation) => observation.subject).sort(), ['OrderPlaced', 'OrderRejected', 'PlaceOrder']);
  });

  test('scope-prefixed typed ids are recognised', () => {
    const { observations } = collectObservations(fixtureRoot);
    const withIds = observations.filter((observation) => observation.entityId);
    assert.ok(withIds.some((observation) => observation.entityId === 'shop.CN001'));
  });

  test('rules under a category key and test cases under a scenario key are found', () => {
    const { observations } = collectObservations(fixtureRoot);
    assert.equal(observations.filter((o) => o.metric === 'rule.description').length, 1);
    assert.equal(observations.filter((o) => o.metric === 'test_case.description').length, 1);
  });

  test('safety net catches a typed entity no specific collector claims', () => {
    const { observations } = collectObservations(fixtureRoot);
    const unclaimed = observations.filter((observation) => observation.metric === 'entity.description');
    assert.ok(unclaimed.some((observation) => observation.entityId === 'shop.LP01'),
      'an unrecognised entity kind must still be measured, not silently dropped');
  });

  test('claimed entities are not double-counted by the safety net', () => {
    const { observations } = collectObservations(fixtureRoot);
    const unclaimed = observations.filter((observation) => observation.metric === 'entity.description');
    assert.ok(!unclaimed.some((observation) => observation.entityId === 'shop.CN001'),
      'a concept is measured by concept.description, not twice');
  });

  test('a concept attribute with a typed id is observed once, by its specific metric', () => {
    const { observations } = collectObservations(fixtureRoot);
    const attribute = observations.filter((observation) => observation.ownedId === 'shop.CAT01');
    assert.deepEqual(attribute.map((observation) => observation.metric).sort(),
      ['concept.attribute.description', 'concept.attribute.example'],
      'the attribute is measured by the concept-attribute metrics and carries its own id');
    assert.equal(attribute[0].entityId, 'shop.CN001', 'and rolls up to the concept that owns it');
    const catchAll = observations.filter((observation) => observation.metric === 'entity.description');
    assert.ok(!catchAll.some((observation) => observation.entityId === 'shop.CAT01'),
      'the safety net must not observe the same description a second time under its bare id');
  });

  test('selects the highest patch beyond Number precision in either document order', () => {
    const model = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-schema-patch-'));
    const lower = '2.8.9007199254740992';
    const higher = '2.8.9007199254740993';
    try {
      for (const [first, second] of [[lower, higher], [higher, lower]]) {
        fs.writeFileSync(path.join(model, 'blueprint.yaml'), `schemaVersion: "${first}"\n`);
        fs.writeFileSync(path.join(model, 'concepts.yaml'), `schemaVersion: "${second}"\n`);

        assert.equal(collectObservations(model).schemaVersion, higher);
      }
    } finally {
      fs.rmSync(model, { recursive: true, force: true });
    }
  });

  test('takes the highest declared schemaVersion across the model', () => {
    const { schemaVersion } = collectObservations(fixtureRoot);
    assert.equal(schemaVersion, '2.7.0');
  });
});

describe('evaluation — missing vs filler', () => {
  test('separates filler from genuinely missing property descriptions', () => {
    const { spec } = loadSpec();
    const { observations, schemaVersion } = collectObservations(fixtureRoot);
    const result = evaluate({ observations, spec, schemaVersion });
    const metric = scoreOf(result, 'model.property.description');

    assert.equal(metric.total, 6, 'shop: orderId, criteria, note, currency; warehouse: sku, quantity');
    assert.equal(metric.covered, 3, 'shop orderId + warehouse sku & quantity are substantive');
    assert.equal(metric.filler, 2, '"The criteria field." echoes the name; "TODO" is a placeholder');
    assert.equal(metric.missing, 1, 'note has no description at all');
  });

  test('filler is reported with the reason that condemned it', () => {
    const { spec } = loadSpec();
    const { observations, schemaVersion } = collectObservations(fixtureRoot);
    const result = evaluate({ observations, spec, schemaVersion });
    const echo = result.findings.find((finding) => finding.subject === 'PlaceOrderPayload.criteria');
    assert.equal(echo?.status, 'filler');
    assert.match(String(echo?.reason), /restates/);
  });
});

describe('patch mode — the brownfield mechanism', () => {
  test('scores only entities in changed files, using the higher patch bar', () => {
    const { spec } = loadSpec();
    const { observations, schemaVersion } = collectObservations(fixtureRoot);
    const changedFiles = new Set([path.join(fixtureRoot, 'shop', 'domain.yaml')]);

    const whole = evaluate({ observations, spec, schemaVersion });
    const patch = evaluate({ observations, spec, changedFiles, schemaVersion });

    assert.ok(scoreOf(whole, 'model.property.description').total > 0);
    assert.equal(scoreOf(patch, 'model.property.description').total, 0,
      'models.yaml did not change, so its properties are out of scope');
    assert.equal(scoreOf(patch, 'domain.event.description').total, 2);
    assert.equal(scoreOf(patch, 'domain.event.description').threshold, 1,
      'patch mode uses patch_threshold (1.0), not the whole-model bar (0.9)');
  });

  test('the ratchet does not fire in patch mode', () => {
    const { spec } = loadSpec();
    const { observations, schemaVersion } = collectObservations(fixtureRoot);
    const config = { baseline: { 'domain.event.description': 0.99 } };
    const changedFiles = new Set([path.join(fixtureRoot, 'shop', 'domain.yaml')]);

    const whole = evaluate({ observations, spec, config, schemaVersion });
    const patch = evaluate({ observations, spec, config, changedFiles, schemaVersion });

    assert.equal(scoreOf(whole, 'domain.event.description').status, 'below-baseline');
    assert.notEqual(scoreOf(patch, 'domain.event.description').status, 'below-baseline',
      'a whole-model ratchet must not be judged against a changed-file subset');
  });
});

describe('slice mode — the vertical mechanism', () => {
  test('sliceOf derives the first path segment; root files get ROOT_SLICE', () => {
    assert.equal(sliceOf(fixtureRoot, path.join(fixtureRoot, 'shop', 'models.yaml')), 'shop');
    assert.equal(sliceOf(fixtureRoot, path.join(fixtureRoot, 'blueprint.yaml')), ROOT_SLICE);
  });

  test('normalizeSliceArg tolerates trailing slashes and path-like input', () => {
    assert.equal(normalizeSliceArg('warehouse/'), 'warehouse');
    assert.equal(normalizeSliceArg('warehouse/models.yaml'), 'warehouse');
    assert.equal(normalizeSliceArg('.'), ROOT_SLICE);
  });

  test('observations are stamped with their slice', () => {
    const { observations } = collectObservations(fixtureRoot);
    const shopProp = observations.find((o) => o.subject === 'PlaceOrderPayload.orderId');
    const warehouseProp = observations.find((o) => o.subject === 'RestockPayload.sku');
    assert.equal(shopProp?.slice, 'shop');
    assert.equal(warehouseProp?.slice, 'warehouse');
  });

  test('scores only the named slice, against the whole-model bar (not patch)', () => {
    const { spec } = loadSpec();
    const { observations, schemaVersion } = collectObservations(fixtureRoot);

    const warehouse = evaluate({ observations, spec, slice: 'warehouse', schemaVersion });
    const metric = scoreOf(warehouse, 'model.property.description');

    assert.equal(metric.total, 2, 'only warehouse RestockPayload.sku & .quantity');
    assert.equal(metric.covered, 2, 'both warehouse properties are described');
    assert.equal(metric.threshold, spec.metrics['model.property.description'].threshold,
      'slice mode uses the whole-model threshold, not patch_threshold');
    assert.equal(warehouse.sliceMode, 'warehouse');
  });

  test('a slice run isolates one folder from another', () => {
    const { spec } = loadSpec();
    const { observations, schemaVersion } = collectObservations(fixtureRoot);
    const shop = evaluate({ observations, spec, slice: 'shop', schemaVersion });
    const shopProps = scoreOf(shop, 'model.property.description');
    assert.equal(shopProps.total, 4, 'shop payload properties only, warehouse excluded');
  });

  test('the ratchet fires in slice mode against the per-slice baseline', () => {
    const { spec } = loadSpec();
    const { observations, schemaVersion } = collectObservations(fixtureRoot);
    // shop scores 1/4 = 0.25 on property descriptions; a 0.5 slice floor is a regression.
    const regressed = { baseline: { slices: { shop: { 'model.property.description': 0.5 } } } };
    const held = { baseline: { slices: { shop: { 'model.property.description': 0.2 } } } };

    const below = evaluate({ observations, spec, config: regressed, slice: 'shop', schemaVersion });
    assert.equal(scoreOf(below, 'model.property.description').status, 'below-baseline',
      'shop at 0.25 is below its 0.5 slice floor — the slice ratchet must fire');

    const ok = evaluate({ observations, spec, config: held, slice: 'shop', schemaVersion });
    assert.notEqual(scoreOf(ok, 'model.property.description').status, 'below-baseline',
      'shop at 0.25 clears a 0.2 slice floor');
  });

  test('a per-slice baseline does not affect a whole-model run', () => {
    const { spec } = loadSpec();
    const { observations, schemaVersion } = collectObservations(fixtureRoot);
    const config = { baseline: { slices: { shop: { 'model.property.description': 0.99 } } } };

    const whole = evaluate({ observations, spec, config, schemaVersion });
    // Whole-model shop-inclusive score is 3/6 = 0.5, with no flat baseline set → not
    // ratcheted. The reserved `slices` key must not be read as a flat metric floor.
    assert.notEqual(scoreOf(whole, 'model.property.description').status, 'below-baseline',
      'the reserved `slices` key is not a flat metric baseline');
  });

  test('--update-baseline --slice writes only that slice, preserving flat + siblings', () => {
    const configPath = path.join(fixtureRoot, 'roundtrip.blueprint-quality.yaml');
    fs.writeFileSync(configPath, [
      'baseline:',
      '  model.property.description: 0.5',
      '  slices:',
      '    shop:',
      '      model.property.description: 0.25',
      '',
    ].join('\n'));

    writeBaseline(configPath, { 'model.property.description': 1 }, 'warehouse');

    const { config } = loadProjectConfig(fixtureRoot, configPath);
    assert.equal(config.baseline['model.property.description'], 0.5, 'flat entry preserved');
    assert.equal(config.baseline.slices.shop['model.property.description'], 0.25, 'sibling slice preserved');
    assert.equal(config.baseline.slices.warehouse['model.property.description'], 1, 'target slice written');
    fs.rmSync(configPath);
  });

  test('a slice-scoped deferral suppresses that slice only', () => {
    const { spec } = loadSpec();
    const { observations, schemaVersion } = collectObservations(fixtureRoot);
    // shop is below the property-description threshold (0.25). Defer it FOR SHOP ONLY.
    const config = {
      slice_deferrals: {
        shop: [{ metric: 'model.property.description', reason: 'shop not yet enriched', expires: '2099-01-01' }],
      },
    };

    const shop = evaluate({ observations, spec, config, slice: 'shop', schemaVersion });
    assert.equal(scoreOf(shop, 'model.property.description').status, 'deferred',
      'the shop-scoped deferral suppresses shop');
    assert.ok(!shop.breaches.some((breach) => breach.id === 'model.property.description'));

    // A DIFFERENT slice must not be suppressed by shop's deferral.
    const warehouse = evaluate({ observations, spec, config, slice: 'warehouse', schemaVersion });
    assert.notEqual(scoreOf(warehouse, 'model.property.description').status, 'deferred',
      'warehouse must not inherit shop\'s slice-scoped deferral');

    // Nor the whole-model run.
    const whole = evaluate({ observations, spec, config, schemaVersion });
    assert.notEqual(scoreOf(whole, 'model.property.description').status, 'deferred',
      'a slice-scoped deferral must not apply whole-model');
  });

  test('a global deferral still applies inside a slice run', () => {
    const { spec } = loadSpec();
    const { observations, schemaVersion } = collectObservations(fixtureRoot);
    const config = {
      deferrals: [{ metric: 'model.property.description', reason: 'global backfill', expires: '2099-01-01' }],
    };
    const shop = evaluate({ observations, spec, config, slice: 'shop', schemaVersion });
    assert.equal(scoreOf(shop, 'model.property.description').status, 'deferred',
      'a global deferral covers every scope, including a slice run');
  });

  test('a slice-scoped deferral is validated like any other (reason + expiry)', () => {
    const { spec } = loadSpec();
    const { observations, schemaVersion } = collectObservations(fixtureRoot);
    const config = {
      slice_deferrals: { shop: [{ metric: 'model.property.description', expires: '2099-01-01' }] },
    };
    const shop = evaluate({ observations, spec, config, slice: 'shop', schemaVersion });
    assert.match(shop.configErrors.join(' '), /has no reason/,
      'a slice-scoped deferral without a reason is still a configuration error');
  });

  test('a whole-model --update-baseline preserves an existing slices block', () => {
    const configPath = path.join(fixtureRoot, 'roundtrip2.blueprint-quality.yaml');
    fs.writeFileSync(configPath, [
      'baseline:',
      '  slices:',
      '    shop:',
      '      model.property.description: 0.25',
      '',
    ].join('\n'));

    writeBaseline(configPath, { 'model.property.description': 0.42 });

    const { config } = loadProjectConfig(fixtureRoot, configPath);
    assert.equal(config.baseline['model.property.description'], 0.42, 'flat entry written');
    assert.equal(config.baseline.slices.shop['model.property.description'], 0.25, 'slices block preserved');
    fs.rmSync(configPath);
  });
});

describe('baseline ratchet', () => {
  test('records current scores and never lowers an existing floor', () => {
    const { spec } = loadSpec();
    const { observations, schemaVersion } = collectObservations(fixtureRoot);
    const result = evaluate({ observations, spec, schemaVersion });

    const fresh = nextBaseline(result, {});
    assert.ok(fresh['model.property.description'] > 0);

    const withHigherFloor = nextBaseline(result, { 'model.property.description': 0.99 });
    assert.equal(withHigherFloor['model.property.description'], 0.99,
      'a ratchet only turns one way — a bad run must not license the regression it caused');
  });
});

describe('deferrals', () => {
  const baseObservations = () => collectObservations(fixtureRoot);

  test('a valid deferral suppresses the gate but stays in the report', () => {
    const { spec } = loadSpec();
    const { observations, schemaVersion } = baseObservations();
    const config = {
      deferrals: [{ metric: 'model.property.description', reason: 'backfill scheduled', expires: '2099-01-01' }],
    };
    const result = evaluate({ observations, spec, config, schemaVersion });
    const metric = scoreOf(result, 'model.property.description');
    assert.equal(metric.status, 'deferred');
    assert.equal(metric.total, 6, 'still measured and reported');
    assert.ok(!result.breaches.some((breach) => breach.id === 'model.property.description'));
  });

  test('a deferral without a reason is a configuration error', () => {
    const { spec } = loadSpec();
    const { observations, schemaVersion } = baseObservations();
    const config = { deferrals: [{ metric: 'model.property.description', expires: '2099-01-01' }] };
    const result = evaluate({ observations, spec, config, schemaVersion });
    assert.match(result.configErrors.join(' '), /has no reason/);
  });

  test('a deferral without an expiry is a configuration error', () => {
    const { spec } = loadSpec();
    const { observations, schemaVersion } = baseObservations();
    const config = { deferrals: [{ metric: 'model.property.description', reason: 'later' }] };
    const result = evaluate({ observations, spec, config, schemaVersion });
    assert.match(result.configErrors.join(' '), /has no "expires"/);
  });

  test('an expired deferral warns loudly but does not fail the build', () => {
    const { spec } = loadSpec();
    const { observations, schemaVersion } = baseObservations();
    const config = {
      deferrals: [{ metric: 'model.property.description', reason: 'overdue', expires: '2020-01-01' }],
    };
    const result = evaluate({ observations, spec, config, schemaVersion, now: new Date('2026-07-25') });
    assert.match(result.warnings.join(' '), /expired on 2020-01-01/);
    assert.equal(scoreOf(result, 'model.property.description').status, 'deferred');
  });
});

describe('CLI contract', () => {
  test('default mode reports without failing', () => {
    const { code, stdout } = runCli([fixtureRoot]);
    assert.equal(code, 0);
    assert.match(stdout, /model\.property\.description/);
  });

  test('--strict exits 1 when a threshold is breached', () => {
    const { code } = runCli([fixtureRoot, '--strict', '--quiet']);
    assert.equal(code, 1);
  });

  test('--json emits per-finding records usable as a worklist', () => {
    const { code, stdout } = runCli([fixtureRoot, '--json']);
    assert.equal(code, 0);
    const payload = JSON.parse(stdout);
    const [run] = payload.runs;
    assert.ok(Array.isArray(run.findings));
    const finding = run.findings.find((candidate) => candidate.subject === 'PlaceOrderPayload.note');
    assert.equal(finding.status, 'missing');
    assert.equal(finding.file, path.join('shop', 'models.yaml'));
    assert.ok(run.metrics.length > 0);
  });

  test('an unknown option exits 2 rather than scanning something unintended', () => {
    assert.equal(runCli([fixtureRoot, '--nope']).code, 2);
  });

  test('a missing model root exits 2', () => {
    assert.equal(runCli([path.join(fixtureRoot, 'does-not-exist')]).code, 2);
  });

  test('--since cannot be combined with --update-baseline', () => {
    const { code, stdout } = runCli([fixtureRoot, '--since', 'HEAD', '--update-baseline']);
    assert.equal(code, 2);
    assert.match(stdout, /cannot be combined/);
  });

  test('--since and --slice cannot be combined', () => {
    const { code, stdout } = runCli([fixtureRoot, '--since', 'HEAD', '--slice', 'shop']);
    assert.equal(code, 2);
    assert.match(stdout, /both scoping modes/);
  });

  test('--slice scopes the report to one slice', () => {
    const { code, stdout } = runCli([fixtureRoot, '--slice', 'warehouse']);
    assert.equal(code, 0);
    assert.match(stdout, /slice "warehouse"/);
  });

  test('--slice --json surfaces sliceMode', () => {
    const { code, stdout } = runCli([fixtureRoot, '--slice', 'shop', '--json']);
    assert.equal(code, 0);
    const [run] = JSON.parse(stdout).runs;
    assert.equal(run.sliceMode, 'shop');
    assert.ok(run.findings.every((finding) => finding.file.startsWith('shop' + path.sep)),
      'a slice run must only surface findings from that slice');
  });
});

describe('slice scoping refuses a selection that measures nothing', () => {
  test('observedSlices lists only slices carrying measurable content', () => {
    const { observations } = collectObservations(fixtureRoot);
    const slices = observedSlices(observations);
    assert.ok(slices.includes('shop'), 'shop carries observations');
    assert.ok(slices.includes('warehouse'), 'warehouse carries observations');
    assert.deepEqual(slices, [...slices].sort(), 'returned in sorted order');
  });

  test('a misspelled slice fails as usage, and never passes over zero files', () => {
    const { code, stdout } = runCli([fixtureRoot, '--slice', 'wharehouse', '--strict']);
    assert.equal(code, 2, 'a typo is a usage error, not a green run');
    assert.match(stdout, /selects nothing measurable/);
  });

  test('the refusal names the slices that would have worked', () => {
    const { stdout } = runCli([fixtureRoot, '--slice', 'nope']);
    assert.match(stdout, /Available slices:.*warehouse/);
  });

  test('a real slice still scores and still exits clean', () => {
    const { code, stdout } = runCli([fixtureRoot, '--slice', 'warehouse']);
    assert.equal(code, 0);
    assert.match(stdout, /slice "warehouse"/);
  });
});

describe('entities - one record per entity, one row per authored field', () => {
  /** @param {object} [config] @param {Parameters<typeof evaluate>[0]['selection']} [selection] */
  function evaluateFixture(config = {}, selection = undefined) {
    const { observations, schemaVersion } = collectObservations(fixtureRoot);
    const { spec } = loadSpec();
    return { observations, result: evaluate({ observations, spec, config, selection, schemaVersion }) };
  }

  test('every observation names the field it read and the entity it rolls up to', () => {
    const { observations } = collectObservations(fixtureRoot);
    const incomplete = observations.filter((observation) => !observation.field || !observation.entityName || !observation.entityKind);
    assert.deepEqual(incomplete, []);
    const property = observations.find((observation) => observation.subject === 'PlaceOrderPayload.orderId'
      && observation.metric === 'model.property.example');
    assert.equal(property?.field, 'example');
    assert.equal(property?.entityName, 'PlaceOrderPayload');
    assert.equal(property?.entityKind, 'model');
  });

  test('a field two metrics read is one row naming both, and the worse verdict wins', () => {
    const { result } = evaluateFixture();
    const rejected = result.entities.find((entity) => entity.entityId === 'shop.E002');
    assert.ok(rejected, 'the undescribed event is an entity');
    assert.equal(rejected.kind, 'event');
    assert.equal(rejected.fields.length, 1, 'its description is one field, read by two metrics');
    assert.deepEqual(rejected.fields[0].metrics.sort(), ['domain.event.description', 'domain.operation.description']);
    assert.equal(rejected.fields[0].status, 'missing');
    assert.deepEqual(rejected.counts, { fields: 1, covered: 0, filler: 0, missing: 1 });
  });

  test('a concept attribute rolls up to its concept and keeps its own id on its rows', () => {
    const { result } = evaluateFixture();
    const order = result.entities.find((entity) => entity.entityId === 'shop.CN001');
    assert.ok(order);
    assert.deepEqual(order.ownedIds, ['shop.CAT01']);
    const totalRows = order.fields.filter((row) => row.subject === 'Order.total');
    assert.deepEqual(totalRows.map((row) => [row.field, row.ownedId]), [['description', 'shop.CAT01'], ['example', 'shop.CAT01']]);
    assert.ok(!result.entities.some((entity) => entity.entityId === 'shop.CAT01'), 'the attribute is not an entity of its own');
  });

  test('each entity counts its fields, and its findings sum to its missing and filler counts', () => {
    const { result } = evaluateFixture();
    for (const entity of result.entities) {
      const { fields, covered, filler, missing } = entity.counts;
      assert.equal(fields, entity.fields.length, `${entity.name}: one count per row`);
      assert.equal(covered + filler + missing, fields, `${entity.name}: every row has one status`);
      assert.equal(entity.fields.filter((row) => row.status !== 'covered').length, filler + missing);
    }
    const distinctFieldFindings = new Set(result.findings.map((finding) => `${finding.file}|${finding.entityId}|${finding.subject}|${finding.metric.split('.').pop()}`));
    const entityFindings = result.entities.reduce((sum, entity) => sum + entity.counts.filler + entity.counts.missing, 0);
    assert.equal(entityFindings, distinctFieldFindings.size, 'the rollup loses no finding and counts a doubly-read field once');
  });

  test('a field two metrics judge differently reports the worse verdict and its reason', () => {
    const observation = /** @type {any} */ ({ file: '/m/a.yaml', entityId: 'E1', entityName: 'e', entityKind: 'event', subject: 'e', field: 'description' });
    const [entity] = rollupEntities([
      { observation, metric: 'domain.operation.description', status: 'covered' },
      { observation, metric: 'domain.event.description', status: 'filler', reason: 'too short' },
    ]);
    assert.deepEqual(entity.fields.map((row) => [row.status, row.reason]), [['filler', 'too short']]);
    assert.deepEqual(entity.counts, { fields: 1, covered: 0, filler: 1, missing: 0 });
  });

  test('rollupEntities keeps the order entities were first observed', () => {
    const rows = rollupEntities([
      { observation: /** @type {any} */ ({ file: '/m/a.yaml', entityId: 'B1', entityName: 'b', entityKind: 'k', subject: 'b', field: 'description' }), metric: 'x.description', status: 'covered' },
      { observation: /** @type {any} */ ({ file: '/m/a.yaml', entityId: 'A1', entityName: 'a', entityKind: 'k', subject: 'a', field: 'description' }), metric: 'x.description', status: 'missing' },
    ]);
    assert.deepEqual(rows.map((entity) => entity.entityId), ['B1', 'A1']);
  });

  test('the whole-model result ranks the worst entities', () => {
    const { result } = evaluateFixture();
    assert.ok(result.worstEntities.length > 0);
    const scores = result.worstEntities.map((entity) => entity.score);
    assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
    assert.ok(result.worstEntities.every((entity) => entity.score > 0), 'a clean entity is not a worst entity');
  });
});

describe('entity and file selection', () => {
  test('--entity selects an entity by its own id', () => {
    const { observations } = collectObservations(fixtureRoot);
    const { selected, focus } = selectEntity(observations, 'shop.CN001');
    assert.equal(focus, undefined);
    assert.ok(selected.size > 0);
    assert.ok([...selected].every((observation) => observation.entityId === 'shop.CN001'));
  });

  test('an owned part selects its owner and becomes the focus', () => {
    const { observations } = collectObservations(fixtureRoot);
    const { selected, focus } = selectEntity(observations, 'shop.CAT01');
    assert.equal(focus, 'shop.CAT01');
    assert.ok([...selected].some((observation) => observation.metric === 'concept.description'),
      'the whole owning concept is selected, not only the attribute');
  });

  test('an id without the prefix it is declared with selects nothing and names the id it may mean', () => {
    const { observations } = collectObservations(fixtureRoot);
    assert.throws(() => selectEntity(observations, 'LP01'), /--entity LP01 selects nothing measurable\. Did you mean: shop\.LP01\./);
  });

  test('an id declared without a prefix is selected exactly, beside a prefixed id with the same tail', () => {
    const observations = /** @type {any[]} */ ([
      { file: '/m/x.yaml', entityId: 'CN001', entityName: 'Bare', subject: 'Bare' },
      { file: '/m/a/x.yaml', entityId: 'a.CN001', entityName: 'A', subject: 'A' },
    ]);
    const { selected } = selectEntity(observations, 'CN001');
    assert.deepEqual([...selected].map((observation) => observation.entityId), ['CN001']);
    assert.throws(() => selectEntity(observations, 'b.CN001'), /Did you mean: CN001, a\.CN001\./);
  });

  test('an unknown id refuses and lists the ids that share its prefix', () => {
    const { observations } = collectObservations(fixtureRoot);
    assert.throws(() => selectEntity(observations, 'shop.CN999'), /selects nothing measurable.*prefix CN: shop\.CN001/);
    assert.throws(() => selectEntity(observations, 'NOPE999'), /selects nothing measurable.*prefixes: .*CN/);
  });

  test('an id that several scoped ids end with selects none of them and lists each, then the same-type ids', () => {
    const observations = /** @type {any[]} */ ([
      { file: '/m/a/x.yaml', entityId: 'a.CN001', entityName: 'A', subject: 'A' },
      { file: '/m/b/x.yaml', entityId: 'b.CN001', entityName: 'B', subject: 'B' },
      { file: '/m/b/x.yaml', entityId: 'b.CN002', entityName: 'C', subject: 'C' },
    ]);
    assert.throws(
      () => selectEntity(observations, 'CN001'),
      /selects nothing measurable\. Did you mean: a\.CN001, b\.CN001\. Ids with the prefix CN: a\.CN001, b\.CN001, b\.CN002$/,
    );
  });

  test('--file reads a path relative to the model root, or to the working directory', () => {
    const { observations } = collectObservations(fixtureRoot);
    const fromRoot = selectFile(observations, fixtureRoot, path.join('shop', 'models.yaml'), '/');
    const fromCwd = selectFile(observations, fixtureRoot, path.join(path.basename(fixtureRoot), 'shop', 'models.yaml'), path.dirname(fixtureRoot));
    assert.equal(fromRoot.file, path.join(fixtureRoot, 'shop', 'models.yaml'));
    assert.equal(fromCwd.file, fromRoot.file);
    assert.ok([...fromRoot.selected].every((observation) => observation.file === fromRoot.file));
  });

  test('a file that holds nothing measurable refuses, as a misspelled one does', () => {
    const { observations } = collectObservations(fixtureRoot);
    assert.throws(() => selectFile(observations, fixtureRoot, 'blueprint.yaml', '/'), /holds no entity the gate observes/);
    assert.throws(() => selectFile(observations, fixtureRoot, path.join('shop', 'modls.yaml'), '/'), /selects nothing measurable.*Similar files: shop/);
  });

  test('a selection judges work in progress: the patch bar, and no ratchet', () => {
    const { observations, schemaVersion } = collectObservations(fixtureRoot);
    const { spec } = loadSpec();
    const config = { baseline: { 'concept.attribute.description': 1 } };
    const whole = evaluate({ observations, spec, config, schemaVersion });
    assert.equal(scoreOf(whole, 'concept.attribute.description').status, 'below-baseline');
    const selection = { mode: /** @type {const} */ ('entity'), value: 'shop.CN001', ...selectEntity(observations, 'shop.CN001') };
    const scoped = evaluate({ observations, spec, config, selection, schemaVersion });
    const metric = scoreOf(scoped, 'concept.attribute.description');
    assert.equal(metric.status, 'below-threshold', 'the ratchet is a whole-model claim; a selection meets the patch bar');
    assert.equal(metric.threshold, spec.metrics['concept.attribute.description'].patch_threshold);
    assert.equal(scoped.entities.length, 1);
    assert.equal(scoped.entityMode, 'shop.CN001');
  });
});

describe('CLI contract - --entity and --file', () => {
  test('--entity prints one block headed by the id and the name, one row per field', () => {
    const { code, stdout } = runCli([fixtureRoot, '--entity', 'shop.CN001']);
    assert.equal(code, 0);
    assert.match(stdout, /scope: entity "shop\.CN001"/);
    assert.equal(stdout.match(/^  shop\.CN001 Order$/gm)?.length, 1);
    assert.match(stdout, /^    concept - shop\/concepts\.yaml - 5 field\(s\): 3 covered, 1 filler, 1 missing$/m);
    assert.match(stdout, /FILL  description  Order\.status/);
    assert.doesNotMatch(stdout, /Worst (files|entities)/, 'the block is the worklist');
  });

  test('--entity with an owned id prints the owner block and points at the part', () => {
    const { code, stdout } = runCli([fixtureRoot, '--entity', 'shop.CAT01']);
    assert.equal(code, 0);
    assert.match(stdout, /^  shop\.CN001 Order$/m);
    assert.match(stdout, /^   >ok    description  Order\.total \[shop\.CAT01\]$/m);
  });

  test('--file prints only the entities of that file', () => {
    const { code, stdout } = runCli([fixtureRoot, '--file', path.join('shop', 'domain.yaml')]);
    assert.equal(code, 0);
    const headings = stdout.match(/^  \S+ .*$/gm)?.filter((line) => /^  shop\./.test(line)) ?? [];
    assert.deepEqual(headings, ['  shop.C001 PlaceOrder', '  shop.E001 OrderPlaced', '  shop.E002 OrderRejected', '  shop.ER01 StockUnavailable']);
    assert.doesNotMatch(stdout, /shop\.CN001/);
  });

  test('an empty selection exits 2 and names candidates', () => {
    const entity = runCli([fixtureRoot, '--entity', 'NOPE999']);
    assert.equal(entity.code, 2);
    assert.match(entity.stdout, /selects nothing measurable/);
    const file = runCli([fixtureRoot, '--file', 'nope.yaml']);
    assert.equal(file.code, 2);
    assert.match(file.stdout, /selects nothing measurable.*shop/);
  });

  test('--entity and --file are scoping modes: exclusive with each other, --since and --slice', () => {
    for (const args of [
      ['--entity', 'shop.CN001', '--slice', 'shop'],
      ['--entity', 'shop.CN001', '--since', 'HEAD'],
      ['--file', 'shop/domain.yaml', '--slice', 'shop'],
      ['--entity', 'shop.CN001', '--file', 'shop/domain.yaml'],
    ]) {
      const { code, stdout } = runCli([fixtureRoot, ...args]);
      assert.equal(code, 2, args.join(' '));
      assert.match(stdout, /scoping modes and cannot be combined/);
    }
  });

  test('--entity refuses --update-baseline, a missing value and a second model root', () => {
    assert.match(runCli([fixtureRoot, '--entity', 'shop.CN001', '--update-baseline']).stdout, /cannot be combined with --entity or --file/);
    assert.equal(runCli([fixtureRoot, '--entity']).code, 2);
    const twoRoots = runCli([fixtureRoot, fixtureRoot, '--file', 'shop/domain.yaml']);
    assert.equal(twoRoots.code, 2);
    assert.match(twoRoots.stdout, /exactly one model root/);
  });

  test('--json carries entities[] beside findings[] and worstFiles[]', () => {
    const { code, stdout } = runCli([fixtureRoot, '--json']);
    assert.equal(code, 0);
    const [run] = JSON.parse(stdout).runs;
    assert.ok(Array.isArray(run.findings) && Array.isArray(run.worstFiles));
    const order = run.entities.find((entity) => entity.entityId === 'shop.CN001');
    // A concept is a measured structure kind, so its record carries `structure` after the findings.
    assert.deepEqual(Object.keys(order), ['entityId', 'name', 'kind', 'file', 'ownedIds', 'counts', 'textLength', 'findings', 'structure']);
    assert.equal(order.file, path.join('shop', 'concepts.yaml'));
    assert.deepEqual(order.findings.map((finding) => [finding.field, finding.subject, finding.status]), [['description', 'Order.status', 'filler'], ['example', 'Order.status', 'missing']]);
  });

  test('--entity --json reports entityMode and only the selected entity', () => {
    const { code, stdout } = runCli([fixtureRoot, '--entity', 'shop.E002', '--json']);
    assert.equal(code, 0);
    const [run] = JSON.parse(stdout).runs;
    assert.equal(run.entityMode, 'shop.E002');
    assert.deepEqual(run.entities.map((entity) => entity.entityId), ['shop.E002']);
  });

  test('the whole-model report lists worst entities beside worst files', () => {
    const { stdout } = runCli([fixtureRoot, '--worst', '2']);
    const section = stdout.split('Worst entities (missing + filler fields)')[1] ?? '';
    const rows = section.split('\n').filter((line) => /^\s+\d+\s{2}\S/.test(line));
    assert.equal(rows.length, 2, '--worst limits the entity list too');
  });
});

describe('CLI contract - output on a pipe', () => {
  test('--json on stdout reaches a pipe whole, past the 64 KiB a pipe buffers', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-quality-pipe-'));
    try {
      const properties = Array.from({ length: 300 }, (_, index) => `        field${index}:\n          type: string\n`).join('');
      fs.mkdirSync(path.join(root, 'bulk'));
      fs.writeFileSync(path.join(root, 'bulk', 'models.yaml'),
        `schemaVersion: "2.7.0"\ncomponents:\n  schemas:\n    BulkPayload:\n      x-model-id: bulk.MDL001\n      type: object\n      properties:\n${properties}`);
      // execFileSync reads the child's stdout through a pipe, as a shell pipeline does.
      const { code, stdout } = runCli([root, '--json']);
      assert.equal(code, 0);
      const [run] = JSON.parse(stdout).runs;
      assert.equal(run.entities[0].counts.fields, 603, 'every row survived the pipe: 300 properties x 2 fields, plus the model\'s own 3');
      assert.ok(Buffer.byteLength(stdout) > 65536, 'the payload exceeds one pipe buffer, so the case is real');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});


describe('command outcome coverage', () => {
  const cases = [
    ['produced event', { produces: { operations: ['shop.EVT001'] } }, 'produces', 'covered'],
    ['produced document', { produces: { operations: ['shop.DOC001'] } }, 'produces', 'covered'],
    ['legacy scalar output', { produces: 'shop.E001' }, 'produces', 'covered'],
    ['legacy list output', { produces: ['shop.E001'] }, 'produces', 'covered'],
    ...['create', 'update', 'delete', 'archive'].map(action => [
      `${action} concept`, { materializes: [{ concept: 'shop.CN001', action }] }, 'materializes', 'covered',
    ]),
    ['activity log write', { side_effects: { writes: [{ target: 'activity-log' }] } }, 'side_effects.writes', 'covered'],
    ['external sink write', { side_effects: { writes: [{ target: 'external-sink' }] } }, 'side_effects.writes', 'covered'],
    ['empty produces with a state change', { produces: {}, materializes: [{ concept: 'shop.CN001', action: 'update' }] }, 'materializes', 'covered'],
    ['empty materializes with a write', { materializes: [], side_effects: { writes: [{ target: 'activity-log' }] } }, 'side_effects.writes', 'covered'],
    ['multiple outcomes', { produces: { operations: ['shop.EVT001'] }, materializes: [{ concept: 'shop.CN001', action: 'create' }], side_effects: { writes: [{ target: 'activity-log' }] } }, 'produces', 'covered'],
    ['no outcome', {}, 'produces', 'missing'],
    ['empty containers', { produces: {}, materializes: [], side_effects: { writes: [] } }, 'produces', 'missing'],
    ['produces mode only', { produces: { mode: 'all' } }, 'produces', 'missing'],
    ['empty reference list', { produces: { operations: [] } }, 'produces', 'missing'],
    ['blank references', { produces: { operations: [' '] }, materializes: [{ concept: ' ', action: 'update' }], side_effects: { writes: [{ target: ' ' }] } }, 'produces', 'missing'],
    ['state change without action', { materializes: [{ concept: 'shop.CN001' }] }, 'produces', 'missing'],
    ['write without target', { side_effects: { writes: [{}] } }, 'produces', 'missing'],
  ];

  for (const collectionForm of ['array', 'map']) {
    for (const [name, outcome, field, status] of cases) {
      test(`counts ${name} as ${status} in ${collectionForm} operations`, () => {
        const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-quality-outcome-'));
        try {
          const command = { id: 'shop.CMD001', kind: 'command', name: 'Change order', ...outcome };
          const event = { id: 'shop.EVT001', kind: 'event', materializes: [{ concept: 'shop.CN001', action: 'create' }] };
          const query = { id: 'shop.QRY001', kind: 'query' };
          const operations = collectionForm === 'array' ? [command, event, query] : { command, event, query };
          fs.writeFileSync(path.join(root, 'domain.yaml'), JSON.stringify({ schemaVersion: '2.8.0', operations }));
          const { observations, schemaVersion } = collectObservations(root);
          const { spec } = loadSpec();

          const result = evaluate({ observations, spec, schemaVersion });

          const metric = scoreOf(result, 'domain.command.produces');
          assert.equal(metric.total, 1, 'only commands enter the denominator, once per command');
          assert.equal(metric.covered, status === 'covered' ? 1 : 0);
          assert.equal(metric.missing, status === 'missing' ? 1 : 0);
          const observation = observations.find(item => item.metric === 'domain.command.produces');
          assert.equal(observation?.field, field, 'entity reports name the authored outcome field');
          assert.equal(metric.threshold, 0.5);
        } finally {
          fs.rmSync(root, { recursive: true, force: true });
        }
      });
    }
  }
});
