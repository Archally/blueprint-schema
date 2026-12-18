import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAfter, roadmapEndpoints } from './roadmap-endpoints.mjs';
import { roadmapPrerequisiteOverlap } from './roadmap-prerequisite-overlap.mjs';

function item(id, type, data) {
  return { id: `roadmap-${id}`, displayId: id, type, data };
}

function evaluate(dependent, prerequisite, type) {
  const model = {
    entities: [dependent, prerequisite],
    relations: [{ type, source: dependent.id, target: prerequisite.id }],
  };
  return roadmapPrerequisiteOverlap(model, dependent);
}

test('reversing a milestone prerequisite points the warning at the new dependent', () => {
  const first = item('MS001', 'Milestone', { target_date: '2026-05-12' });
  const second = item('MS002', 'Milestone', { target_date: '2026-09-23' });
  assert.deepEqual(evaluate(second, first, 'milestone_dependency'), { ok: true });
  assert.deepEqual(evaluate(first, second, 'milestone_dependency'), {
    ok: false,
    context: { path: 'dependencies', start: 'target_date', prerequisites: 'MS002' },
  });
});

test('moving only the prerequisite target introduces a date conflict on the same edge', () => {
  const first = item('MS001', 'Milestone', { target_date: '2026-05-12' });
  const second = item('MS002', 'Milestone', { target_date: '2026-05-12' });
  assert.deepEqual(evaluate(second, first, 'milestone_dependency'), { ok: true });
  first.data.target_date = '2026-05-13';
  assert.equal(evaluate(second, first, 'milestone_dependency').ok, false);
});

test('work waits for the resolved milestone or work end, excluding blockers and buffers', () => {
  const work = item('WI002', 'WorkItem', { start_date: '2026-05-12' });
  const milestone = item('MS001', 'Milestone', { target_date: '2026-05-13' });
  const otherWork = item('WI001', 'WorkItem', { end_date: '2026-05-12', buffer_end: '2026-05-14' });
  assert.deepEqual(evaluate(work, otherWork, 'work_item_dependency'), { ok: true });
  otherWork.data.end_date = '2026-05-13';
  assert.equal(evaluate(work, otherWork, 'work_item_dependency').ok, false);
  assert.equal(evaluate(work, milestone, 'work_item_dependency').ok, false);
  assert.deepEqual(evaluate(work, milestone, 'work_item_blocked_by'), { ok: true });
  assert.deepEqual(evaluate(work, item('missing', 'Missing', {}), 'work_item_dependency'), { ok: true });
});

test('each roadmap contributes its own cadence to a cross-roadmap dependency', () => {
  const cadence = { anchor_sprint: 10, anchor_start: '2026-03-01', sprint_length_days: 14 };
  const predecessor = item('WI001', 'WorkItem', { end_sprint: 10, _roadmap: { cadence } });
  const dependent = item('WI002', 'WorkItem', {
    start_sprint: 10,
    _roadmap: { cadence: { ...cadence, anchor_start: '2026-03-15' } },
  });
  assert.deepEqual(evaluate(dependent, predecessor, 'work_item_dependency'), { ok: true });
  dependent.data._roadmap.cadence.anchor_start = '2026-03-14';
  assert.equal(evaluate(dependent, predecessor, 'work_item_dependency').ok, false);
});

test('unanchored work sprint bounds compare only within the same roadmap file', () => {
  const predecessor = {
    ...item('WI001', 'WorkItem', { end_sprint: 10 }),
    fileOrigin: 'first.roadmap.yaml',
  };
  const dependent = {
    ...item('WI002', 'WorkItem', { start_sprint: 10.5 }),
    fileOrigin: 'second.roadmap.yaml',
  };
  assert.deepEqual(evaluate(dependent, predecessor, 'work_item_dependency'), { ok: true });
  dependent.fileOrigin = predecessor.fileOrigin;
  assert.equal(evaluate(dependent, predecessor, 'work_item_dependency').ok, false);
  predecessor.fileOrigin = dependent.fileOrigin = '';
  assert.deepEqual(evaluate(dependent, predecessor, 'work_item_dependency'), { ok: true });
  const within = { ...dependent, data: { ...dependent.data, end_sprint: 10 } };
  const endpoints = roadmapEndpoints(within);
  assert.equal(isAfter(endpoints.end, endpoints.start), true);
});
