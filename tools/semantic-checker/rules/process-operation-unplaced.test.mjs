import assert from 'node:assert/strict';
import test from 'node:test';
import { processOperationParticipation, processOperationUnplaced } from './process-operation-unplaced.mjs';

const operation = (id, kind, fields = {}) => ({
  id, displayId: `orders.${id}`, type: 'Operation', fileOrigin: 'orders/domain.yaml', data: { id, kind, ...fields },
});
const submit = operation('CMD001', 'command', { _operation_key: 'submit' });
const accepted = operation('EVT001', 'event');
const published = operation('EVT002', 'event', { _event_reach: 'published' });
const receipt = operation('DOC001', 'document');
const contract = { id: 'contract', type: 'Contract' };
const edge = (type, source, target) => ({ type, source_entity_id: source, target_entity_id: target });
const model = {
  entities: [submit, accepted, published, receipt, contract],
  relations: [accepted, published, receipt].map((target) => edge('produces', submit.id, target.id))
    .concat(edge('contract_writes', contract.id, receipt.id)),
};
const process = (data) => ({ id: 'process', type: 'Process', fileOrigin: 'orders/story.yaml', data });
const start = { id: 'PA001', entry_operation: 'orders:submit' };
const result = { id: 'PA002', steps: [{ operation_ref: 'orders.EVT001' }] };
const lane = { actor: 'ACT001', activities: ['PA001', 'PA002'] };

test('only the unplaced local outcome needs an activity', () => {
  const clean = process({ activities: [start, result], lanes: [lane] });
  assert.deepEqual(processOperationUnplaced(model, clean), { ok: true });
  const fault = process({ activities: [start], lanes: [lane] });
  const { outside, withoutLane } = processOperationParticipation(model, fault);
  assert.deepEqual(outside.map(({ id }) => id), [accepted.id]);
  assert.deepEqual(withoutLane, []);
});

test('an activity or direct operation assignment can place a held operation in a lane', () => {
  const clean = process({ activities: [start, result], lanes: [{ actor: 'ACT001', activities: ['PA001'], operations: ['EVT001'] }] });
  assert.deepEqual(processOperationUnplaced(model, clean), { ok: true });
  const fault = process({ activities: [start, result], lanes: [{ actor: 'ACT001', activities: ['PA001'] }] });
  const { outside, withoutLane } = processOperationParticipation(model, fault);
  assert.deepEqual(outside, []);
  assert.deepEqual(withoutLane.map(({ id, path }) => [id, path]), [[accepted.id, 'activities[1].steps[0].operation_ref']]);
  assert.deepEqual(processOperationUnplaced(model, process({ activities: [start, result] })), { ok: true });
});
