import assert from 'node:assert/strict';
import test from 'node:test';
import { parallelismStatusDisagrees } from './parallelism-status-disagrees.mjs';

const check = (data) => parallelismStatusDisagrees({}, { data: { _dynamics_family: 'parallelism', ...data } });

test('an explicit current implementation conflicts with planned or unfinished status', () => {
  assert.deepEqual(check({ implemented: true, implementation: 'as-is' }), { ok: true });
  for (const implementation of ['to-be', 'wip']) {
    assert.deepEqual(check({ implemented: true, implementation }), {
      ok: false, context: { implemented: 'true', implementation },
    });
    assert.deepEqual(check({ implemented: false, implementation }), { ok: true });
  }
});

test('legacy false conflicts with as-is but does not choose a status on its own', () => {
  assert.deepEqual(check({ implemented: false, implementation: 'as-is' }), {
    ok: false, context: { implemented: 'false', implementation: 'as-is' },
  });
  assert.deepEqual(check({ implemented: false }), { ok: true });
  assert.deepEqual(check({ implemented: true, implementation: 'unclear' }), { ok: true });
  assert.deepEqual(check({ implementation: 'as-is' }), { ok: true });
  assert.deepEqual(check({ _dynamics_family: 'ordering', implemented: false, implementation: 'as-is' }), { ok: true });
});
