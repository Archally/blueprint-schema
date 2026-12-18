import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coverageClaimedNotOwned, reverseCoverageClaims } from './coverage-claimed-not-owned.mjs';
import { testOwnedCoverage } from './coverage-evidence.mjs';

const screen = { id: 'screen', displayId: 'SCR002', type: 'Screen' };
const submit = { id: 'submit', displayId: 'orders.TC001', type: 'TestCase' };
const otherTest = { id: 'other-test', displayId: 'orders.TC002', type: 'TestCase' };
const story = { id: 'story', type: 'UserStory' };
const operation = { id: 'operation', type: 'Operation' };
const transition = { id: 'transition', type: 'TransitionRule' };
const unresolved = { id: 'unresolved', type: 'Missing' };
const entities = [screen, submit, otherTest, story, operation, transition, unresolved];
const edge = (type, source, target) => ({ type, source_entity_id: source.id, target_entity_id: target.id });
const engineEdge = (type, source, target) => ({ type, source: source.id, target: target.id });
const screenClaim = edge('screen_validated_by', screen, submit);
const expectedWarning = { ok: false, context: { claims: ['screen.validated_by → orders.TC001'] } };

test('only the resolved UI validates link from the named test supports the reverse claim', () => {
  const negative = { entities, relations: [
    screenClaim, edge('validates', otherTest, screen), edge('validates', submit, operation),
    edge('validates', submit, unresolved), edge('validates', operation, screen),
  ] };
  assert.deepEqual(coverageClaimedNotOwned(negative, screen), expectedWarning);
  assert.deepEqual([...testOwnedCoverage(negative).targetsByTest.get(submit.id)], [operation.id]);

  const uiLink = { ...engineEdge('validated-by', submit, screen), predicate: 'screen' };
  const positive = { entities, relations: [...negative.relations, uiLink, uiLink] };
  assert.deepEqual(coverageClaimedNotOwned(positive, screen), { ok: true });
  assert.deepEqual([...testOwnedCoverage(positive).testsByTarget.get(screen.id)], [otherTest.id, submit.id]);
  assert.deepEqual(reverseCoverageClaims(positive).claims.map(({ owned, unsupported }) => ({ owned, unsupported })),
    [{ owned: true, unsupported: false }]);
});

test('user story exemptions and unresolved references have separate dispositions', () => {
  const model = { entities, relations: [
    edge('user_story_test_case', story, submit), edge('screen_validated_by', screen, unresolved),
  ] };
  const { claims } = reverseCoverageClaims(model);
  assert.deepEqual(claims.map(({ resolved, owned, unsupported }) => ({ resolved, owned, unsupported })), [
    { resolved: true, owned: false, unsupported: false },
    { resolved: false, owned: false, unsupported: false },
  ]);
  assert.deepEqual(coverageClaimedNotOwned(model, story), { ok: true });
  assert.deepEqual(coverageClaimedNotOwned(model, screen), { ok: true });
});

test('operation examples stay distinct and neither acts nor mentions supply ownership', () => {
  const example = edge('example_validates', operation, submit);
  const model = { entities, relations: [
    example, example, edge('test_case_act', submit, operation),
    { ...edge('test_case_act', submit, transition), predicate: 'transition' },
  ] };
  assert.deepEqual(coverageClaimedNotOwned(model, operation),
    { ok: false, context: { claims: ['operation.examples.test_ref → orders.TC001'] } });
  assert.equal(testOwnedCoverage(model).targetsByTest.size, 0);

  const supported = { entities, relations: [
    ...model.relations, edge('validates', submit, operation), edge('validates', submit, transition),
  ] };
  assert.deepEqual(coverageClaimedNotOwned(supported, operation), { ok: true });
  assert.deepEqual([...testOwnedCoverage(supported).targetsByTest.get(submit.id)], [operation.id, transition.id]);
});
