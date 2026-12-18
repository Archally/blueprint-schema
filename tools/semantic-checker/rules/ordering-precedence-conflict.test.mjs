import assert from 'node:assert/strict';
import test from 'node:test';
import { orderingPrecedenceConflict } from './ordering-precedence-conflict.mjs';

function fixtures(rows) {
  const constraints = rows.map(([operation, relations, data], index) => ({
    id: `ORD00${index + 1}`, type: 'Dynamics', data: { _dynamics_family: 'ordering', ...data },
    relations: { ordering_operation: [operation], ...relations },
  }));
  const operations = ['CMD001', 'CMD002', 'CMD003'].map((id) => ({ id, displayId: id, type: 'Operation' }));
  const model = {
    entities: [...constraints, ...operations, { id: 'missing', type: 'Missing' }],
    relations: constraints.flatMap(({ id, relations }) => Object.entries(relations)
      .flatMap(([type, targets]) => targets.map((target) => ({ type, source: id, target })))),
  };
  return constraints.map((subject) => orderingPrecedenceConflict(model, subject));
}
const healthy = { ok: true };

test('requires and enables can form a cycle through resolved operations', () => {
  const gold = [
    ['CMD001', { ordering_enables: ['CMD002'] }],
    ['CMD002', { ordering_requires: ['CMD001'], ordering_enables: ['CMD003'] }],
    ['CMD003', { ordering_requires: ['CMD002'], ordering_enables: ['missing'] }],
  ];
  assert.deepEqual(fixtures(gold), [healthy, healthy, healthy]);
  gold[2][1].ordering_enables = ['CMD001'];
  const conflicts = fixtures(gold);
  assert.ok(conflicts.every(({ ok }) => !ok));
  assert.match(conflicts[2].context.conflicts, /enables.*CMD003.*CMD001.*cycle/i);
});

test('a concurrent peer conflicts with transitive precedence under the same condition', () => {
  const requires = ['CMD001', { ordering_enables: ['CMD002'] }];
  const then = ['CMD002', { ordering_enables: ['CMD003'] }, { condition: 'batch' }];
  const peers = ['CMD003', { ordering_parallel_with: ['CMD001'] }, { condition: 'interactive' }];
  assert.deepEqual(fixtures([requires, then, peers]), [healthy, healthy, healthy]);
  assert.match(fixtures([requires, then, [peers[0], peers[1], { condition: 'batch' }]])[2].context.conflicts,
    /concurrency.*CMD001.*CMD003/i);
});

test('opposing edges under different conditions do not establish a cycle', () => {
  assert.deepEqual(fixtures([
    ['CMD001', { ordering_enables: ['CMD002'] }, { condition: 'batch' }],
    ['CMD002', { ordering_enables: ['CMD001'] }, { condition: 'interactive' }],
  ]), [healthy, healthy]);
});
