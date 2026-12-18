import assert from 'node:assert/strict';
import { test } from 'node:test';
import { roadmapPrecedenceCycle } from './roadmap-precedence-cycle.mjs';

function item(id, type, path) {
  return { id, type, data: { _roadmap: { path } } };
}

test('reversing a milestone prerequisite creates one cycle finding even without dates', () => {
  const first = item('MS001', 'Milestone', '/milestones/0');
  const second = item('MS002', 'Milestone', '/milestones/1');
  const edge = { type: 'milestone_dependency', source: second.id, target: first.id };
  const reverse = { ...edge, source: first.id, target: second.id };
  const clean = { entities: [second, first], relations: [edge] };
  assert.deepEqual(roadmapPrecedenceCycle(clean, first), { ok: true });
  const broken = { ...clean, relations: [edge, reverse] };
  assert.deepEqual(roadmapPrecedenceCycle(broken, first), {
    ok: false,
    context: { path: '/milestones/0/dependencies', members: 'MS001, MS002' },
  });
  assert.deepEqual(roadmapPrecedenceCycle(broken, second), { ok: true });
});

test('three nested work items can cycle through depends_on independently of blockers or parentage', () => {
  const first = item('WI001', 'WorkItem', '/work_items/0');
  const second = item('WI002', 'WorkItem', '/work_items/0/children/0');
  const third = item('WI003', 'WorkItem', '/work_items/0/children/1');
  const clean = {
    entities: [first, second, third],
    relations: [
      { type: 'work_item_dependency', source: 'WI001', target: 'WI002' },
      { type: 'work_item_dependency', source: 'WI002', target: 'WI003' },
      { type: 'work_item_child', source: 'WI001', target: 'WI003' },
      { type: 'work_item_blocked_by', source: 'WI003', target: 'WI001' },
    ],
  };
  assert.deepEqual(roadmapPrecedenceCycle(clean, first), { ok: true });
  const broken = {
    ...clean,
    relations: [...clean.relations, { type: 'work_item_dependency', source: 'WI003', target: 'WI001' }],
  };
  assert.equal(roadmapPrecedenceCycle(broken, first).context.members, 'WI001, WI002, WI003');
});
