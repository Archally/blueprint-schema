import assert from 'node:assert/strict';
import test from 'node:test';
import { processRouteInput } from './process-route-input.mjs';
import { traverseProcessRoutes } from './process-route-traversal.mjs';

const traverse = (data) => traverseProcessRoutes(processRouteInput(data));

test('walks every unique start through loops, error and compensation branches and terminal alternatives', () => {
  const result = traverse({
    triggers: [{ to: 'PA001' }, { to: 'PA004' }, { to: 'PA001' }],
    activities: [
      { id: 'PA001', next: [{ to: 'PA002' }, { to: 'PA003' }], gateway: 'xor' },
      { id: 'PA002', next: [{ to: 'PA001' }] },
      { id: 'PA003', path_type: 'error', next: [{ to: 'PA005' }] },
      { id: 'PA004', next: [{ to: 'PA004' }] },
      { id: 'PA005', path_type: 'compensation' },
      { id: 'PA006', next: [{ to: 'PA007' }] },
      { id: 'PA007', next: [{ to: 'PA006' }] },
    ],
    end_states: [
      { name: 'Stopped', from: ['PA001'] }, { name: 'Undone', from: ['PA005'] },
      { name: 'Other branch', from: ['PA006'] },
    ],
  });

  assert.deepEqual([...result.reached], ['PA001', 'PA004', 'PA002', 'PA003', 'PA005']);
  assert.deepEqual([...result.reachedEnds], ['end_states[0]', 'end_states[1]']);
  assert.equal(result.complete, true);
});

test('continues through known routes while missing start or reachable successor makes absence uncertain', () => {
  const activities = [{ id: 'PA001', next: [{ to: 'PA002' }, { to: 'PA003' }] },
    { id: 'PA002' }, { id: 'PA003' }, { id: 'PA003' }];

  for (const data of [
    { triggers: [{ to: 'PA001' }, {}], activities: activities.slice(0, -1) },
    { triggers: [{ to: 'PA001' }], activities },
  ]) {
    const result = traverse(data);
    assert.deepEqual([...result.reached].slice(0, 2), ['PA001', 'PA002']);
    assert.equal(result.complete, false);
  }
  assert.equal(traverse({ activities }).complete, false);
});

test('traverses a valid inferred link, with absent edges on disconnected rows irrelevant', () => {
  const result = traverse({
    _start: { to: 'PA001', origin: 'first-listed' },
    activities: [
      { id: 'PA001', _next: [{ to: 'PA002', origin: 'declared-order' }] },
      { id: 'PA002' },
      { id: 'PA003', next: [{}] },
    ],
  });
  assert.deepEqual([...result.reached], ['PA001', 'PA002']);
  assert.equal(result.complete, true);
});
