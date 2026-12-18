import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inquiryHistoryConflict } from './inquiry-history-conflict.mjs';

const verdict = (asked_of, previously_asked_of) => inquiryHistoryConflict({}, {
  type: 'Inquiry', data: { asked_of, previously_asked_of },
});

test('same typed reference repeats the current recipient even when the names differ', () => {
  const current = { team: 'TM001', name: 'Claims' };
  const earlier = { asked_of: { team: 'TM002', name: 'Claims as previously stated' } };
  assert.deepEqual(verdict(current, [earlier]), { ok: true });
  assert.deepEqual(verdict(current, [{ asked_of: { ...earlier.asked_of, team: 'TM001' } }]), {
    ok: false, context: { conflicts: 'previously_asked_of[0].asked_of repeats the current asked_of (TM001)' },
  });
  assert.deepEqual(verdict(current, [{ asked_of: { actor: 'TM001', name: 'Claims' } }]), { ok: true });
  assert.deepEqual(verdict(current, [{ asked_of: { name: 'Claims' } }]), { ok: true });
});

test('name-only recipients match exactly, with no case or whitespace folding', () => {
  assert.deepEqual(verdict({ name: 'Desk' }, [{ asked_of: { name: 'Desk ' } }]), { ok: true });
  assert.deepEqual(verdict({ name: 'Desk' }, [{ asked_of: { name: 'desk' } }]), { ok: true });
  assert.deepEqual(verdict({ name: 'Desk' }, [{ asked_of: { name: 'Desk' } }]), {
    ok: false, context: { conflicts: 'previously_asked_of[0].asked_of repeats the current asked_of (Desk)' },
  });
});

test('dates remain ordered across an undated handoff, and same-day handoffs are valid', () => {
  const earlier = [
    { asked_of: { name: 'One' }, date: '2026-03-08' },
    { asked_of: { name: 'Two' } },
    { asked_of: { name: 'Three' }, date: '2026-03-08' },
  ];
  assert.deepEqual(verdict(undefined, earlier), { ok: true });
  earlier[2].date = '2026-03-07';
  assert.deepEqual(verdict(undefined, earlier), {
    ok: false, context: {
      conflicts: 'previously_asked_of[2].date (2026-03-07) precedes previously_asked_of[0].date (2026-03-08)',
    },
  });
  earlier[2].date = '2026-02-31';
  assert.deepEqual(verdict(undefined, earlier), { ok: true });
});
