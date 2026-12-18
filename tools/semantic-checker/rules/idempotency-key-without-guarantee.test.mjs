import assert from 'node:assert/strict';
import test from 'node:test';
import { idempotencyKeyWithoutGuarantee } from './idempotency-key-without-guarantee.mjs';

const check = (data) => idempotencyKeyWithoutGuarantee({}, { data });
const key = { idempotency_key: '$.headers.Idempotency-Key' };

test('an idempotent operation can declare a key or leave it implicit', () => {
  assert.deepEqual(check({ ...key, idempotent: true }), { ok: true });
  assert.deepEqual(check({ idempotent: true }), { ok: true });
});

test('explicit denial and absent intent give different advice', () => {
  assert.deepEqual(check({ ...key, idempotent: false }), {
    ok: false, context: { advice: 'idempotent is false. Remove the key or correct the guarantee.' },
  });
  assert.deepEqual(check(key), {
    ok: false, context: { advice: 'idempotent is unstated. Clarify whether the operation guarantees idempotency.' },
  });
  assert.deepEqual(check({ idempotent: false }), { ok: true });
});
