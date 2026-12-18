import { test } from 'node:test';
import assert from 'node:assert/strict';
import { organizationInverseDuplicate, partyRelationConsistency } from './party-relation-consistency.mjs';

const party = (id, relations, extra = {}) => ({
  id: `merged-${id}`, type: 'Party', data: { id, relations, ...extra },
});
const link = (type, party_ref, about) => ({ type, party_ref, about });
const verdict = (check, entities) => entities.map((subject) => check({ entities }, subject)).filter(({ ok }) => !ok);

test('the inverse on the same subject repeats a supply relationship across merged parties', () => {
  const first = party('PRT001', [
    link('supplier_to', 'PRT002', 'Parts'),
    link('supplier_to', 'PRT002', 'Repairs'),
  ], { _sources: ['shop.arch.yaml', 'shop.organization.yaml'] });
  const clean = party('PRT002', [link('customer_of', 'PRT001', 'Training')]);
  const broken = party('PRT002', [link('customer_of', 'PRT001', 'Repairs')]);
  assert.deepEqual(verdict(organizationInverseDuplicate, [first, clean]), []);
  assert.deepEqual(verdict(organizationInverseDuplicate, [first, broken]), [{
    ok: false, context: {
      pairs: 'PRT001 supplier_to PRT002 and PRT002 customer_of PRT001 on "Repairs"',
      sources: ' Check relations in shop.organization.yaml.',
    },
  }]);
  assert.deepEqual(verdict(organizationInverseDuplicate, [first, party('PRT002', [
    link('supplier_to', 'PRT001', 'Parts'),
  ])]), []);
});

test('the same subject may be unstated on both ends; ambiguous ids establish no inverse', () => {
  const first = party('PRT001', [link('supplier_to', 'PRT002')]);
  const second = party('PRT002', [link('customer_of', 'PRT001')]);
  assert.equal(verdict(organizationInverseDuplicate, [first, second]).length, 1);
  assert.deepEqual(verdict(organizationInverseDuplicate, [first, second, {
    ...second, id: 'different-handle',
  }]), []);
});

test('a closing subsidiary claim makes an ownership chain circular', () => {
  const first = party('PRT001', [link('subsidiary_of', 'PRT002')]);
  const second = party('PRT002', [link('subsidiary_of', 'PRT003')]);
  const clean = party('PRT003', [link('partner_of', 'PRT001')]);
  const broken = party('PRT003', [link('subsidiary_of', 'PRT001')]);
  assert.deepEqual(verdict(partyRelationConsistency, [first, second, clean]), []);
  assert.deepEqual(verdict(partyRelationConsistency, [first, second, broken]), [{
    ok: false, context: { parties: 'PRT001, PRT002, PRT003', sources: '' },
  }]);
  assert.equal(verdict(partyRelationConsistency, [first, party('PRT002', [
    link('subsidiary_of', 'PRT001'),
  ])]).length, 1);
});
