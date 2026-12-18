import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';

const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === 'activity-join-single-predecessor');
const extensions = await loadExtensions(rules);

function check(activities) {
  const process = { id: 'process', displayId: 'PRC001', name: 'Checkout', type: 'Process', data: { activities } };
  return runChecker({ entities: [process], relations: [] }, rules, {}, extensions);
}

const join = { id: 'PA003', join: { mode: 'and' } };
const link = { to: join.id };

test('one distinct predecessor warns even when it names the join twice', () => {
  const issues = check([{ id: 'PA001', next: [link, link] }, join]);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].severity, 'warn');
  assert.match(issues[0].message, /PA003 \(and\) <- PA001/);
});

test('two predecessors via modern and legacy authored links are sufficient', () => {
  assert.deepEqual(check([
    { id: 'PA001', next: [link] },
    { id: 'PA002', next_activities: [join.id] },
    join,
  ]), []);
});

test('activities without a stated join never warn', () => {
  assert.deepEqual(check([{ id: 'PA001', next: [link] }, { id: join.id }]), []);
});

test('derived links take precedence and declared order cannot supply a predecessor', () => {
  const issues = check([
    { id: 'PA001', _next: [link] },
    { id: 'PA002', _next: [{ ...link, origin: 'declared-order' }], next: [link] },
    join,
    { id: 'PA004', join: { mode: 'xor' } },
  ]);
  assert.equal(issues.length, 1);
  assert.match(issues[0].message, /PA003 \(and\) <- PA001, PA004 \(xor\) <- no predecessor/);
});
