import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkInquiryResolution } from './inquiry-resolution-disagrees.mjs';

test('advises on explicit disagreement and preserves boolean-only history', () => {
  const verdict = (data) => checkInquiryResolution({}, { type: 'Inquiry', data });
  for (const [status, resolved] of [
    ['open', false], ['investigating', false], ['deferred', false], ['resolved', true], ['closed', true],
  ]) {
    const clean = { status, resolved };
    assert.deepEqual(verdict(clean), { ok: true });
    assert.deepEqual(verdict({ ...clean, resolved: !resolved }), {
      ok: false, context: { status, resolved: String(!resolved) },
    });
  }
  assert.deepEqual(verdict({ resolved: true }), { ok: true });
  assert.deepEqual(verdict({ resolved: false }), { ok: true });
  assert.deepEqual(verdict({ status: 'closed' }), { ok: true });
});
