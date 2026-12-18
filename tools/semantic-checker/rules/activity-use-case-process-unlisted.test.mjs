import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadRules, loadExtensions, runChecker } from '@archally/semantic-checker';

const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === 'activity-use-case-process-unlisted');
const extensions = await loadExtensions(rules);

// `_ends` is present on a v2.8 process with activities, which is the line the rule reads.
function process(displayId, activityIds = ['PA001', 'PA002'], ends = []) {
  return {
    id: `prc-${displayId}`, displayId, name: `Process ${displayId}`, type: 'Process',
    data: { id: displayId, activities: activityIds.map(id => ({ id, name: id })), ...(ends ? { _ends: ends } : {}) },
  };
}
function useCase(displayId, processes) {
  return { id: `uc-${displayId}`, displayId, name: `Use case ${displayId}`, type: 'UseCase',
    data: { id: displayId, ...(processes ? { processes } : {}) } };
}
const placed = (owner, activity, target) => ({
  id: `${owner.id}--activity_use_case--${activity}--${target.id}`, source: owner.id, target: target.id,
  type: 'activity_use_case', data: { activity, origin: 'stated' },
});
const listed = (source, owner) => ({ id: `${source.id}--use_case_process--${owner.id}`, source: source.id, target: owner.id, type: 'use_case_process' });

const check = (entities, relations = []) => runChecker({ entities, relations }, rules, {}, extensions);

const order = process('orders.PRC001');
const charge = process('billing.PRC002');

test('the rule loads at warn severity', () => {
  assert.equal(rules.length, 1);
  assert.equal(rules[0].severity, 'warn');
});

test('a placement the use case backs with the containing process is silent', () => {
  const placeOrder = useCase('UC001', ['orders.PRC001']);
  assert.deepEqual(check([order, placeOrder], [placed(order, 'PA001', placeOrder), listed(placeOrder, order)]), []);
});

test('the rule compares the entities the edges resolve to, not the text of the use case list', () => {
  const placeOrder = useCase('orders.UC001', ['orders.PRC001-as-written']);
  assert.deepEqual(check([order, placeOrder], [placed(order, 'PA001', placeOrder), listed(placeOrder, order)]), []);
});

test('a placement whose use case lists another process names the activity, the use case, the process and what it lists', () => {
  const pay = useCase('UC002', ['billing.PRC002']);
  const issues = check([order, charge, pay], [placed(order, 'PA002', pay), listed(pay, charge)]);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].entityId, 'orders.PRC001');
  assert.equal(issues[0].severity, 'warn');
  assert.match(issues[0].message, /Process "orders\.PRC001".*\(1\): PA002 places UC002, which lists billing\.PRC002/);
});

test('a placed use case that lists no processes is reported', () => {
  const browse = useCase('UC003');
  const issues = check([order, browse], [placed(order, 'PA001', browse)]);
  assert.equal(issues.length, 1);
  assert.match(issues[0].message, /PA001 places UC003, which lists no processes/);
});

test('the process compared is the one containing the activity, even when the use case lists only the subprocess it calls', () => {
  const pay = useCase('UC002', ['billing.PRC002']);
  const caller = { ...order, data: { ...order.data, activities: [{ id: 'PA001', name: 'Charge', calls_subprocess: 'billing.PRC002' }] } };
  const issues = check([caller, charge, pay], [placed(caller, 'PA001', pay), listed(pay, charge)]);
  assert.deepEqual(issues.map(issue => issue.entityId), ['orders.PRC001']);
});

test('every unbacked pair of one process is named in one finding, and backed pairs are left out', () => {
  const placeOrder = useCase('UC001', ['orders.PRC001']);
  const browse = useCase('UC003');
  const pay = useCase('UC002', ['billing.PRC002']);
  const issues = check([order, charge, placeOrder, browse, pay], [
    placed(order, 'PA001', placeOrder), listed(placeOrder, order),
    placed(order, 'PA001', browse),
    placed(order, 'PA002', pay), listed(pay, charge),
  ]);
  assert.equal(issues.length, 1);
  assert.match(issues[0].message, /\(2\):/);
  assert.match(issues[0].message, /PA001 places UC003, which lists no processes; PA002 places UC002, which lists billing\.PRC002/);
  assert.doesNotMatch(issues[0].message, /UC001/);
});

test('partial placement and a use case that names a process without being placed are silent', () => {
  const placeOrder = useCase('UC001', ['orders.PRC001']);
  const browse = useCase('UC003', ['orders.PRC001']);
  assert.deepEqual(check([order, placeOrder, browse], [
    placed(order, 'PA001', placeOrder), listed(placeOrder, order), listed(browse, order),
  ]), []);
});

test('a placement on something other than a declared use case is left to reference validation', () => {
  const placeholder = { id: 'missing-UC404', displayId: 'UC404', type: 'Missing', data: {} };
  assert.deepEqual(check([order, placeholder], [placed(order, 'PA001', placeholder)]), []);
});

test('a process without end attachments, as on an older line, is silent', () => {
  const legacy = process('PRC009', ['PA001'], null);
  const browse = useCase('UC003');
  assert.deepEqual(check([legacy, browse], [placed(legacy, 'PA001', browse)]), []);
});
