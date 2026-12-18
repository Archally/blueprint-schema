import assert from 'node:assert/strict';
import test from 'node:test';
import { storyWithoutEvent } from './story-without-event.mjs';

const subject = {
  data: { operationsDetail: [{ operationRef: 'orders:submit', resolvedEntityId: 'submit' }] },
};
const operation = (id, kind, data = {}) => ({ id, type: 'Operation', data: { kind, ...data } });
const command = operation('submit', 'command', { materializes: [{ concept: 'orders.CN001', action: 'create' }] });
const event = operation('accepted', 'event');
const document = operation('receipt', 'document');
const entities = [command, event, document, { id: 'missing', type: 'Missing' }];
const produces = (target) => ({ type: 'produces', source: command.id, target });

test('only an event outcome satisfies the story event check', () => {
  assert.deepEqual(storyWithoutEvent({ entities, relations: [produces(event.id)] }, subject), { ok: true });
  for (const relations of [[produces(document.id)], [produces('missing')], []]) {
    assert.deepEqual(storyWithoutEvent({ entities, relations }, subject), {
      ok: false, context: { operations: '1', kinds: ['1 command'] },
    });
  }
});
