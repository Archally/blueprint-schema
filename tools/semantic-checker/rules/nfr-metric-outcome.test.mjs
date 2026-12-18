import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as nfr from './nfr-fields.mjs';
import { requirementWithoutMetric } from './requirement-without-metric.mjs';

test('distinguishes omitted, unresolved, ambiguous and resolved metric evidence', () => {
  const subject = { id: 'slo', type: 'SLO', data: { metric: 'MT001' } };
  const metric = { id: 'measure', type: 'Metric', data: { id: 'MT001' } };
  const second = { ...metric, id: 'other' };
  const placeholder = { id: 'missing', type: 'Missing', data: { ambiguous: true, candidates: ['measure', 'other'] } };
  const link = { type: 'slo_metric', source: subject.id, target: metric.id };
  const clean = { entities: [subject, metric], relations: [link] };
  const missing = { ...clean, relations: [] };
  const ambiguous = { entities: [subject, metric, second, placeholder], relations: [{ ...link, target: placeholder.id }] };

  assert.deepEqual(nfr.requirementMetricEvidence(subject, clean), { status: 'resolved', metric });
  assert.deepEqual(nfr.requirementMetricEvidence({ ...subject, data: {} }, missing), { status: 'absent' });
  assert.deepEqual(nfr.requirementMetricEvidence(subject, missing), { status: 'unresolved', reference: 'MT001' });
  assert.deepEqual(nfr.requirementMetricEvidence(subject, ambiguous),
    { status: 'ambiguous', reference: 'MT001', candidates: [metric, second] });
  assert.match(requirementWithoutMetric(ambiguous, subject).context.finding, /2 entities/);
});
