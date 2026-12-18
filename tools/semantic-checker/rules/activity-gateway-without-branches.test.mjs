import assert from 'node:assert/strict';
import test from 'node:test';
import { activityGatewayWithoutBranches } from './activity-gateway-without-branches.mjs';

const check = (activity, extra = {}) => activityGatewayWithoutBranches({}, { data: {
  activities: [{ id: 'PA001', gateway: 'xor', ...activity }, { id: 'PA002' }, { id: 'PA003' }],
  ...extra,
} });

test('an outgoing gateway needs a real choice, with duplicate routes counted once', () => {
  assert.deepEqual(check({ next: [{ to: 'PA002' }, { to: 'PA003' }] }), { ok: true });
  assert.deepEqual(check({ next: [{ to: 'PA002' }, { to: 'PA002' }] }), {
    ok: false, context: { gateways: 'activities[0].gateway (PA001): 1 outgoing branch' },
  });
  assert.deepEqual(check({}), {
    ok: false, context: { gateways: 'activities[0].gateway (PA001): 0 outgoing branches' },
  });
});

test('allows an explicit end as an alternative and excludes join and terminal-only activities', () => {
  const end_states = [{ name: 'Stop', from: ['PA001'] }];
  assert.deepEqual(check({ next: [{ to: 'PA002' }] }, { end_states }), { ok: true });
  assert.deepEqual(check({}, { end_states }), { ok: true });
  assert.deepEqual(check({ join: { mode: 'and' }, next: [{ to: 'PA002' }] }), { ok: true });
  assert.deepEqual(check({ next: [{ to: 'missing' }] }), { ok: true });
});
