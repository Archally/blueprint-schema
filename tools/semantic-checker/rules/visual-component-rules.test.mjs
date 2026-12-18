import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';

const rulesDirectory = fileURLToPath(new URL('.', import.meta.url));
const repository = fileURLToPath(new URL('../../../..', import.meta.url));
const component = (id, name, fields = {}) => ({ id, name, kind: 'layout', ...fields });
const screen = (id, uses_components) => ({ id, name: id, uses_components });
const action = (id, screen, component) => ({ id, name: id, screen, component });
const ruleIds = new Set([
  'visual-component-depends-on-cycle',
  'action-component-not-on-screen',
  'root-component-uses-slice-component',
  'visual-component-unplaced',
  'visual-component-contains-and-depends',
  'visual-component-promotion-candidate',
]);

function fixtureDocuments({ withFindings }) {
  const productLayout = 'storefront.VCP007';
  const nested = 'orders.VCP001';
  const container = 'orders.VCP002';
  const dependency = 'orders.VCP003';
  const storefrontPlacement = withFindings ? productLayout : container;
  return {
    'blueprint.yaml': { name: 'Visual component checker fixture', schemaVersion: '2.8.128' },
    'interactions.yaml': {
      visual_components: [
        component(productLayout, 'Product layout', withFindings ? { contains: [container], depends_on: [container, dependency] } : {}),
        component('VCP010', 'First product panel', { depends_on: ['VCP011'] }),
        component('VCP011', 'Second product panel', withFindings ? { depends_on: ['VCP010'] } : {}),
        component('VCP012', 'Future product panel', { implementation: 'to-be' }),
        component('VCP013', 'Unplaced panel', withFindings ? {} : { implementation: 'to-be' }),
      ],
      screens: [screen('SCR001', ['VCP010', 'VCP011', container, productLayout])],
    },
    'orders/interactions.yaml': {
      visual_components: [
        component(nested, 'Nested list', { depends_on: [container, dependency] }),
        component(container, 'List container', { contains: [nested], depends_on: [dependency] }),
        component(dependency, 'Dependency panel', withFindings ? { depends_on: [nested, container] } : {}),
      ],
      screens: [screen('orders.SCR001', [container, dependency])],
    },
    'storefront/interactions.yaml': {
      screens: [
        screen('storefront.SCR001', [storefrontPlacement]),
        screen('storefront.SCR002', [storefrontPlacement]),
      ],
      actions: [
        action('storefront.UAC001', 'storefront.SCR001', nested),
        action('storefront.UAC002', 'storefront.SCR001', withFindings ? dependency : container),
      ],
    },
    'admin/interactions.yaml': {
      screens: [screen('admin.SCR001', withFindings ? [nested] : ['VCP010'])],
    },
  };
}

function registerFixture(testContext, options) {
  const scratch = mkdtempSync(join(tmpdir(), 'vcp-check-'));
  testContext.after(() => rmSync(scratch, { recursive: true, force: true }));
  const projects = join(scratch, 'projects');
  const spec = join(projects, 'vcp-fixture', '.blueprint', 'v2.8');
  const registry = join(scratch, 'blueprint-projects.json');
  for (const [file, contents] of Object.entries(fixtureDocuments(options))) {
    const path = join(spec, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify({ version: '1.0.0', ...contents }));
  }
  writeFileSync(registry, JSON.stringify({ projects: [{ id: 'vcp-fixture', path: spec }] }));
  return {
    spec,
    environment: {
      ...process.env,
      BLUEPRINT_PROJECTS_DIR: projects,
      BLUEPRINT_PROJECTS_CONFIG: registry,
      BLUEPRINT_EXTRA_ROOTS: '',
      BLUEPRINT_DATA_DIR: join(scratch, 'data'),
    },
  };
}

