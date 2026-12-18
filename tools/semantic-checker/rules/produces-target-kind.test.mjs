import assert from 'node:assert/strict';
import test from 'node:test';
import { producesTargetKind } from './produces-target-kind.mjs';

const operation = (id, kind, displayId = id) => ({ id, displayId, type: 'Operation', data: { kind } });
const command = operation('submit', 'command');
const event = operation('accepted', 'event');
const document = operation('receipt', 'document');
const query = operation('lookup', 'query', 'orders.QRY001');
const missing = { id: 'missing', type: 'Missing' };
const entities = [command, event, document, query, missing];
const relation = (target) => ({ type: 'produces', source_entity_id: command.id, target_entity_id: target.id });

test('a command may produce events, documents or unresolved references', () => {
  const model = { entities, relations: [event, document, missing].map(relation) };
  assert.deepEqual(producesTargetKind(model, command), { ok: true });
});

test('a resolved query is an unexpected command outcome even when keyed', () => {
  const authored = { ...command, data: { ...command.data, produces: { operations: ['orders:lookup'] } } };
  const model = { entities, relations: [relation(query), relation(query)] };
  assert.deepEqual(producesTargetKind(model, authored), {
    ok: false, context: { targets: 'orders.QRY001 (query)' },
  });
  assert.deepEqual(producesTargetKind(model, document), { ok: true });
});
