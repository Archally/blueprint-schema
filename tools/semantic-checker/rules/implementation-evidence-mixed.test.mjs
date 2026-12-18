import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';

const ruleId = 'implementation-evidence-mixed';
const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === ruleId);
const extensions = await loadExtensions(rules);
const check = (data, metadata) => runChecker({
  entities: [{ id: 'command', displayId: 'checkout.CMD001', type: 'Operation', data }],
  relations: [],
  metadata,
}, rules, {}, extensions);
const positive = { path: 'src/checkout.ts', role: 'implementation' };
const gap = { path: 'src/checkout-audit.ts', role: 'gap' };

test('compares positive implementation evidence with a separately authored gap', () => {
  const clean = { implementation: 'as-is', code_refs: [positive] };
  assert.deepEqual(check(clean), []);
  const issues = check({ ...clean, code_refs: [positive, gap] });
  assert.equal(issues.length, 1);
  assert.equal(issues[0].ruleId, ruleId);
  assert.equal(issues[0].severity, 'warn');
  assert.match(issues[0].message, /checkout\.CMD001.*code_refs\[0\].*code_refs\[1\]/);
});

test('allows partial implementation, planned plus gap, and invalid paths as a separate advisory', () => {
  assert.deepEqual(check({ implementation: 'wip', code_refs: [positive, gap] }), []);
  assert.deepEqual(check({ code_refs: [{ ...positive, role: 'planned' }, gap] }), []);
  assert.deepEqual(check({ code_refs: [{ ...positive, path: '../checkout.ts' }, gap] }), []);
});

test('compares IaC locators as evidence without treating them as code paths', () => {
  const iac_refs = [{ locator: 'module.service:resource', role: 'defines' }];
  const issues = check({ iac_refs, code_refs: [gap] });
  assert.equal(issues.length, 1);
  assert.match(issues[0].message, /iac_refs\[0\].*code_refs\[0\]/);
});

test('uses a declared short repository prefix as evidence against a gap', () => {
  const data = { code_refs: [{ ...positive, path: 'legacy-app#src/checkout.ts' }, gap] };
  assert.deepEqual(check(data, { repositories: {} }), []);
  const issues = check(data, { repositories: { 'legacy-app': { url: 'https://example.test/legacy-app' } } });
  assert.equal(issues.length, 1);
  assert.equal(issues[0].ruleId, ruleId);
  assert.equal(issues[0].severity, 'warn');
});
