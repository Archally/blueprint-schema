import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadRules, loadExtensions, runChecker } from '@archally/semantic-checker';

const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === 'subfunction-not-included');
const extensions = await loadExtensions(rules);

function useCase(displayId, data = {}) {
  return { id: `uc-${displayId}`, displayId, name: `Use case ${displayId}`, type: 'UseCase', data: { id: displayId, ...data } };
}
const edge = (source, type, target) => ({ id: `${source.id}--${type}--${target}`, source: source.id, type, target });

const check = (entities, relations = []) => runChecker({ entities, relations }, rules, {}, extensions);

const validate = useCase('UC002', { goal_level: 'subfunction' });

test('the rule loads at info severity', () => {
  assert.equal(rules.length, 1);
  assert.equal(rules[0].severity, 'info');
});

test('a subfunction nothing includes is reported once', () => {
  const issues = check([validate]);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].entityId, 'UC002');
  assert.match(issues[0].message, /UC002.*goal_level: subfunction/);
});

test('a subfunction a declared use case includes is silent', () => {
  const including = useCase('UC001', { goal_level: 'user-goal' });
  assert.deepEqual(check([including, validate], [edge(including, 'use_case_includes', validate.id)]), []);
});

test('an extends edge does not count as inclusion', () => {
  const extending = useCase('UC003');
  assert.equal(check([extending, validate], [edge(extending, 'use_case_extends', validate.id)]).length, 1);
});

test('an includes edge from something other than a declared use case does not count', () => {
  const placeholder = { id: 'missing-UC009', displayId: 'UC009', type: 'Missing', data: {} };
  assert.equal(check([placeholder, validate], [edge(placeholder, 'use_case_includes', validate.id)]).length, 1);
});

test('an omitted level and the other two levels are silent', () => {
  assert.deepEqual(check([useCase('UC010'), useCase('UC011', { goal_level: 'summary' }), useCase('UC012', { goal_level: 'user-goal' })]), []);
});
