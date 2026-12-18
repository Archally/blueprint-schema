import assert from 'node:assert/strict';
import test from 'node:test';
import { subprocessRecursion } from './subprocess-recursion.mjs';

const process = (id, calls, scope = 'orders') => ({
  id: `${scope}:${id}`, displayId: id, type: 'Process', data: {
    scope, activities: calls.map((ref, index) => ({ id: `PA00${index + 1}`, calls_subprocess: ref })),
  },
});
const check = (entries, index = 0) => subprocessRecursion({ entities: entries }, entries[index]);

test('detects a direct self-call and a cycle through resolved subprocesses', () => {
  const parent = process('PRC001', ['orders.PRC002']);
  assert.deepEqual(check([parent, process('PRC002', ['orders.PRC003']), process('PRC003', [])]), { ok: true });
  assert.deepEqual(check([parent, process('PRC002', ['orders.PRC003']), process('PRC003', ['PRC001'])]), {
    ok: false, context: { calls: 'activities[0].calls_subprocess (PA001) → orders.PRC002' },
  });
  assert.deepEqual(check([process('PRC001', ['orders.PRC001'])]), {
    ok: false, context: { calls: 'activities[0].calls_subprocess (PA001) → orders.PRC001' },
  });
});

test('ignores unresolved or ambiguous calls and cycles below the caller that never return to it', () => {
  assert.deepEqual(check([process('PRC001', ['other.PRC001', 'PRC002']),
    process('PRC002', ['PRC002'])]), { ok: true });
  assert.deepEqual(check([process('PRC001', ['PRC002']), process('PRC002', ['PRC001']),
    process('PRC002', ['PRC001'])]), { ok: true });
});
