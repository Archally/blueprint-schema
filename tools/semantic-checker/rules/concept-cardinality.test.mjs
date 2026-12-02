import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadRules, loadExtensions, runChecker } from '@archally/semantic-checker';
import { conceptCardinalityFindings } from '../validator/core/concept-cardinality.mjs';

const ruleId = 'concept-cardinality';
const directory = fileURLToPath(new URL('.', import.meta.url));

test('reports document-identical warning witnesses on the contains owner and named association', async () => {
  const whole = {
    id: 'whole.CN001',
    relationships: [{ predicate: 'contains', object: 'parts.CN002', cardinality: '1:*' }],
  };
  const part = {
    id: 'parts.CN002',
    relationships: [{ predicate: 'part-of', object: whole.id, cardinality: '0..*' }],
  };
  const association = {
    id: 'ASC001', subject: whole.id, object: part.id, predicate: 'uses', subject_cardinality: '1:*',
  };
  const wholeFile = 'whole/concepts.yaml';
  const partFile = 'parts/concepts.yaml';
  const rules = (await loadRules(directory)).filter(rule => rule.id === ruleId);
  const extensions = await loadExtensions(rules);
  const expected = conceptCardinalityFindings([
    { relFile: wholeFile, data: { concepts: [whole], associations: [association] } },
    { relFile: partFile, data: { concepts: [part] } },
  ]);

  const issues = runChecker({
    entities: [
      { id: 'whole', type: 'Concept', fileOrigin: wholeFile, data: whole },
      { id: 'part', type: 'Concept', fileOrigin: partFile, data: part },
      { id: 'association', type: 'Association', fileOrigin: wholeFile, data: association },
    ],
    relations: [],
  }, rules, {}, extensions);

  assert.equal(rules.length, 1);
  assert.equal(expected.length, 2);
  assert.equal(issues.length, 2);
  assert.deepEqual(issues.map(({ ruleId, severity, file, message }) => ({
    ruleId, severity, file, message,
  })).sort((left, right) => left.message.localeCompare(right.message)),
  expected.map(({ rule, file, message }) => ({
    ruleId: rule, severity: 'warn', file, message,
  })).sort((left, right) => left.message.localeCompare(right.message)));
});
