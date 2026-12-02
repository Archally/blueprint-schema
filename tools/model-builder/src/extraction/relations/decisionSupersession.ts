/**
 * Which decision replaces which - one computation, with no dependencies.
 *
 * A replacement is one directed pair, from the newer decision to the older one it replaces. The
 * replacing decision states it in `links.supersedes`. The older decision may also state it in
 * `links.superseded_by`, which is accepted and deprecated: the same pair read from the other end.
 * Every reader takes the pair from this function, so the graph, the validator and every rendering
 * agree on which decisions are linked and on who stated the link.
 *
 * Both lists are read and every entry is resolved by the caller's resolution function, which answers
 * with the handle of exactly one decision, or says the reference is ambiguous or unresolved. Pairs
 * are compared by resolved handles, never by spelling, so `DC001` written in one list and the same
 * decision's handle reached through another spelling are one pair.
 *
 * Each resolved pair appears once, with its provenance:
 *
 * - `supersedes` - stated by the newer decision only;
 * - `both` - stated by both ends;
 * - `superseded_by` - stated by the older decision only: a compatibility link, still read, which the
 *   validator reports so the author can state it on the newer decision instead.
 *
 * A decision naming itself relates nothing and draws no pair; it is reported as a contradiction, as
 * are two decisions that each replace the other (both pairs are kept, because neither statement can
 * be preferred). A longer cycle is kept as stated and is not reported here. A reference that does not
 * resolve to exactly one decision draws no pair and is listed with its status; the reference check
 * reports it.
 *
 * The effective lists give each decision's links in both directions: the entries it states itself,
 * in their written order and spelling, then the links stated only by the other end, ordered by the
 * other decision's id. Nothing here changes its input.
 *
 * The model builder imports this module as TypeScript; the zero-build validator runs a generated
 * plain-ESM copy of it, so the two cannot pair decisions differently.
 */

/** One decision as the caller holds it: its resolved handle, declared id and the two raw lists. */
export interface SupersessionDecision {
  /** The handle the caller's resolution function answers with for this decision. */
  handle: string;
  /** The decision's declared id, exactly as written. */
  id: string;
  /** `links.supersedes` as written; anything that is not a list of strings states nothing. */
  supersedes?: unknown;
  /** `links.superseded_by` as written; anything that is not a list of strings states nothing. */
  superseded_by?: unknown;
}

/** The caller's resolution of one reference, in the shape the shared resolution function answers. */
export type SupersessionResolution =
  | { status: 'resolved'; handle: string }
  | { status: 'ambiguous'; handles: string[] }
  | { status: 'unresolved' };

/** Which end stated a pair. */
export type SupersessionProvenance = 'supersedes' | 'superseded_by' | 'both';

/** One directed replacement, from the newer decision to the older one. */
export interface SupersessionPair {
  newer: string;
  older: string;
  provenance: SupersessionProvenance;
  /** The spellings the newer decision wrote in `supersedes`, in written order; empty when it wrote none. */
  supersedes: string[];
  /** The spellings the older decision wrote in `superseded_by`, in written order; empty when it wrote none. */
  superseded_by: string[];
}

/** One effective link as a reader shows it from one end. */
export interface SupersessionLink {
  /** The other decision's handle. */
  handle: string;
  /** The spelling this end wrote, or the other decision's declared id when this end wrote none. */
  id: string;
  provenance: SupersessionProvenance;
}

/** A decision's links in both directions. */
export interface EffectiveSupersession {
  /** Decisions this one replaces. */
  supersedes: SupersessionLink[];
  /** Decisions that replace this one. */
  superseded_by: SupersessionLink[];
}

/** A statement no reading can satisfy. */
export type SupersessionContradiction =
  | { kind: 'self'; handle: string; field: 'supersedes' | 'superseded_by'; reference: string }
  | { kind: 'mutual'; handles: [string, string] };

/** An entry that names no single decision. */
export interface SupersessionUnresolved {
  declarer: string;
  field: 'supersedes' | 'superseded_by';
  index: number;
  reference: string;
  status: 'ambiguous' | 'unresolved';
  /** The handles an ambiguous reference names, sorted. */
  candidates?: string[];
}

export interface DecisionSupersession {
  /** Every resolved pair once, ordered by newer handle, then older handle. */
  pairs: SupersessionPair[];
  /** The pairs only the older decision states. */
  reverseOnly: SupersessionPair[];
  contradictions: SupersessionContradiction[];
  unresolved: SupersessionUnresolved[];
  /** Each decision's effective links; a decision with none in either direction is absent. */
  effective: Map<string, EffectiveSupersession>;
}

const byCodeUnit = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

function writtenList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === 'string' && entry.length > 0);
}

