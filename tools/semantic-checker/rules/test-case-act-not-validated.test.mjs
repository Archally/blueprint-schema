import assert from 'node:assert/strict';
import test from 'node:test';
import { testOwnedCoverage } from './coverage-evidence.mjs';
import { testCaseActNotValidated } from './test-case-act-not-validated.mjs';

const subject = {
  id: 'test',
  type: 'TestCase',
  data: { id: 'shop.TC001', name: 'Place an order', when: { operation: 'shop:placeOrder' } },
};
const operation = { id: 'operation', type: 'Operation' };
const useCase = { id: 'use-case', type: 'UseCase' };
const entities = [subject, operation, useCase];
const relations = [
  { type: 'test_case_act', source: subject.id, target: operation.id },
  { type: 'example_validates', source: operation.id, target: subject.id },
  { type: 'validated-by', source: subject.id, target: useCase.id, predicate: 'use_case' },
];

test('the act warning follows the shared test-owned pair for the invoked operation', () => {
  const exampleOnly = { entities, relations };
  const uncovered = testOwnedCoverage(exampleOnly);
  assert.equal(uncovered.testsByTarget.get(operation.id)?.size ?? 0, 0);
  assert.equal(uncovered.targetsByTest.get(subject.id)?.has(useCase.id), true);
  assert.deepEqual(testCaseActNotValidated(exampleOnly, subject), {
    ok: false,
    context: { subject: 'shop.TC001', subject_name: 'Place an order', operation: 'shop:placeOrder' },
  });

  const testOwned = {
    entities,
    relations: [
      ...relations,
      { type: 'validated-by', source: subject.id, target: operation.id, predicate: 'operation' },
    ],
  };
  const covered = testOwnedCoverage(testOwned);
  assert.equal(covered.testsByTarget.get(operation.id)?.size, 1);
  assert.deepEqual(testCaseActNotValidated(testOwned, subject), {
    ok: covered.targetsByTest.get(subject.id)?.has(operation.id),
  });
});

test('a resolved builder pair and the act agree without a predicate label', () => {
  const model = {
    entities,
    relations: [
      ...relations,
      { type: 'validates', source_entity_id: subject.id, target_entity_id: operation.id },
    ],
  };
  const { targetsByTest } = testOwnedCoverage(model);
  assert.equal(targetsByTest.get(subject.id)?.has(operation.id), true);
  assert.deepEqual(testCaseActNotValidated(model, subject), { ok: true });
});