function runCheck(fixture, expectedExit = 0) {
  const result = spawnSync(process.execPath, ['bin/bp.mjs', 'check', 'vcp-fixture', '--json'], {
    cwd: repository,
    env: fixture.environment,
    encoding: 'utf8',
    timeout: 10000,
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  assert.equal(result.status, expectedExit, result.stderr || result.stdout.slice(0, 400));
  const report = JSON.parse(result.stdout);
  assert.equal(report.project, 'vcp-fixture');
  return report.issues.filter(issue => ruleIds.has(issue.ruleId));
}

test('registers five warning rules and one informational rule in the canonical pack', async () => {
  const rules = (await loadRules(rulesDirectory)).filter(rule => ruleIds.has(rule.id));
  assert.equal(rules.length, 6);
  for (const rule of rules) {
    assert.equal(rule.severity, rule.id === 'visual-component-promotion-candidate' ? 'info' : 'warn', rule.id);
  }
});

test('the dependency cycle rule leaves a singleton self-link to validation', async () => {
  const rules = await loadRules(join(rulesDirectory, 'visual-component-rules.yaml'));
  const cycleRules = rules.filter(rule => rule.id === 'visual-component-depends-on-cycle');
  const extensions = await loadExtensions(cycleRules);
  const model = {
    entities: [{ id: 'component-node', displayId: 'VCP001', type: 'VisualComponent', data: { id: 'VCP001' } }],
    relations: [{ source: 'component-node', target: 'component-node', type: 'visual_component_depends_on' }],
  };
  assert.deepEqual(runChecker(model, cycleRules, {}, extensions), []);
});

test('bp check reports typed graph advice, one finding per dependency SCC, and file-derived scope', testContext => {
  const issues = runCheck(registerFixture(testContext, { withFindings: true }));
  const expected = [
    ['visual-component-depends-on-cycle', 'warn', 'orders.VCP001'],
    ['visual-component-depends-on-cycle', 'warn', 'VCP010'],
    ['action-component-not-on-screen', 'warn', 'storefront.UAC002'],
    ['root-component-uses-slice-component', 'warn', 'storefront.VCP007'],
    ['visual-component-unplaced', 'warn', 'VCP013'],
    ['visual-component-contains-and-depends', 'warn', 'storefront.VCP007'],
    ['visual-component-promotion-candidate', 'info', 'orders.VCP001'],
  ];
  assert.deepEqual(issues.map(({ ruleId, severity, entityId }) => [ruleId, severity, entityId]).sort(), expected.sort());
  const byRule = ruleId => issues.find(issue => issue.ruleId === ruleId);
  assert.match(issues.find(issue => issue.entityId === 'orders.VCP001' && issue.severity === 'warn').message,
    /orders\.VCP001, orders\.VCP002, orders\.VCP003/);
  assert.match(byRule('action-component-not-on-screen').message, /orders\.VCP003.*storefront\.SCR001/);
  assert.equal(byRule('root-component-uses-slice-component').file, 'interactions.yaml');
  assert.match(byRule('root-component-uses-slice-component').message, /orders\.VCP002, orders\.VCP003/);
  assert.match(byRule('visual-component-contains-and-depends').message, /orders\.VCP002\.$/);
  assert.match(byRule('visual-component-promotion-candidate').message, /admin, storefront\.$/);
});

test('bp check accepts the control with nested placement and two outside screens in the same slice', testContext => {
  const issues = runCheck(registerFixture(testContext, { withFindings: false }));
  assert.deepEqual(issues, []);
});

test('bp check respects project lint overrides for component advice', testContext => {
  const fixture = registerFixture(testContext, { withFindings: true });
  writeFileSync(join(fixture.spec, '.blueprint-lint.yaml'), [
    'rules:',
    '  visual-component-depends-on-cycle: off',
    '  action-component-not-on-screen: error',
  ].join('\n'));
  const issues = runCheck(fixture, 2);
  assert.equal(issues.length, 5);
  assert.equal(issues.filter(issue => issue.ruleId === 'visual-component-depends-on-cycle').length, 0);
  assert.equal(issues.find(issue => issue.ruleId === 'action-component-not-on-screen')?.severity, 'error');
});
