import { test } from 'node:test';
import assert from 'node:assert/strict';
import { supersededDecisionStillLive } from './superseded-decision-still-live.mjs';

test('warns when an older decision with an effective successor still claims to be live', () => {
  const older = { id: 'older', type: 'Decision', data: { id: 'DC001', status: 'deprecated' } };
  const newer = { id: 'newer', type: 'Decision', data: { id: 'DC002', status: 'landed' } };
  const verdict = (subject, successor = newer) => supersededDecisionStillLive({
    entities: [subject, successor],
    relations: [{ type: 'decision_supersedes', source: 'newer', target: 'older' }],
  }, subject);

  assert.deepEqual(verdict(older), { ok: true });
  const live = { ...older, data: { ...older.data, status: 'landed' } };
  assert.deepEqual(verdict(live), { ok: false, context: { status: 'landed', successors: 'DC002' } });
  assert.deepEqual(verdict(live, { ...newer, data: { ...newer.data, status: 'rejected' } }), { ok: true });
});
