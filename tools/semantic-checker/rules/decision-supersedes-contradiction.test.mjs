// A decision replacing itself, or two decisions replacing each other, is one `info` finding that a
// project can raise to an error; a split, a merge and an agreeing pair are allowed.
//
// Run: node --test schemas/blueprint/.shared/semantic-rules/decision-supersedes-contradiction.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRules, loadExtensions, runChecker } from '@archally/semantic-checker';
import { decisionSupersedesContradiction } from './decision-supersedes-contradiction.mjs';

/** Decisions DC001..DC00n with optional links, and built replacement edges `[newer, older]` by number. */
const modelOf = (count, edges = [], links = {}) => ({
  entities: Array.from({ length: count }, (_, index) => {
    const id = `DC00${index + 1}`;
    return { id: `node-${index + 1}`, displayId: id, type: 'Decision', data: { id, ...(links[id] ? { links: links[id] } : {}) } };
  }),
  relations: edges.map(([newer, older]) => ({ source: `node-${newer}`, target: `node-${older}`, type: 'decision_supersedes' })),
});
const details = (model) => model.entities.map((subject) => decisionSupersedesContradiction(model, subject)).filter((result) => !result.ok).map((result) => result.context.detail);

test('reports a mutual replacement once, on the decision with the lower id, in any order', () => {
  const model = modelOf(2, [[1, 2], [2, 1]]);
  assert.deepEqual(details(model), ['DC001 and DC002 each replace the other']);
  const reordered = { entities: [...model.entities].reverse(), relations: [...model.relations].reverse() };
  assert.deepEqual(details(reordered), details(model));
});

test('reports a decision naming itself in either list', () => {
  const model = modelOf(1, [], { DC001: { supersedes: ['DC001'], superseded_by: ['DC001'] } });
  assert.deepEqual(details(model), ['DC001 names itself in links.supersedes; DC001 names itself in links.superseded_by']);
});

for (const [name, count, edges] of [
  ['a forward or agreeing pair', 2, [[2, 1]]],
  ['a split', 3, [[2, 1], [3, 1]]],
  ['a merge', 3, [[3, 1], [3, 2]]],
]) test(`does not report ${name}`, () => assert.deepEqual(details(modelOf(count, edges)), []));

test('a single closing edge turns an acyclic split and merge into one circular group', () => {
  const edges = [[4, 2], [4, 3], [2, 1], [3, 1]];
  assert.deepEqual(details(modelOf(4, edges)), []);
  assert.deepEqual(details(modelOf(4, [...edges, [1, 4]])), [
    'circular links.supersedes / links.superseded_by among DC001, DC002, DC003, DC004',
  ]);
});

test('loads at info, so a strict check does not promote it, and a project can raise or silence it', async () => {
  const pack = await loadRules(dirname(fileURLToPath(import.meta.url)));
  const rules = pack.filter((rule) => rule.id === 'decision-supersedes-contradiction');
  assert.equal(rules.length, 1);
  assert.equal(rules[0].severity, 'info');
  const extensions = await loadExtensions(rules);
  const model = modelOf(2, [[1, 2], [2, 1]]);
  assert.equal(runChecker(model, rules, {}, extensions)[0].severity, 'info');
  assert.equal(runChecker(model, rules, { rules: { 'decision-supersedes-contradiction': 'error' } }, extensions)[0].severity, 'error');
  assert.deepEqual(runChecker(model, rules, { rules: { 'decision-supersedes-contradiction': 'off' } }, extensions), []);
});
