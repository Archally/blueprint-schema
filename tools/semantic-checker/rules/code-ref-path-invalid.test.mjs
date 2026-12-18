import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';

const ruleId = 'code-ref-path-invalid';
const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === ruleId);
const extensions = await loadExtensions(rules);
const check = path => runChecker({
  entities: [{ id: 'command', displayId: 'checkout.CMD001', type: 'Operation', data: {
    code_refs: [{ path: 'src/checkout.ts' }, { path }],
  } }],
  relations: [],
}, rules, {}, extensions);

test('admits repository-relative file and directory references and navigation suffixes', () => {
  for (const path of ['src/checkout.ts', './src/', 'src\\checkout.ts', 'src/checkout.ts#L9-L10',
    'org/repo#src/checkout.ts#L9-L10']) {
    assert.deepEqual(check(path), [], path);
  }
});

test('reports the authored path field for absolute, scheme, traversal and control characters', () => {
  for (const path of ['/src/checkout.ts', 'C:\\src\\checkout.ts', '\\\\host\\src',
    'git+ssh://host/repo', '../src/checkout.ts', 'src\\..\\checkout.ts',
    'org/repo#/src/checkout.ts', 'org/repo#C:checkout.ts', 'org/repo#../src/checkout.ts',
    'src/checkout\u0000.ts']) {
    const issues = check(path);
    assert.equal(issues.length, 1, path);
    assert.equal(issues[0].ruleId, ruleId);
    assert.equal(issues[0].severity, 'warn');
    assert.match(issues[0].message, /checkout\.CMD001.*code_refs\[1\]\.path/);
  }
});

test('admits a one-segment prefix the model declares in repositories and reports an undeclared one', () => {
  const checkWith = (path, repositories) => runChecker({
    entities: [{ id: 'command', displayId: 'checkout.CMD001', type: 'Operation', data: { code_refs: [{ path }] } }],
    relations: [],
    metadata: { repositories },
  }, rules, {}, extensions);
  const declared = checkWith('legacy-app#src/Orders/Checkout.cs', { 'legacy-app': { url: 'https://example.test/legacy-app' } });
  assert.equal(declared.filter(issue => issue.ruleId === ruleId).length, 0);
  const undeclared = checkWith('other-app#src/Orders/Checkout.cs', { 'legacy-app': { url: 'https://example.test/legacy-app' } });
  assert.equal(undeclared.filter(issue => issue.ruleId === ruleId).length, 1);
});

test('rejects dot and parent components on either side of a slash-qualified repository', () => {
  assert.deepEqual(check('org/repo#src/checkout.ts'), []);
  for (const prefix of ['./repo', '../repo', 'org/.', 'org/..']) {
    const issues = check(`${prefix}#src/checkout.ts`);
    assert.equal(issues.length, 1, prefix);
    assert.equal(issues[0].severity, 'warn');
  }
});