/** Pair every decision with the decisions it replaces and is replaced by. */
export function resolveDecisionSupersession(
  decisions: readonly SupersessionDecision[],
  resolve: (reference: string) => SupersessionResolution,
): DecisionSupersession {
  const declaredId = new Map<string, string>();
  for (const decision of decisions) {
    if (!declaredId.has(decision.handle)) declaredId.set(decision.handle, decision.id);
  }
  const idOf = (handle: string): string => declaredId.get(handle) ?? handle;

  const pairs = new Map<string, SupersessionPair>();
  const contradictions: SupersessionContradiction[] = [];
  const unresolved: SupersessionUnresolved[] = [];
  const selfSeen = new Set<string>();
  /** Per decision and field: the resolved handles in written order, each once, with the first spelling. */
  const written = new Map<string, { supersedes: Map<string, string>; superseded_by: Map<string, string> }>();

  const pairKey = (newer: string, older: string): string => `${newer}\u0000${older}`;
  const addPair = (newer: string, older: string, field: 'supersedes' | 'superseded_by', spelling: string): void => {
    const key = pairKey(newer, older);
    let pair = pairs.get(key);
    if (!pair) {
      pair = { newer, older, provenance: field, supersedes: [], superseded_by: [] };
      pairs.set(key, pair);
    }
    if (!pair[field].includes(spelling)) pair[field].push(spelling);
    if (pair.provenance !== field) pair.provenance = 'both';
  };

  for (const decision of decisions) {
    const own = { supersedes: new Map<string, string>(), superseded_by: new Map<string, string>() };
    written.set(decision.handle, own);
    for (const field of ['supersedes', 'superseded_by'] as const) {
      writtenList(decision[field]).forEach((reference, index) => {
        const resolution = resolve(reference);
        if (resolution.status !== 'resolved') {
          unresolved.push({
            declarer: decision.handle, field, index, reference, status: resolution.status,
            ...(resolution.status === 'ambiguous' ? { candidates: [...resolution.handles].sort(byCodeUnit) } : {}),
          });
          return;
        }
        const other = resolution.handle;
        if (other === decision.handle) {
          const key = `${decision.handle}\u0000${field}`;
          if (!selfSeen.has(key)) {
            selfSeen.add(key);
            contradictions.push({ kind: 'self', handle: decision.handle, field, reference });
          }
          return;
        }
        if (!own[field].has(other)) own[field].set(other, reference);
        if (field === 'supersedes') addPair(decision.handle, other, field, reference);
        else addPair(other, decision.handle, field, reference);
      });
    }
  }

  const ordered = [...pairs.values()].sort((left, right) => byCodeUnit(left.newer, right.newer) || byCodeUnit(left.older, right.older));

  for (const pair of ordered) {
    if (byCodeUnit(pair.newer, pair.older) < 0 && pairs.has(pairKey(pair.older, pair.newer))) {
      contradictions.push({ kind: 'mutual', handles: [pair.newer, pair.older] });
    }
  }

  const effective = new Map<string, EffectiveSupersession>();
  const entryOf = (handle: string): EffectiveSupersession => {
    let entry = effective.get(handle);
    if (!entry) effective.set(handle, entry = { supersedes: [], superseded_by: [] });
    return entry;
  };
  const provenanceOf = (newer: string, older: string): SupersessionProvenance => pairs.get(pairKey(newer, older))!.provenance;
  // The entries each end states itself, in written order and spelling.
  for (const decision of decisions) {
    const own = written.get(decision.handle);
    if (!own) continue;
    for (const [older, spelling] of own.supersedes) {
      entryOf(decision.handle).supersedes.push({ handle: older, id: spelling, provenance: provenanceOf(decision.handle, older) });
    }
    for (const [newer, spelling] of own.superseded_by) {
      entryOf(decision.handle).superseded_by.push({ handle: newer, id: spelling, provenance: provenanceOf(newer, decision.handle) });
    }
  }
  // Then the links only the other end states, by the other decision's declared id.
  const byOtherId = (left: SupersessionLink, right: SupersessionLink): number => byCodeUnit(left.id, right.id) || byCodeUnit(left.handle, right.handle);
  const derivedSupersedes = new Map<string, SupersessionLink[]>();
  const derivedSupersededBy = new Map<string, SupersessionLink[]>();
  for (const pair of ordered) {
    if (!written.get(pair.newer)?.supersedes.has(pair.older)) {
      const list = derivedSupersedes.get(pair.newer) ?? [];
      list.push({ handle: pair.older, id: idOf(pair.older), provenance: pair.provenance });
      derivedSupersedes.set(pair.newer, list);
    }
    if (!written.get(pair.older)?.superseded_by.has(pair.newer)) {
      const list = derivedSupersededBy.get(pair.older) ?? [];
      list.push({ handle: pair.newer, id: idOf(pair.newer), provenance: pair.provenance });
      derivedSupersededBy.set(pair.older, list);
    }
  }
  for (const [handle, links] of [...derivedSupersedes].sort(([left], [right]) => byCodeUnit(left, right))) {
    entryOf(handle).supersedes.push(...links.sort(byOtherId));
  }
  for (const [handle, links] of [...derivedSupersededBy].sort(([left], [right]) => byCodeUnit(left, right))) {
    entryOf(handle).superseded_by.push(...links.sort(byOtherId));
  }

  return {
    pairs: ordered,
    reverseOnly: ordered.filter((pair) => pair.provenance === 'superseded_by'),
    contradictions,
    unresolved,
    effective,
  };
}
