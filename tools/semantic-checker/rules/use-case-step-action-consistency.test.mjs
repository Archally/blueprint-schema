import assert from 'node:assert/strict';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { semanticPackIdentity } from './semantic-delta.mjs';
import {
  activityOccurrenceCandidates, activityStepActionDisagrees, useCaseStepActionOperationDisagrees,
  useCaseStepActionScreenDisagrees, useCaseStepActionScreenMismatches,
} from './use-case-step-action-consistency.mjs';

const entity = (scope, type, id, data = {}) => ({
  id: `${scope}-${id}`, displayId: `${scope}.${id}`, type, fileOrigin: `${scope}/fixture.yaml`, data,
});
const entities = [
  entity('cart', 'Operation', 'CMD001', { _operation_key: 'submit' }),
  entity('cart', 'Operation', 'CMD002'),
  entity('cart', 'Screen', 'SCR001'),
  entity('cart', 'Screen', 'SCR002'),
  entity('cart', 'UIAction', 'UAC001', { screen: 'SCR001', triggers_operations: ['CMD001'] }),
  entity('orders', 'Operation', 'CMD001'),
  entity('orders', 'Screen', 'SCR001'),
  entity('orders', 'UIAction', 'UAC001', { screen: 'SCR001', triggers_operations: ['CMD001'] }),
];
const flow = { step: 7, condition: 'Cart has changed', operation: 'CMD002', screen: 'SCR002', ui_action: 'UAC001' };

for (const field of ['main_scenario', 'alternative_flows', 'extensions']) {
  test(`${field} compares separately resolved operations and screens`, () => {
    const subject = entity('cart', 'UseCase', 'UC001', { [field]: [flow] });
    const model = { entities: [...entities].reverse().concat(subject) };
    const operation = useCaseStepActionOperationDisagrees(model, subject);
    const screen = useCaseStepActionScreenDisagrees(model, subject);
    assert.equal(operation.ok, false);
    assert.equal(operation.context.action_operations, 'cart.CMD001');
    assert.equal(operation.context.step_operation, 'cart.CMD002');
    assert.equal(screen.ok, false);
    assert.equal(screen.context.action_screen, 'cart.SCR001');
    assert.equal(screen.context.step_screen, 'cart.SCR002');
    assert.equal(operation.context.step, field === 'main_scenario' ? '7' : `${field}[1] (anchor 7)`);
  });

  test(`${field} accepts keyed agreement and missing optional facts`, () => {
    const subject = entity('cart', 'UseCase', 'UC001', {
      [field]: [{ ...flow, operation: 'cart:submit', screen: 'cart.SCR001' }, { ui_action: 'UAC001' }],
    });
    const model = { entities: [...entities, subject] };
    assert.deepEqual(useCaseStepActionOperationDisagrees(model, subject), { ok: true });
    assert.deepEqual(useCaseStepActionScreenDisagrees(model, subject), { ok: true });
  });
}

test('process consistency reports the source occurrence and resolves local operation and UI in the owning scope', () => {
  const subject = entity('cart', 'Process', 'PRC001', {
    activities: [{ id: 'PA001', steps: [
      { id: 'PAS001', operation_ref: 'cart:submit', ui_action: 'UAC001' },
      { id: 'PAS002', operation_ref: 'CMD002', ui_action: 'UAC001', screen: 'SCR002' },
    ] }],
  });
  const result = activityStepActionDisagrees({ entities: [...entities].reverse().concat(subject) }, subject);
  assert.equal(result.ok, false);
  assert.doesNotMatch(result.context.disagreements, /PAS001/);
  assert.match(result.context.disagreements, /PA001 \/ PAS002.*cart.CMD002.*cart.CMD001/);
  assert.match(result.context.disagreements, /PA001 \/ PAS002.*cart.SCR002.*cart.SCR001/);
});

test('the packaged rule finds the same shipped, zero-build helper', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'activity-occurrence-rule-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const rule = 'use-case-step-action-consistency.mjs';
  const ruleDir = join(directory, 'tools', 'semantic-checker', 'rules');
  const helperDir = join(directory, 'tools', 'semantic-checker', 'validator', 'core');
  mkdirSync(ruleDir, { recursive: true });
  mkdirSync(helperDir, { recursive: true });
  cpSync(new URL(rule, import.meta.url), join(ruleDir, rule));
  const sourcesModule = 'activity-occurrence-sources.mjs';
  cpSync(new URL(sourcesModule, import.meta.url), join(ruleDir, sourcesModule));
  for (const helper of ['activity-occurrences.mjs', 'ref-resolve.mjs', 'operation-keys.mjs']) {
    cpSync(new URL(`../validator/core/${helper}`, import.meta.url), join(helperDir, helper));
  }
  const packaged = await import(pathToFileURL(join(ruleDir, rule)).href);
  assert.deepEqual(packaged.activityOccurrenceCandidates({ entities }), activityOccurrenceCandidates({ entities }));
  for (const helper of ['activity-occurrences.mjs', 'ref-resolve.mjs']) {
    const oldIdentity = semanticPackIdentity(ruleDir);
    appendFileSync(join(helperDir, helper), '\n// Changed dependency bytes.\n');
    assert.notEqual(semanticPackIdentity(ruleDir), oldIdentity);
  }
});

for (const field of ['alternative_flows', 'extensions']) {
  test(`${field} identifies the conflicting nested screen by its occurrence path`, () => {
    const subject = screen => entity('cart', 'UseCase', 'UC001', {
      [field]: [{ step: 7, steps: [{ screen: 'SCR001', ui_action: 'UAC001' }, { screen, ui_action: 'UAC001' }] }],
    });
    const check = (screen, verdict) => {
      const useCase = subject(screen);
      return verdict({ entities: [...entities, useCase] }, useCase);
    };
    assert.deepEqual(check('SCR001', useCaseStepActionScreenMismatches), []);
    assert.deepEqual(check('SCR002', useCaseStepActionScreenMismatches), [{
      field, index: 0, path: [field, 0, 'steps', 1], step: `${field}[1].steps[2] (anchor 7)`,
      action: 'cart.UAC001', action_screen: 'cart.SCR001', step_screen: 'cart.SCR002',
    }]);
    assert.equal(check('SCR002', useCaseStepActionScreenDisagrees).ok, false);
  });
}
