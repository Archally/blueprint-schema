// Dependency-free interpretation shared by validation and the glossary.
const singleBounds = new Map([
  ['1', { minimum: 1, maximum: 1 }],
  ['1..1', { minimum: 1, maximum: 1 }],
  ['0..1', { minimum: 0, maximum: 1 }],
  ['0..*', { minimum: 0, maximum: 'many' }],
  ['1..*', { minimum: 1, maximum: 'many' }],
  ['*', { maximum: 'many' }],
]);

function singleEndBound(raw) {
  const bound = singleBounds.get(raw);
  return bound === undefined ? undefined : { ...bound };
}

export function interpretCardinality(raw) {
  if (raw === undefined) {
    return { status: 'absent' };
  }
  const target = singleEndBound(raw);
  if (target !== undefined) {
    return { status: 'supported', target };
  }
  const ratio = typeof raw === 'string' ? /^([1*]):([1*])$/u.exec(raw) : null;
  if (ratio === null) {
    return { status: 'unsupported' };
  }
  return {
    status: 'supported',
    source: { maximum: ratio[1] === '1' ? 1 : 'many' },
    target: { maximum: ratio[2] === '1' ? 1 : 'many' },
  };
}

function boundsDisagree(left, right) {
  if (left === undefined) {
    return false;
  }
  if (right === undefined) {
    return false;
  }
  if (left.maximum !== right.maximum) {
    return true;
  }
  return left.minimum !== undefined
    && right.minimum !== undefined
    && left.minimum !== right.minimum;
}

/** Compare inverse rows after aligning their claims in the forward row's endpoint order. */
export function compareInverseBounds(forward, reverse) {
  return {
    sourceDisagrees: boundsDisagree(forward?.source, reverse?.target),
    targetDisagrees: boundsDisagree(forward?.target, reverse?.source),
    source: knownBound(forward?.source, reverse?.target),
    target: knownBound(forward?.target, reverse?.source),
  };
}

function knownBound(left, right) {
  return left?.minimum !== undefined ? left : right ?? left;
}

/** Interpret one declaration, retaining raw values and reason when it cannot establish equivalence. */
export function interpretConceptMultiplicity(cardinality, subjectCardinality) {
  const objectClaim = interpretCardinality(cardinality);
  const explicitSubject = singleEndBound(subjectCardinality);
  const contradictorySubject = boundsDisagree(explicitSubject, objectClaim.source);
  return {
    cardinality,
    subjectCardinality,
    source: contradictorySubject ? undefined : knownBound(explicitSubject, objectClaim.source),
    target: objectClaim.target,
    unsupportedCardinality: objectClaim.status === 'unsupported',
    unsupportedSubject: subjectCardinality !== undefined && explicitSubject === undefined,
    contradictorySubject,
  };
}

const unqualifiedFields = new Set(['predicate', 'object', 'cardinality', 'subject_cardinality', 'description']);

export function containmentIsQualified(row) {
  return Object.keys(row ?? {}).some(field =>
    !unqualifiedFields.has(field)
    && !(field === 'properties'
      && row.properties !== null
      && typeof row.properties === 'object'
      && !Array.isArray(row.properties)
      && Object.keys(row.properties).length === 0));
}
