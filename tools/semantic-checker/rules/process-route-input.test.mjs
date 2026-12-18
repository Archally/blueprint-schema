import assert from 'node:assert/strict';
import test from 'node:test';
import { processRouteInput } from './process-route-input.mjs';

test('preserves ordered starts, branch occurrences, target roles and explicit ends', () => {
  const input = processRouteInput({
    triggers: [{ to: 'PA002' }, { to: 'PA001' }, { to: 'PA002' }],
    activities: [
      { id: 'PA001', gateway: 'xor', next: [{ to: 'PA002', condition: 'retry' }, { to: 'PA002' }, { to: 'PA003' }],
        next_activities: ['PA004'], _next: [{ to: 'PA004', origin: 'declared-order' }] },
      { id: 'PA002', next_activities: ['PA001'] },
      { id: 'PA003', path_type: 'error' },
      { id: 'PA004', path_type: 'compensation' },
    ],
    end_states: [{ name: 'Stopped', type: 'cancel', from: ['PA001', 'PA003'] }, { name: 'Left open', type: 'complete' }],
    _ends: [{ name: 'Left open', from: ['PA004'], origin: 'convention' }],
  });

  assert.deepEqual(input.starts.map(({ path, target }) => [path, target.id]), [
    ['triggers[0].to', 'PA002'], ['triggers[1].to', 'PA001'], ['triggers[2].to', 'PA002'],
  ]);
  assert.deepEqual(input.starts.map(({ id }) => id), ['start-1', 'start-2', 'start-3']);
  assert.equal(input.activities[0].data.gateway, 'xor');
  assert.deepEqual(input.activities[0].successors.map(({ path, origin, target, condition }) =>
    [path, origin, target.id, target.role, condition]), [
    ['activities[0].next[0].to', 'stated', 'PA002', 'happy', 'retry'],
    ['activities[0].next[1].to', 'stated', 'PA002', 'happy', undefined],
    ['activities[0].next[2].to', 'stated', 'PA003', 'error', undefined],
  ]);
  assert.equal(input.activities[1].successors[0].target.id, 'PA001');
  assert.equal(input.activities[3].role, 'compensation');
  assert.deepEqual(input.ends.map(({ data, attachments }) =>
    [data.name, data.type, attachments.map(({ source, path, origin }) => [source.id, path, origin])]), [
    ['Stopped', 'cancel', [
      ['PA001', 'end_states[0].from[0]', 'stated'],
      ['PA003', 'end_states[0].from[1]', 'stated'],
    ]],
    ['Left open', 'complete', []],
  ]);
});

test('retains malformed, missing, ambiguous and foreign activity references at their authored positions', () => {
  const input = processRouteInput({
    triggers: [{ to: 'PA001' }, null, { to: 'PA002' }, { to: 'other.PA003' }],
    activities: [
      { id: 'PA001', next: [null, { to: 'PA003' }, { to: 'PA002' }, { to: 'other.PA003' }] },
      null, { id: 'PA002' }, { id: 'PA003' }, { id: 'PA002' },
    ],
    end_states: [{ name: 'Done', from: ['PA001', false, 'PA002', 'other.PA003'] }],
  });

  assert.deepEqual(input.activities.map(({ path, status }) => [path, status]), [
    ['activities[0]', 'resolved'], ['activities[1]', 'malformed'], ['activities[2]', 'ambiguous'],
    ['activities[3]', 'resolved'], ['activities[4]', 'ambiguous'],
  ]);
  assert.deepEqual(input.starts.map(({ status }) => status), ['resolved', 'malformed', 'ambiguous', 'unresolved']);
  assert.deepEqual(input.activities[0].successors.map(({ status }) => status),
    ['malformed', 'resolved', 'ambiguous', 'unresolved']);
  assert.equal(input.activities[0].successors[1].path, 'activities[0].next[1].to');
  assert.deepEqual(input.ends[0].attachments.map(({ status }) => status),
    ['resolved', 'malformed', 'ambiguous', 'unresolved']);
});

test('uses the builder’s singular start, valid declared-order continuation and conventional end', () => {
  const input = processRouteInput({
    _start: { to: 'PA001', origin: 'first-listed' },
    activities: [
      { id: 'PA001', next: [{ to: 'PA003' }], _next: [
        { to: 'PA003', origin: 'stated' }, { to: 'PA002', origin: 'declared-order' },
      ] },
      { id: 'PA002' }, { id: 'PA003', path_type: 'error' },
    ],
    end_states: [null, { name: 'Done', type: 'complete' }],
    _ends: [{ name: 'Done', type: 'complete', from: ['PA002'], origin: 'convention' }],
  });

  assert.equal(input.starts[0].origin, 'first-listed');
  assert.equal(input.starts[0].target.id, 'PA001');
  assert.deepEqual(input.activities[0].successors.map(({ origin, target }) => [origin, target.id]),
    [['stated', 'PA003'], ['declared-order', 'PA002']]);
  assert.deepEqual(input.ends[0].attachments, []);
  assert.equal(input.ends[1].attachments[0].origin, 'convention');
  assert.equal(input.ends[1].attachments[0].path, 'end_states[1].from[0]');
  assert.equal(input.ends[1].attachments[0].source.id, 'PA002');
});

test('an empty or malformed plural declaration never inherits a legacy start', () => {
  for (const triggers of [[], null, {}]) {
    const input = processRouteInput({
      triggers,
      _starts: [{ to: 'PA001', origin: 'first-listed' }],
      _start: { to: 'PA001', origin: 'first-listed' },
      activities: [{ id: 'PA001' }],
    });
    assert.equal(input.starts.some(({ status }) => status === 'resolved'), false);
  }
});
