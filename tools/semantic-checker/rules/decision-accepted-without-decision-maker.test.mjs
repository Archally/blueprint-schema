import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionAcceptedWithoutDecisionMaker } from './decision-accepted-without-decision-maker.mjs';

test('a blank decision maker cannot satisfy an accepted decision', () => {
  const verdict = (status, decision_makers) => decisionAcceptedWithoutDecisionMaker({}, {
    type: 'Decision', data: { status, participants: { decision_makers } },
  });
  assert.deepEqual(verdict('accepted', ['ACT001']), { ok: true });
  assert.deepEqual(verdict('accepted', [' ']), { ok: false });
  assert.deepEqual(verdict('proposed', [' ']), { ok: true });
  assert.deepEqual(verdict('accepted', [true]), { ok: false });
  assert.deepEqual(verdict('accepted', []), { ok: false });
});
