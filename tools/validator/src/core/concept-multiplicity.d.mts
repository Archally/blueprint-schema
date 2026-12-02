export interface ConceptEndBound {
  /** Omitted when the spelling leaves the minimum unstated. */
  minimum?: 0 | 1;
  maximum: 1 | 'many';
}

export type ConceptMultiplicity =
  | { status: 'absent' }
  | { status: 'unsupported' }
  | { status: 'supported'; source?: ConceptEndBound; target?: ConceptEndBound };

export function interpretCardinality(raw: unknown): ConceptMultiplicity;
interface ConceptEndClaims {
  source?: ConceptEndBound | undefined;
  target?: ConceptEndBound | undefined;
}
export function compareInverseBounds(forward?: ConceptEndClaims, reverse?: ConceptEndClaims): {
  sourceDisagrees: boolean;
  targetDisagrees: boolean;
  source: ConceptEndBound | undefined;
  target: ConceptEndBound | undefined;
};
export function containmentIsQualified(row: Record<string, unknown> | undefined): boolean;
export function interpretConceptMultiplicity(cardinality: unknown, subjectCardinality: unknown): {
  cardinality: unknown;
  subjectCardinality: unknown;
  source: ConceptEndBound | undefined;
  target: ConceptEndBound | undefined;
  unsupportedCardinality: boolean;
  unsupportedSubject: boolean;
  contradictorySubject: boolean;
};
