import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { inquiryPinAmbiguous } from './inquiry-pin-ambiguous.mjs';

const INQUIRY_ID = 'delivery-motivation.yaml-delivery.INQ002';
const inquiry = (affects) => ({ id: INQUIRY_ID, displayId: 'delivery.INQ002', type: 'Inquiry', data: { id: 'delivery.INQ002', affects } });
const PROCESSES = [
  { id: 'delivery-story.yaml-delivery.PRC001', displayId: 'delivery.PRC001', type: 'Process', data: {} },
  { id: 'delivery-story.yaml-delivery.PRC002', displayId: 'delivery.PRC002', type: 'Process', data: {} },
];
const placeholder = (ref, candidates) => ({
  id: `missing-${ref.replace(/[^a-zA-Z0-9]/g, '-')}`,
  displayId: ref,
  type: 'Missing',
  data: candidates ? { unresolvedRef: ref, ambiguous: true, candidates } : { unresolvedRef: ref },
});
const pin = (target) => ({ id: `${INQUIRY_ID}--inquiry_affects--${target.id}`, source: INQUIRY_ID, target: target.id, type: 'inquiry_affects' });

const AMBIGUOUS = placeholder('delivery.PA004', PROCESSES.map((process) => process.id));
const MISSING = placeholder('IR999');

test('an element ref drawn to an ambiguous placeholder is reported, naming the declaring elements', () => {
  const model = { entities: [...PROCESSES, AMBIGUOUS], relations: [pin(AMBIGUOUS)] };
  assert.deepEqual(inquiryPinAmbiguous(model, inquiry({ element_refs: ['delivery.PA004'] })), {
    ok: false,
    context: { ids: 'delivery.PA004', candidates: 'delivery.PRC001, delivery.PRC002' },
  });
});

test('silent for an id nobody declares: that is a cross-reference error, not an ambiguity', () => {
  const model = { entities: [MISSING], relations: [pin(MISSING)] };
  assert.deepEqual(inquiryPinAmbiguous(model, inquiry({ element_refs: ['IR999'] })), { ok: true });
});

test('silent for an ambiguous id a kind list also names: it is that list\'s pin', () => {
  const model = { entities: [...PROCESSES, AMBIGUOUS], relations: [pin(AMBIGUOUS)] };
  assert.deepEqual(inquiryPinAmbiguous(model, inquiry({ element_refs: ['delivery.PA004'], process_activity_refs: ['delivery.PA004'] })), { ok: true });
});

test('silent for a placeholder another inquiry draws', () => {
  const model = { entities: [...PROCESSES, AMBIGUOUS], relations: [{ ...pin(AMBIGUOUS), source: 'other' }] };
  assert.deepEqual(inquiryPinAmbiguous(model, inquiry({ element_refs: ['delivery.PA004'] })), { ok: true });
});

test('silent for an inquiry with no element_refs and for an entity outside the five concern types', () => {
  assert.deepEqual(inquiryPinAmbiguous({ entities: [], relations: [] }, inquiry({ concept_refs: ['delivery.CN001'] })), { ok: true });
  assert.deepEqual(inquiryPinAmbiguous({ entities: [], relations: [] }, { type: 'Concept', data: { affects: { element_refs: ['PA004'] } } }), { ok: true });
});

test('the built risk edge reports an activity id declared by two processes', async () => {
  const producerSource = new URL('../model-builder/src/extraction/relations/affects.ts', import.meta.url);
  const publicBuild = new URL('../../model-builder/dist/extraction/relations/affects.js', import.meta.url);
  const inProducer = existsSync(producerSource);
  const unregister = inProducer ? (await import('tsx/esm/api')).register() : undefined;
  try {
    const moduleUrl = inProducer ? producerSource : publicBuild;
    const { extractAffectsRelations } = await import(moduleUrl.href);
    const risk = {
      id: 'motivation.yaml-RSK001',
      displayId: 'RSK001',
      type: 'Risk',
      data: { id: 'RSK001', affects: { element_refs: ['delivery.PA004'] } },
    };
    const processes = PROCESSES.map(process => ({
      ...process,
      data: { activities: [{ id: 'delivery.PA004' }] },
    }));
    const currentEntities = [risk, ...processes];
    const placeholders = new Map();
    const relations = extractAffectsRelations(currentEntities, placeholders).map(edge => ({
      type: edge.type,
      source: edge.source_entity_id,
      target: edge.target_entity_id,
    }));
    assert.equal(relations[0]?.type, 'risk_affects');
    const model = { entities: [...currentEntities, ...placeholders.values()], relations };
    assert.deepEqual(inquiryPinAmbiguous(model, risk), {
      ok: false,
      context: { ids: 'delivery.PA004', candidates: 'delivery.PRC001, delivery.PRC002' },
    });
  } finally {
    unregister?.();
  }
});
