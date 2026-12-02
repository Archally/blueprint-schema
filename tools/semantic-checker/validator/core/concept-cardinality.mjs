import { detectSchemaType } from './schema-types.mjs';
import { compareInverseBounds, containmentIsQualified, interpretConceptMultiplicity } from './concept-multiplicity.mjs';

export const CONCEPT_CARDINALITY_RULE = 'concept-cardinality';

function records(value) {
  return Array.isArray(value) ? value : [];
}

function occurrences(declarations, byId) {
  const rows = [];
  for (const declaration of declarations) {
    const { data, type, path } = declaration;
    if (type === 'Association') {
      rows.push({ declaration, row: data, path, from: data.subject, to: data.object });
    } else {
      records(data.relationships).forEach((row, index) => {
        if (
          row === null
          || typeof row !== 'object'
          || Array.isArray(row)
        ) {
          return;
        }
        rows.push({ declaration, row, path: `${path}.relationships[${index}]`, from: data.id, to: row.object });
      });
    }
  }
  return rows.map(occurrence => ({
    ...occurrence,
    inline: occurrence.declaration.type === 'Concept',
    source: byId.get(occurrence.from),
    target: byId.get(occurrence.to),
    claims: interpretConceptMultiplicity(occurrence.row.cardinality, occurrence.row.subject_cardinality),
  }));
}

function witness({ declaration, row, path }) {
  const fields = ['cardinality', 'subject_cardinality']
    .filter(field => row[field] !== undefined)
    .map(field => `${field}=${JSON.stringify(row[field])}`);
  return `${declaration.file}:${path} (${row.predicate}) ${fields.join(', ')}`.trimEnd();
}

function evaluate(declarations) {
  const byId = new Map();
  for (const declaration of declarations) {
    if (declaration.type !== 'Concept') {
      continue;
    }
    const id = declaration.data.id;
    byId.set(id, byId.has(id) ? null : declaration);
  }

  const warnings = [];
  const candidatesByEnds = new Map();
  function warn(occurrence, message) {
    warnings.push({
      owner: occurrence.declaration.owner,
      file: occurrence.declaration.file,
      rule: CONCEPT_CARDINALITY_RULE,
      message: `[${CONCEPT_CARDINALITY_RULE}] ${message}`,
    });
  }

  for (const occurrence of occurrences(declarations, byId)) {
    const { inline, source, target, from, to, row, claims } = occurrence;
    if (claims.unsupportedSubject) {
      warn(occurrence, `Unsupported subject_cardinality at endpoint ${from}. ${witness(occurrence)}`);
    }
    if (claims.contradictorySubject) {
      warn(occurrence, `Multiplicity disagrees at endpoint ${from}. ${witness(occurrence)}`);
    }
    if (!inline) {
      continue;
    }
    if (
      row.predicate !== 'contains'
      && row.predicate !== 'part-of'
    ) {
      continue;
    }
    if (
      !source
      || !target
      || source === target
    ) {
      continue;
    }
    const key = JSON.stringify([from, to].sort());
    const candidates = candidatesByEnds.get(key) ?? [];
    candidates.push(occurrence);
    candidatesByEnds.set(key, candidates);
  }

  for (const candidates of candidatesByEnds.values()) {
    if (candidates.length !== 2) {
      continue;
    }
    const contains = candidates.find(({ row }) => row.predicate === 'contains');
    const partOf = candidates.find(({ row }) => row.predicate === 'part-of');
    if (
      !contains
      || !partOf
    ) {
      continue;
    }
    if (contains.source !== partOf.target) {
      continue;
    }
    if (
      containmentIsQualified(contains.row)
      || containmentIsQualified(partOf.row)
    ) {
      continue;
    }
    const bounds = compareInverseBounds(contains.claims, partOf.claims);
    const endpoints = [];
    if (bounds.sourceDisagrees) {
      endpoints.push(contains.from);
    }
    if (bounds.targetDisagrees) {
      endpoints.push(contains.to);
    }
    if (endpoints.length > 0) {
      warn(contains, `Multiplicity disagrees at ${endpoints.map(id => `endpoint ${id}`).join(' and ')}. ${witness(contains)}; ${witness(partOf)}`);
    }
  }
  return warnings;
}

function declaration(type, data, file, owner) {
  if (typeof data?.id !== 'string') {
    return [];
  }
  const list = type === 'Concept' ? 'concepts' : 'associations';
  return [{ type, data, file, owner, path: `${list}[id=${encodeURIComponent(data.id)}]` }];
}

export function conceptCardinalityFindings(documents) {
  return evaluate(documents.flatMap(({ relFile, data }) => {
    if (detectSchemaType(relFile) !== 'concepts') {
      return [];
    }
    return [
      ...records(data?.concepts).flatMap(concept => declaration('Concept', concept, relFile)),
      ...records(data?.associations).flatMap(association => declaration('Association', association, relFile)),
    ];
  }));
}

export function conceptCardinalityModelFindings(model) {
  return evaluate(model.entities.flatMap(({ id, data, fileOrigin, type }) => {
    if (
      type !== 'Concept'
      && type !== 'Association'
    ) {
      return [];
    }
    return declaration(type, data, fileOrigin ?? '(model)', id);
  }));
}
