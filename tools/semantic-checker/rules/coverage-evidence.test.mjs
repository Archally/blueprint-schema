import assert from 'node:assert/strict';
import test from 'node:test';
import { danglingEndpoints } from './dangling-relation-endpoint.mjs';
import { operationIsBound, payloadModelIsBound, ruleIsValidated } from './coverage-evidence.mjs';

const operation = { id: 'command', type: 'Operation' };
const context = { id: 'context', type: 'Context' };
const payload = { id: 'payload', type: 'Models', data: { purpose: 'command-payload' } };
const readModel = { id: 'read', type: 'Models', data: { purpose: 'read-model' } };
const example = { id: 'example', type: 'Example' };
const testCase = { id: 'test', type: 'TestCase' };
const transition = { id: 'transition', type: 'TransitionRule' };
const missing = { id: 'missing', type: 'Missing' };
const entities = [operation, context, payload, readModel, example, testCase, transition, missing];
const edge = (type, source, target) => ({ id: `${type}/${source}/${target}`, type, source_entity_id: source, target_entity_id: target });

test('real context binding and derived dangling endpoints differ from a visible Missing placeholder', () => {
  const clean = { entities, relations: [edge('handled_by', operation.id, context.id)] };
  assert.deepEqual(operationIsBound(clean, operation), { ok: true });
  const fault = { entities, relations: [edge('handled_by', operation.id, missing.id), edge('route', operation.id, 'absent')] };
  assert.deepEqual(operationIsBound(fault, operation), { ok: false });
  assert.deepEqual(danglingEndpoints(fault).map(({ relation }) => relation.id), ['route/command/absent']);
});

test('read-model response evidence does not satisfy command-payload coverage', () => {
  const clean = { entities, relations: [edge('payload_model', operation.id, payload.id), edge('response_model', operation.id, readModel.id)] };
  assert.deepEqual(payloadModelIsBound(clean, payload), { ok: true });
  assert.deepEqual(payloadModelIsBound(clean, readModel), { ok: true });
  const fault = { entities, relations: [edge('response_model', operation.id, payload.id)] };
  assert.deepEqual(payloadModelIsBound(fault, payload), { ok: false });
});

test('only an actual validating test satisfies rule coverage, including transitions', () => {
  const clean = { entities, relations: [edge('validates', testCase.id, transition.id)] };
  assert.deepEqual(ruleIsValidated(clean, transition), { ok: true });
  const fault = { entities, relations: [edge('validates', example.id, transition.id)] };
  assert.deepEqual(ruleIsValidated(fault, transition), { ok: false });
});
