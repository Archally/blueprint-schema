import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';

const ruleId = 'retention-total-shorter';
const rules = (await loadRules(fileURLToPath(new URL('.', import.meta.url))))
  .filter(rule => rule.id === ruleId);
const extensions = await loadExtensions(rules);
const check = (period, total_period, type = 'InfraResource') => {
  const retention = { period, total_period, basis: 'configured' };
  const data = type === 'InfraResource' ? { telemetry_roles: { store: { retention } } } : { retention };
  return runChecker({
    entities: [{ id: 'store', displayId: 'IR019', type, data }], relations: [],
  }, rules, {}, extensions);
};

test('compares store retention only when the two period units are comparable', () => {
  assert.deepEqual(check('14d', '3w'), []);
  assert.deepEqual(check('14d', '2w'), []);
  assert.deepEqual(check('14d', '1y'), []);
  assert.deepEqual(check('1y', '364d'), []);
  assert.deepEqual(check('14d', undefined), []);
  const issues = check('14d', '1w');
  assert.equal(issues.length, 1);
  assert.equal(issues[0].ruleId, ruleId);
  assert.equal(issues[0].severity, 'warn');
  assert.match(issues[0].message, /telemetry_roles\.store\.retention\.total_period.*1w.*14d/);
});

test('compares stream retention in calendar years or fixed hours without rounding', () => {
  assert.equal(check('2y', '1y', 'TelemetryStream').length, 1);
  assert.equal(check('9007199254740993h', '9007199254740992h', 'TelemetryStream').length, 1);
  assert.deepEqual(check('24h', '1d', 'TelemetryStream'), []);
});
