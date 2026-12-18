// Firing and clean fixtures for work-item-delivers-closed-migration and
// work-item-migration-state-disagrees, plus schema, cross-reference and checker integration tests.
//
//   node --test schemas/blueprint/.shared/semantic-rules/work-item-migration.test.mjs

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { stringify } from 'yaml';
import {
  workItemDeliversClosedMigration,
  workItemMigrationStateDisagrees,
  migrationDeliveringTeamNotExecuting,
} from './work-item-migration.mjs';
import { loadSchemaRegistry, makeAjv, SCHEMA_BASE_URI } from '../validator/core/schema-registry.mjs';
import { validateModelTexts } from '../validator/core/validate.mjs';

const { registry } = loadSchemaRegistry(fileURLToPath(new URL('../../v2.8/', import.meta.url)));
const ajv = makeAjv(registry);
const validateRoadmap = ajv.getSchema(SCHEMA_BASE_URI + 'governance/roadmap.schema.yaml');

const roadmapOf = (workItems, extraMilestone = {}) => ({
  version: '1.0.0',
  milestones: [{ id: 'MS001', name: 'Release 1', target_date: '2026-12-01', ...extraMilestone }],
  work_items: workItems,
});

const migrationDoc = (id, status = 'pending', extra = {}) => ({
  migration: {
    id,
    name: `change-${id.toLowerCase()}`,
    date: '2026-11-25',
    status,
    description: `Migration ${id}.`,
    ...extra,
  },
  changes: {
    entities: [
      {
        kind: 'modify',
        entity_type: 'concept',
        target: 'CN001',
        before: { id: 'CN001' },
        after: { id: 'CN001' },
      },
    ],
  },
});

const registerDoc = (entries) => ({
  migrations: entries.map((entry) => ({
    name: `Register ${entry.id}`,
    changes: [{ type: 'add', description: 'Prose change.' }],
    ...entry,
  })),
});

describe('roadmap.schema.yaml delivers_migrations validation', () => {
  test('accepts omitted, empty, single, multiple and scoped migration refs on work items', () => {
    for (const refs of [undefined, [], ['MIG020'], ['MIG020', 'billing.MIG004']]) {
      const workItem = {
        id: 'WI001',
        kind: 'subscope',
        name: 'Publish API',
        ...(refs === undefined ? {} : { delivers_migrations: refs }),
      };
      assert.equal(validateRoadmap(roadmapOf([workItem])), true, JSON.stringify(validateRoadmap.errors));
    }
  });

  test('rejects duplicate migration refs, non-migration refs and change stream refs', () => {
    const duplicate = roadmapOf([
      { id: 'WI001', kind: 'subscope', name: 'Dup', delivers_migrations: ['MIG020', 'MIG020'] },
    ]);
    assert.equal(validateRoadmap(duplicate), false);
    assert.ok(validateRoadmap.errors.some((error) => error.keyword === 'uniqueItems'));

    for (const badRef of ['CS001', 'DC001', 'WI002']) {
      const invalid = roadmapOf([
        { id: 'WI001', kind: 'subscope', name: 'Bad', delivers_migrations: [badRef] },
      ]);
      assert.equal(validateRoadmap(invalid), false);
      assert.ok(validateRoadmap.errors.some((error) => error.keyword === 'pattern'));
    }
  });

  test('rejects delivers_migrations on a milestone', () => {
    const invalid = roadmapOf([], { delivers_migrations: ['MIG020'] });
    assert.equal(validateRoadmap(invalid), false);
    assert.ok(validateRoadmap.errors.some((error) => error.keyword === 'additionalProperties'));
  });
});

