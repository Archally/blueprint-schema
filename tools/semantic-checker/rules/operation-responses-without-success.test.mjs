import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';

const ruleId = 'operation-responses-without-success';
const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === ruleId);
const extensions = await loadExtensions(rules);
const check = data => runChecker({
  entities: [{ id: 'list', displayId: 'catalog.QRY002', type: 'Operation', data }],
  relations: [],
}, rules, {}, extensions);

test('advises on a response set without success and honors the explicit operation tag', () => {
  const clean = { responses: [{ code: '200', type: 'success' }, { code: '400', type: 'failure' }] };
  const broken = {
    responses: [{ ...clean.responses[0], type: 'failure' }, clean.responses[1]],
    _responsesWithoutSuccess: true,
  };
  assert.deepEqual(check(clean), []);
  const issues = check(broken);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].ruleId, ruleId);
  assert.equal(issues[0].severity, 'warn');
  assert.match(issues[0].message, /catalog.QRY002.*responses.*success/);
  assert.deepEqual(check({ ...broken, tags: ['failure-only'] }), []);
  assert.equal(check({ ...broken, tags: ['possibly-failure-only'] }).length, 1);
  assert.deepEqual(check({ responses: [] }), []);
});
