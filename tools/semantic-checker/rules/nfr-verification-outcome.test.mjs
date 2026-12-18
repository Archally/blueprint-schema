import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as nfr from './nfr-fields.mjs';
import { requirementUnverified } from './requirement-unverified.mjs';

test('verification uses a resolved fitness function and carries its authored arm', () => {
  const subject = { id: 'slo', type: 'SLO' };
  const guard = { id: 'guard', type: 'FitnessFunction' };
  const test = { id: 'test', type: 'TestCase' };
  const verification = { type: 'fitness_function_verifies', source: guard.id, target: subject.id };
  const clean = { entities: [subject, guard, test], relations: [verification] };
  const broken = { ...clean, relations: [{ ...verification, source: test.id }] };

  assert.deepEqual(nfr.requirementVerification(subject, clean), { arm: 'slos', guards: [guard] });
  assert.deepEqual(nfr.requirementVerification(subject, broken), { arm: 'slos', guards: [] });
  assert.deepEqual(requirementUnverified(clean, subject), { ok: true });
  assert.equal(requirementUnverified(broken, subject).context.arm, 'slos');
  assert.equal(nfr.requirementVerification({ id: 'sla', type: 'SLA' }, clean), null);
  assert.equal(nfr.requirementVerification({ id: 'goal', type: 'Goal' }, clean), null);
});