describe('cross-reference walk for delivers_migrations', () => {
  const validate = (workItems) => validateModelTexts({
    model: '/synthetic',
    registry,
    compat: false,
    files: [
      {
        relFile: 'blueprint.yaml',
        text: stringify({
          version: '1.0.0',
          name: 'Generic shop',
          change_streams: [{ id: 'CS001', name: 'Billing split' }],
        }),
      },
      {
        relFile: '.migrations/001-api.migration.yaml',
        text: stringify(migrationDoc('MIG001', 'pending', { change_stream_ref: 'CS001' })),
      },
      {
        relFile: 'migrations.yaml',
        text: stringify(registerDoc([{ id: 'MIG002', status: 'completed', change_stream_ref: 'CS001' }])),
      },
      {
        relFile: 'roadmap.yaml',
        text: stringify(roadmapOf(workItems)),
      },
    ],
  });

  test('accepts declared document and register migrations on top-level and child work items', () => {
    const result = validate([
      {
        id: 'WI001',
        kind: 'epic',
        name: 'Billing split',
        children: [
          { id: 'WI002', kind: 'subscope', name: 'API', delivers_migrations: ['MIG001'] },
          { id: 'WI003', kind: 'subscope', name: 'History', delivers_migrations: ['MIG002'] },
        ],
      },
    ]);
    assert.deepEqual(result.schemaErrors, []);
    assert.deepEqual(result.crossErrors, []);
  });

  test('reports a dangling migration id on a work item and on a nested child work item', () => {
    const topLevel = validate([
      { id: 'WI001', kind: 'task', name: 'Dangling', delivers_migrations: ['MIG099'] },
    ]);
    assert.deepEqual(topLevel.schemaErrors, []);
    assert.equal(topLevel.crossErrors.length, 1);
    assert.match(topLevel.crossErrors[0], /Missing reference 'MIG099' at roadmap\.yaml\.work_items\.\[0\]\.delivers_migrations\[0\]/);

    const nested = validate([
      {
        id: 'WI001',
        kind: 'epic',
        name: 'Parent',
        children: [
          { id: 'WI002', kind: 'subscope', name: 'Child', delivers_migrations: ['MIG001', 'MIG088'] },
        ],
      },
    ]);
    assert.deepEqual(nested.schemaErrors, []);
    assert.equal(nested.crossErrors.length, 1);
    assert.match(nested.crossErrors[0], /Missing reference 'MIG088' at roadmap\.yaml\.work_items\.\[0\]\.children\.\[0\]\.delivers_migrations\[1\]/);
  });
});

const wi = (id, status) => ({ id, displayId: id, type: 'WorkItem', data: { id, ...(status === undefined ? {} : { status }) } });
const mig = (id, status) => ({ id, displayId: id, type: 'Migration', data: { id, ...(status === undefined ? {} : { status }) } });
const edge = (source, target) => ({ source, target, type: 'work_item_delivers_migration' });

describe('work-item-delivers-closed-migration', () => {
  test('warns when a non-cancelled work item names a cancelled or rolled-back migration', () => {
    const subject = wi('WI001', 'planned');
    const entities = [subject, mig('MIG001', 'cancelled'), mig('MIG002', 'rolled-back'), mig('MIG003', 'pending')];
    const relations = [edge('WI001', 'MIG001'), edge('WI001', 'MIG002'), edge('WI001', 'MIG003')];
    const result = workItemDeliversClosedMigration({ entities, relations }, subject);
    assert.equal(result.ok, false);
    assert.equal(result.context.count, '2');
    assert.equal(result.context.migrations, 'MIG001 (cancelled), MIG002 (rolled-back)');
  });

  test('warns when work item status is omitted and names a rolled-back migration', () => {
    const subject = wi('WI001', undefined);
    const entities = [subject, mig('MIG001', 'rolled-back')];
    const result = workItemDeliversClosedMigration({ entities, relations: [edge('WI001', 'MIG001')] }, subject);
    assert.equal(result.ok, false);
    assert.equal(result.context.count, '1');
  });

  test('is clean when the work item is cancelled, when migrations are open/done, or for placeholders', () => {
    const cancelledWi = wi('WI001', 'cancelled');
    assert.deepEqual(
      workItemDeliversClosedMigration(
        { entities: [cancelledWi, mig('MIG001', 'rolled-back')], relations: [edge('WI001', 'MIG001')] },
        cancelledWi
      ),
      { ok: true }
    );

    const activeWi = wi('WI002', 'in-progress');
    const missing = { id: 'missing-MIG099', displayId: 'MIG099', type: 'Missing' };
    assert.deepEqual(
      workItemDeliversClosedMigration(
        {
          entities: [activeWi, mig('MIG002', 'pending'), mig('MIG003', 'applied'), missing],
          relations: [edge('WI002', 'MIG002'), edge('WI002', 'MIG003'), edge('WI002', 'missing-MIG099')],
        },
        activeWi
      ),
      { ok: true }
    );
  });
});

