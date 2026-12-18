import assert from 'node:assert/strict';
import { test } from 'node:test';
import { workItemAfterMilestone } from './work-item-after-milestone.mjs';

function evaluate(end, { target = '2026-03-15', resolved = true } = {}) {
  const release = { id: 'release-MS001', displayId: 'MS001', type: 'Milestone', data: { target_date: target } };
  const unrelated = { id: 'other-MS001', displayId: 'MS001', type: 'Milestone', data: { target_date: '2026-02-01' } };
  const work = {
    id: 'plan-WI002',
    type: 'WorkItem',
    data: {
      milestone: 'MS001',
      _roadmap: {
        path: '/work_items/0/children/0',
        cadence: { anchor_sprint: 10, anchor_start: '2026-03-01', sprint_length_days: 14 },
      },
      ...end,
    },
  };
  return workItemAfterMilestone({
    entities: [unrelated, release, work],
    relations: [{ type: 'work_item_milestone', source: work.id, target: resolved ? release.id : 'missing' }],
  }, work);
}

test('nested work ending on its resolved release date passes and ending later warns', () => {
  assert.deepEqual(evaluate({ end_date: '2026-03-15' }), { ok: true });
  assert.deepEqual(evaluate({ end_date: '2026-03-16' }), {
    ok: false,
    context: {
      path: '/work_items/0/children/0/end_date',
      releasePath: '/work_items/0/children/0/milestone',
      milestones: 'MS001',
    },
  });
});

test('release uses the normalized work end and requires known resolved bounds', () => {
  assert.deepEqual(evaluate({ end_sprint: 10 }), { ok: true });
  assert.equal(evaluate({ end_sprint: 11 }).ok, false);
  assert.deepEqual(evaluate({ end_sprint: 11 }, { target: '2026-03' }), { ok: true });
  assert.deepEqual(evaluate({ end_sprint: 11 }, { resolved: false }), { ok: true });
  assert.deepEqual(evaluate({ buffer_end: '2026-03-16' }), { ok: true });
});
