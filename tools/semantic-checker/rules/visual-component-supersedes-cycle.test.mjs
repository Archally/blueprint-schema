import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';

const ruleId = 'visual-component-supersedes-cycle';
const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === ruleId);
const extensions = await loadExtensions(rules);
const edge = (source, target, type = 'visual_component_supersedes') => ({ source, target, type });
const check = relations => runChecker({
  entities: ['VCP003', 'VCP002', 'VCP001'].map(id => ({ id, displayId: id, type: 'VisualComponent', data: {} })),
  relations,
}, rules, {}, extensions);

test('reports one stable witness per resolved replacement cycle', () => {
  const clean = [edge('VCP002', 'VCP001'), edge('VCP003', 'VCP002')];
  assert.deepEqual(check(clean), []);
  const issues = check([...clean, edge('VCP001', 'VCP003')]);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].ruleId, ruleId);
  assert.equal(issues[0].severity, 'warn');
  assert.match(issues[0].message, /VCP001.*VCP002.*VCP003/);
  assert.deepEqual(check([...clean, edge('VCP001', 'VCP003', 'visual_component_depends_on')]), []);
  assert.deepEqual(check([...clean, edge('VCP001', 'Missing')]), []);
});
