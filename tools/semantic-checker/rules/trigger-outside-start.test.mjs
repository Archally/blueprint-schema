import assert from 'node:assert/strict';
import test from 'node:test';
import { triggerOutsideStart } from './trigger-outside-start.mjs';

const model = { entities: [{ id: 'command', displayId: 'orders.CMD001', type: 'Operation' }] };
const check = (data) => triggerOutsideStart(model, { data: { scope: 'orders', ...data } });

test('reports a resolved trigger held later when the legacy start falls back to list order', () => {
  const data = {
    trigger: { type: 'message', operation: 'orders.CMD001' },
    _start: { to: 'PA001', origin: 'first-listed' },
    activities: [{ id: 'PA001' }, { id: 'PA002', steps: [{ operation_ref: 'CMD001' }] }],
  };
  assert.deepEqual(check({ ...data, _start: { to: 'PA002', origin: 'trigger-operation' } }), { ok: true });
  assert.deepEqual(check(data), {
    ok: false,
    context: { triggers: 'orders.CMD001 is held at activities[1] (PA002), outside start activity PA001' },
  });
});

test('accepts a trigger held in another valid start and withholds a finding when a start is unresolved', () => {
  const data = {
    trigger: { type: 'message', operation: 'orders.CMD001' },
    _starts: [{ to: 'PA001', origin: 'first-listed' }, { to: 'PA002', origin: 'stated' }],
    activities: [{ id: 'PA001' }, { id: 'PA002', entry_operation: 'CMD001' }],
  };
  assert.deepEqual(check(data), { ok: true });
  assert.deepEqual(check({
    ...data, _starts: [data._starts[0], { to: 'missing' }],
  }), { ok: true });
});
