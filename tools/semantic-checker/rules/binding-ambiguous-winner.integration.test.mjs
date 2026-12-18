import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadExtensions, loadRules, runChecker } from '@archally/semantic-checker';
import { stringify } from 'yaml';

const publicSchemas = new URL('../../../schema/v2.8/', import.meta.url);
const publicLayout = existsSync(publicSchemas);
const schemas = publicLayout ? publicSchemas : new URL('../../v2.8/schema/', import.meta.url);
const validator = publicLayout
  ? new URL('../../validator/src/core/validate.mjs', import.meta.url)
  : new URL('../validator/core/validate.mjs', import.meta.url);
const { validateModelTexts } = await import(validator.href);
const registryModule = new URL('./schema-registry.mjs', validator);
const { loadSchemaRegistry } = await import(registryModule.href);
const { registry } = loadSchemaRegistry(fileURLToPath(schemas));

const builder = publicLayout
  ? await import('@archally/blueprint-schema/model')
  : await import('@blueprint-viewer/core');
const loader = publicLayout ? builder : await import('@blueprint-viewer/core/browser');
const adapter = publicLayout
  ? await import(new URL('../dist/adapter.js', import.meta.url).href)
  : await import('@archally/cli-shared');

const fixture = JSON.parse(readFileSync(new URL('./binding-ambiguous-winner.fixture.json', import.meta.url), 'utf8'));
const rules = await loadRules(fileURLToPath(new URL('./binding-ambiguous-winner.yaml', import.meta.url)));
const extensions = await loadExtensions(rules);

function check(documents) {
  const snapshot = Object.entries(documents).map(([relFile, data]) => ({ relFile, text: stringify(data) }));
  const validation = validateModelTexts({ registry, files: snapshot, schemaVersion: '2.8' });
  assert.deepEqual(validation.schemaErrors, []);
  assert.deepEqual(validation.crossErrors, []);

  const files = new Map(snapshot.map(({ relFile, text }) => [relFile, text]));
  const { documentsByType } = loader.loadFromMap(files);
  const model = adapter.toCheckableModel(builder.buildBlueprintModel(documentsByType));
  return runChecker(model, rules, {}, extensions);
}

test('reports one finding when equally specific bindings select different databases', () => {
  const findings = check(fixture);
  assert.deepEqual(findings.map(({ ruleId, severity, message }) => ({ ruleId, severity, message })), [{
    ruleId: 'binding-ambiguous-winner',
    severity: 'warn',
    message: 'Service "Order API" (unnamed) has ambiguous effective bindings for need "orders-db" in "ENV001": BND001, BND002 differ in resource_ref.',
  }]);
});

test('accepts a binding selected by its environment scope over a default', () => {
  const resolved = structuredClone(fixture);
  delete resolved['infrastructure.yaml'].bindings[1].environment_ref;
  assert.deepEqual(check(resolved), []);
});
