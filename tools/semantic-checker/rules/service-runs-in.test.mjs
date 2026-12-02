// @ts-check
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRules, loadExtensions, runChecker } from '@archally/semantic-checker';

const rulesDir = dirname(fileURLToPath(import.meta.url));
const RULE_IDS = new Set(['service-runs-in-invalid', 'service-library-runs-in', 'resource-container-invalid']);

function makeModel(services, extraEntities = [], relations = []) {
  const entities = [
    ...services.map((svc) => ({
      id: `svc:${svc.id}`,
      displayId: svc.name ?? svc.id,
      type: 'Service',
      fileOrigin: 'shop/arch.yaml',
      data: { ...svc },
    })),
    ...extraEntities,
  ];
  return { entities, relations };
}

function partyEntity(id, kind) {
  return {
    id: `prt:${id}`,
    displayId: id,
    type: 'Party',
    fileOrigin: 'shop/arch.yaml',
    data: kind ? { id, name: id, kind } : { id, name: id },
  };
}

function contextEntity(id, name = id) {
  return {
    id: `bc:${id}`,
    displayId: name,
    type: 'Context',
    fileOrigin: 'shop/arch.yaml',
    data: { id, name, kind: 'support' },
  };
}

function resourceEntity(res) {
  return {
    id: `ir:${res.id}`,
    displayId: res.id,
    type: 'InfraResource',
    fileOrigin: 'shop/infrastructure.yaml',
    data: { ...res },
  };
}

async function check(model) {
  const rules = (await loadRules(rulesDir)).filter((rule) => RULE_IDS.has(rule.id));
  return runChecker(model, rules, {}, await loadExtensions(rules));
}