describe('work-item-migration-state-disagrees', () => {
  test('case 1: warns when migration is applied or completed while a work item is planned', () => {
    for (const migrationStatus of ['applied', 'completed']) {
      const subject = mig('MIG001', migrationStatus);
      const entities = [subject, wi('WI001', 'achieved'), wi('WI002', 'planned')];
      const relations = [edge('WI001', 'MIG001'), edge('WI002', 'MIG001')];
      const result = workItemMigrationStateDisagrees({ entities, relations }, subject);
      assert.equal(result.ok, false);
      assert.match(result.context.finding, new RegExp(`is ${migrationStatus}.*WI002`));
    }
  });

  test('case 1: is clean when applied/completed migration has achieved or in-progress work items', () => {
    const subject = mig('MIG001', 'applied');
    const entities = [subject, wi('WI001', 'achieved'), wi('WI002', 'in-progress')];
    const relations = [edge('WI001', 'MIG001'), edge('WI002', 'MIG001')];
    assert.deepEqual(workItemMigrationStateDisagrees({ entities, relations }, subject), { ok: true });
  });

  test('case 2: warns when migration is draft, pending or planned and every active work item is achieved', () => {
    for (const migrationStatus of ['draft', 'pending', 'planned']) {
      const subject = mig('MIG001', migrationStatus);
      const entities = [subject, wi('WI001', 'achieved'), wi('WI002', 'cancelled')];
      const relations = [edge('WI001', 'MIG001'), edge('WI002', 'MIG001')];
      const result = workItemMigrationStateDisagrees({ entities, relations }, subject);
      assert.equal(result.ok, false);
      assert.match(result.context.finding, new RegExp(`is still ${migrationStatus}.*WI001`));
    }
  });

  test('case 2: is clean when migration has no work items, only cancelled work items, or an unachieved work item', () => {
    const subject = mig('MIG001', 'pending');
    assert.deepEqual(workItemMigrationStateDisagrees({ entities: [subject], relations: [] }, subject), { ok: true });

    const onlyCancelled = wi('WI001', 'cancelled');
    assert.deepEqual(
      workItemMigrationStateDisagrees({ entities: [subject, onlyCancelled], relations: [edge('WI001', 'MIG001')] }, subject),
      { ok: true }
    );

    const mixed = [subject, wi('WI001', 'achieved'), wi('WI002', 'in-progress')];
    assert.deepEqual(
      workItemMigrationStateDisagrees(
        { entities: mixed, relations: [edge('WI001', 'MIG001'), edge('WI002', 'MIG001')] },
        subject
      ),
      { ok: true }
    );
  });
});

test('semantic checker end-to-end fires both rules on built models and stays silent when aligned', async () => {
  const { loadRules, loadExtensions, runChecker } = await import('@archally/semantic-checker');
  const { buildBlueprintModel } = await import('@blueprint-viewer/core');
  const { loadFromMap } = await import('@blueprint-viewer/core/browser');
  const { toCheckableModel } = await import('@archally/cli-shared');

  const closedRules = await loadRules(fileURLToPath(new URL('./work-item-delivers-closed-migration.yaml', import.meta.url)));
  const stateRules = await loadRules(fileURLToPath(new URL('./work-item-migration-state-disagrees.yaml', import.meta.url)));
  const rules = [...closedRules, ...stateRules];
  const extensions = await loadExtensions(rules);

  const evaluate = (workItems) => {
    const files = new Map([
      ['blueprint.yaml', stringify({ version: '1.0.0', name: 'Generic shop' })],
      ['.migrations/001-applied.migration.yaml', stringify(migrationDoc('MIG001', 'applied'))],
      ['.migrations/002-pending.migration.yaml', stringify(migrationDoc('MIG002', 'pending'))],
      ['.migrations/003-rolled-back.migration.yaml', stringify(migrationDoc('MIG003', 'rolled-back'))],
      ['migrations.yaml', stringify(registerDoc([{ id: 'MIG004', status: 'cancelled' }]))],
      ['roadmap.yaml', stringify(roadmapOf(workItems))],
    ]);
    return runChecker(toCheckableModel(buildBlueprintModel(loadFromMap(files).documentsByType)), rules, {}, extensions);
  };

  const issues = evaluate([
    {
      id: 'WI001',
      kind: 'epic',
      name: 'Stream work',
      children: [
        { id: 'WI002', kind: 'subscope', name: 'Still planned', status: 'planned', delivers_migrations: ['MIG001'] },
        { id: 'WI003', kind: 'subscope', name: 'Done too soon', status: 'achieved', delivers_migrations: ['MIG002'] },
        { id: 'WI004', kind: 'subscope', name: 'Points at closed', status: 'planned', delivers_migrations: ['MIG003', 'MIG004'] },
      ],
    },
  ]);

  const byRule = new Map();
  for (const issue of issues) {
    const list = byRule.get(issue.ruleId) ?? [];
    list.push(issue);
    byRule.set(issue.ruleId, list);
  }
  assert.equal(issues.length, 3);
  assert.ok(issues.every((issue) => issue.severity === 'warn'));
  assert.equal(byRule.get('work-item-delivers-closed-migration')?.length, 1);
  assert.equal(byRule.get('work-item-migration-state-disagrees')?.length, 2);

  const aligned = evaluate([
    { id: 'WI002', kind: 'subscope', name: 'Done', status: 'achieved', delivers_migrations: ['MIG001'] },
    { id: 'WI003', kind: 'subscope', name: 'In flight', status: 'in-progress', delivers_migrations: ['MIG002'] },
    { id: 'WI004', kind: 'subscope', name: 'Dropped', status: 'cancelled', delivers_migrations: ['MIG003', 'MIG004'] },
  ]);
  assert.deepEqual(aligned, []);
});

