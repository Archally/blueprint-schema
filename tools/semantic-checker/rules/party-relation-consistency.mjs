import { detectSchemaType } from '../validator/core/schema-types.mjs';
import { indexDeclarations, resolveReference } from '../validator/core/ref-resolve.mjs';
import { stronglyConnectedComponents } from './goal-requires-cycle.mjs';

const cache = new WeakMap();

function organizationSources(parties) {
  const sources = parties.flatMap((party) => Array.isArray(party?.data?._sources)
    ? party.data._sources
    : [party?.fileOrigin]);
  return sources.filter((file) => typeof file === 'string' && detectSchemaType(file) === 'organization');
}

function sourceAdvice(files) {
  const sources = [...new Set(files)].sort();
  return sources.length === 0 ? '' : ` Check relations in ${sources.join(', ')}.`;
}

/**
 * Read the merged Party payload. Graph edges can coalesce rows with the same type and target,
 * so their data cannot establish which distinct subjects the author supplied.
 */
function partyRelations(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const parties = (model.entities ?? []).filter(({ type }) => type === 'Party');
  const references = indexDeclarations(parties.map((party) => ({ id: party.data?.id, handle: party.id })));
  const byHandle = new Map(parties.map((party) => [party.id, party]));
  const label = new Map(parties.map((party) => [party.id, party.data?.id ?? party.id]));
  const ownership = new Map();
  const supplies = new Map();
  const receives = new Set();
  for (const party of parties) {
    const rows = party.data?.relations;
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      const resolved = resolveReference(references, row?.party_ref);
      if (resolved.status !== 'resolved' || resolved.handle === party.id) continue;
      const target = resolved.handle;
      const about = typeof row.about === 'string' ? row.about : '';
      // Keep orientation: the supplier is first and the customer is second for either spelling.
      if (row.type === 'supplier_to') {
        supplies.set(JSON.stringify([party.id, target, about]), { supplier: party.id, customer: target, about });
      } else if (row.type === 'customer_of') {
        receives.add(JSON.stringify([target, party.id, about]));
      } else if (row.type === 'subsidiary_of') {
        const owners = ownership.get(party.id) ?? new Set();
        owners.add(target);
        ownership.set(party.id, owners);
      }
    }
  }

  const duplicates = new Map();
  for (const [key, { supplier, customer, about }] of supplies) {
    if (!receives.has(key)) continue;
    const pairs = duplicates.get(supplier) ?? [];
    const scope = about ? ` on ${JSON.stringify(about)}` : '';
    pairs.push({
      description: `${label.get(supplier)} supplier_to ${label.get(customer)} and ${label.get(customer)} customer_of ${label.get(supplier)}${scope}`,
      files: organizationSources([byHandle.get(supplier), byHandle.get(customer)]),
    });
    duplicates.set(supplier, pairs);
  }

  const cycles = new Map();
  const adjacency = new Map([...ownership].map(([party, owners]) => [party, [...owners]]));
  for (const component of stronglyConnectedComponents([...ownership.keys()], adjacency)) {
    if (component.length < 2) continue;
    const members = component.sort((left, right) =>
      label.get(left).localeCompare(label.get(right), 'en') || left.localeCompare(right, 'en'));
    cycles.set(members[0], {
      parties: members.map((party) => label.get(party)).join(', '),
      sources: sourceAdvice(organizationSources(members.map((party) => byHandle.get(party)))),
    });
  }
  const findings = { duplicates, cycles };
  cache.set(model, findings);
  return findings;
}

export function partyRelationConsistency(model, subject) {
  const cycle = partyRelations(model).cycles.get(subject.id);
  if (!cycle) return { ok: true };
  return { ok: false, context: cycle };
}

export function organizationInverseDuplicate(model, subject) {
  const pairs = partyRelations(model).duplicates.get(subject.id);
  if (!pairs) return { ok: true };
  return { ok: false, context: {
    pairs: pairs.map(({ description }) => description).sort().join('; '),
    sources: sourceAdvice(pairs.flatMap(({ files }) => files)),
  } };
}