describe('runtime container and served-context semantic rules', () => {
  test('registers service-runs-in-invalid (error), service-library-runs-in (warn), and resource-container-invalid (error)', async () => {
    const rules = (await loadRules(rulesDir)).filter((rule) => RULE_IDS.has(rule.id));
    const byId = new Map(rules.map((r) => [r.id, r.severity]));
    assert.equal(byId.get('service-runs-in-invalid'), 'error');
    assert.equal(byId.get('service-library-runs-in'), 'warn');
    assert.equal(byId.get('resource-container-invalid'), 'error');
  });

  test('passes for valid multi-host modules, standalone services, legacy admin serving contexts, databases and brokers', async () => {
    const model = makeModel(
      [
        { id: 'SVC101', name: 'Main Web', kind: 'webapp', system_ref: 'PRT001', standalone_runtime: true },
        { id: 'SVC102', name: 'Main API', kind: 'api', system_ref: 'PRT001', standalone_runtime: true },
        { id: 'SVC103', name: 'Main Jobs', kind: 'worker', system_ref: 'PRT001', standalone_runtime: true },
        { id: 'SVC105', name: 'Legacy Admin', kind: 'webapp', system_ref: 'PRT001', standalone_runtime: true, serves_context_refs: ['BC102'] },
        { id: 'SVC110', name: 'Shared Logic', kind: 'service', system_ref: 'PRT001', runs_in: ['SVC101', 'SVC102', 'SVC103'] },
        { id: 'SVC120', name: 'Doc Lib', kind: 'library', system_ref: 'PRT001' },
      ],
      [
        partyEntity('PRT001', 'system'),
        contextEntity('BC102', 'Access Review'),
        contextEntity('BC103', 'Staff Records'),
        resourceEntity({ id: 'IR201', name: 'Staff DB', kind: 'database', system_ref: 'PRT001', serves_context_refs: ['BC103'] }),
        resourceEntity({ id: 'IR202', name: 'Broker', kind: 'broker', system_ref: 'PRT001' }),
      ],
    );
    assert.deepEqual(await check(model), []);
  });

  test('emits warn-severity advisory for legacy scalar runs_in on kind: library', async () => {
    const model = makeModel([
      { id: 'SVC101', kind: 'webapp', system_ref: 'PRT001' },
      { id: 'SVC120', kind: 'library', system_ref: 'PRT001', runs_in: 'SVC101' },
    ]);
    const issues = await check(model);
    assert.equal(issues.length, 1);
    assert.equal(issues[0].ruleId, 'service-library-runs-in');
    assert.equal(issues[0].severity, 'warn');
  });

  test('reports errors for invalid service and resource mutations', async () => {
    const cases = [
      ['empty runs_in', makeModel([{ id: 'SVC002', kind: 'service', runs_in: [] }]), /empty runs_in/],
      ['duplicate hosts', makeModel([{ id: 'SVC001', kind: 'webapp' }, { id: 'SVC002', kind: 'service', runs_in: ['SVC001', 'SVC001'] }]), /duplicate host/],
      ['self-link in array', makeModel([{ id: 'SVC001', kind: 'webapp', runs_in: ['SVC001'] }]), /targeting itself/],
      ['library host', makeModel([{ id: 'SVC001', kind: 'library' }, { id: 'SVC002', kind: 'service', runs_in: ['SVC001'] }]), /host kind must be one of/],
      ['library array runs_in', makeModel([{ id: 'SVC001', kind: 'webapp' }, { id: 'SVC002', kind: 'library', runs_in: ['SVC001'] }]), /may not declare an array runs_in/],
      ['standalone with runs_in', makeModel([{ id: 'SVC001', kind: 'webapp' }, { id: 'SVC002', kind: 'service', runs_in: 'SVC001', standalone_runtime: true }]), /both standalone_runtime and runs_in/],
      ['standalone on library', makeModel([{ id: 'SVC001', kind: 'library', standalone_runtime: true }]), /may not declare standalone_runtime/],
      ['chain', makeModel([
        { id: 'SVC001', kind: 'webapp' },
        { id: 'SVC002', kind: 'service', runs_in: ['SVC001'] },
        { id: 'SVC003', kind: 'service', runs_in: ['SVC002'] },
      ]), /only direct hosting is allowed/],
      ['cycle', makeModel([
        { id: 'SVC001', kind: 'service', runs_in: ['SVC002'] },
        { id: 'SVC002', kind: 'service', runs_in: ['SVC001'] },
      ]), /Service runs_in cycle/],
      ['servers collision', makeModel([
        { id: 'SVC001', kind: 'webapp' },
        { id: 'SVC002', kind: 'service', runs_in: ['SVC001'], servers: [] },
      ]), /both runs_in and servers/],
      ['conflicting systems', makeModel([
        { id: 'SVC001', kind: 'webapp', system_ref: 'PRT001' },
        { id: 'SVC002', kind: 'service', system_ref: 'PRT002', runs_in: ['SVC001'] },
      ]), /same system/],
      ['unresolved service serves_context_refs', makeModel([
        { id: 'SVC105', kind: 'webapp', standalone_runtime: true, serves_context_refs: ['BC999'] },
      ]), /does not exist/],
      ['serves_context_refs without standalone or incoming host', makeModel(
        [{ id: 'SVC105', kind: 'webapp', serves_context_refs: ['BC102'] }],
        [contextEntity('BC102')],
      ), /neither declares standalone_runtime: true nor hosts another service/],
      ['resource system_ref to organization party', makeModel(
        [],
        [
          partyEntity('PRT002', 'organization'),
          resourceEntity({ id: 'IR201', kind: 'database', system_ref: 'PRT002' }),
        ],
      ), /whose party kind is 'organization'/],
      ['resource system_ref unresolved', makeModel(
        [],
        [resourceEntity({ id: 'IR201', kind: 'database', system_ref: 'PRT999' })],
      ), /does not exist/],
      ['resource serves_context_refs unresolved', makeModel(
        [],
        [
          partyEntity('PRT001', 'system'),
          resourceEntity({ id: 'IR201', kind: 'database', system_ref: 'PRT001', serves_context_refs: ['BC999'] }),
        ],
      ), /does not exist/],
      ['resource serves_context_refs without system_ref', makeModel(
        [],
        [
          contextEntity('BC103'),
          resourceEntity({ id: 'IR201', kind: 'database', serves_context_refs: ['BC103'] }),
        ],
      ), /without system_ref/],
      ['resource system_ref on database-server', makeModel(
        [],
        [
          partyEntity('PRT001', 'system'),
          resourceEntity({ id: 'IR211', kind: 'database-server', system_ref: 'PRT001' }),
        ],
      ), /kind database or broker/],
    ];

    for (const [label, model, pattern] of cases) {
      const issues = await check(model);
      assert.ok(issues.length >= 1, `${label}: expected at least 1 issue`);
      assert.ok(issues.some((issue) => issue.severity === 'error' && pattern.test(issue.message)), `${label}: ${JSON.stringify(issues)}`);
    }
  });
});