describe('migration-delivering-team-not-executing', () => {
  const team = (id) => ({ id: `org-${id}`, displayId: id, type: 'Team', data: { id } });
  const workItem = { id: 'roadmap-WI001', displayId: 'WI001', type: 'WorkItem', data: { id: 'WI001' } };
  const migrationEntity = (data = {}) => ({ id: 'mig-MIG010', displayId: 'MIG010', type: 'Migration', data: { id: 'MIG010', ...data } });
  const edge = (type, source, target) => ({ type, source, target });
  const modelOf = (migration, relations) => ({
    entities: [workItem, migration, team('TM001'), team('TM002'), team('TM003')],
    relations: [edge('work_item_delivers_migration', 'roadmap-WI001', 'mig-MIG010'), ...relations],
  });

  test('fires when the work item team neither owns nor executes the migration', () => {
    const migration = migrationEntity({ owned_by: { team: 'TM001' }, executed_by: [{ team: 'TM002' }] });
    const result = migrationDeliveringTeamNotExecuting(modelOf(migration, [
      edge('owned_by', 'roadmap-WI001', 'org-TM003'),
      edge('owned_by', 'mig-MIG010', 'org-TM001'),
      edge('migration_executed_by', 'mig-MIG010', 'org-TM002'),
    ]), workItem);
    assert.equal(result.ok, false);
    assert.equal(result.context.team, 'TM003');
    assert.equal(result.context.migrations, 'MIG010');
  });

  test('is clean when the work item team is the accountable team or an executing team', () => {
    const migration = migrationEntity({ owned_by: { team: 'TM001' }, executed_by: [{ team: 'TM002' }] });
    const base = [edge('owned_by', 'mig-MIG010', 'org-TM001'), edge('migration_executed_by', 'mig-MIG010', 'org-TM002')];
    assert.deepEqual(migrationDeliveringTeamNotExecuting(modelOf(migration, [...base, edge('owned_by', 'roadmap-WI001', 'org-TM001')]), workItem), { ok: true });
    assert.deepEqual(migrationDeliveringTeamNotExecuting(modelOf(migration, [...base, edge('owned_by', 'roadmap-WI001', 'org-TM002')]), workItem), { ok: true });
  });

  test('does not report where team membership cannot be determined', () => {
    const named = migrationEntity({ owned_by: { name: 'The order team' } });
    assert.deepEqual(migrationDeliveringTeamNotExecuting(modelOf(named, [edge('owned_by', 'roadmap-WI001', 'org-TM003')]), workItem), { ok: true });
    const unresolved = migrationEntity({ owned_by: { team: 'TM001' }, executed_by: [{ team: 'TM009' }] });
    assert.deepEqual(migrationDeliveringTeamNotExecuting(modelOf(unresolved, [
      edge('owned_by', 'roadmap-WI001', 'org-TM003'),
      edge('owned_by', 'mig-MIG010', 'org-TM001'),
    ]), workItem), { ok: true });
    const unowned = migrationEntity({ owned_by: { team: 'TM001' } });
    assert.deepEqual(migrationDeliveringTeamNotExecuting(modelOf(unowned, [edge('owned_by', 'mig-MIG010', 'org-TM001')]), workItem), { ok: true });
  });
});
