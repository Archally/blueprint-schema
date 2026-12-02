// GENERATED - do not edit.
// Emitted by tsc from the model builder's src/extraction/relations/decisionSupersession.ts.
// That TypeScript module is the single implementation: the model builder imports it, and this
// plain-ESM copy is what the zero-build validator runs, so the two cannot disagree. Editing this
// file makes them disagree; change the TypeScript module and regenerate this copy.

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
const byCodeUnit = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
function writtenList(value) {
    if (!Array.isArray(value))
        return [];
    return value.filter((entry) => typeof entry === 'string' && entry.length > 0);
}
/** Pair every decision with the decisions it replaces and is replaced by. */
export function resolveDecisionSupersession(decisions, resolve) {
    const declaredId = new Map();
    for (const decision of decisions) {
        if (!declaredId.has(decision.handle))
            declaredId.set(decision.handle, decision.id);
    }
    const idOf = (handle) => declaredId.get(handle) ?? handle;
    const pairs = new Map();
    const contradictions = [];
    const unresolved = [];
    const selfSeen = new Set();
    /** Per decision and field: the resolved handles in written order, each once, with the first spelling. */
    const written = new Map();
    const pairKey = (newer, older) => `${newer}\u0000${older}`;
    const addPair = (newer, older, field, spelling) => {
        const key = pairKey(newer, older);
        let pair = pairs.get(key);
        if (!pair) {
            pair = { newer, older, provenance: field, supersedes: [], superseded_by: [] };
            pairs.set(key, pair);
        }
        if (!pair[field].includes(spelling))
            pair[field].push(spelling);
        if (pair.provenance !== field)
            pair.provenance = 'both';
    };
    for (const decision of decisions) {
        const own = { supersedes: new Map(), superseded_by: new Map() };
        written.set(decision.handle, own);
        for (const field of ['supersedes', 'superseded_by']) {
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
                if (!own[field].has(other))
                    own[field].set(other, reference);
                if (field === 'supersedes')
                    addPair(decision.handle, other, field, reference);
                else
                    addPair(other, decision.handle, field, reference);
            });
        }
    }
    const ordered = [...pairs.values()].sort((left, right) => byCodeUnit(left.newer, right.newer) || byCodeUnit(left.older, right.older));
    for (const pair of ordered) {
        if (byCodeUnit(pair.newer, pair.older) < 0 && pairs.has(pairKey(pair.older, pair.newer))) {
            contradictions.push({ kind: 'mutual', handles: [pair.newer, pair.older] });
        }
    }
    const effective = new Map();
    const entryOf = (handle) => {
        let entry = effective.get(handle);
        if (!entry)
            effective.set(handle, entry = { supersedes: [], superseded_by: [] });
        return entry;
    };
    const provenanceOf = (newer, older) => pairs.get(pairKey(newer, older)).provenance;
    // The entries each end states itself, in written order and spelling.
    for (const decision of decisions) {
        const own = written.get(decision.handle);
        if (!own)
            continue;
        for (const [older, spelling] of own.supersedes) {
            entryOf(decision.handle).supersedes.push({ handle: older, id: spelling, provenance: provenanceOf(decision.handle, older) });
        }
        for (const [newer, spelling] of own.superseded_by) {
            entryOf(decision.handle).superseded_by.push({ handle: newer, id: spelling, provenance: provenanceOf(newer, decision.handle) });
        }
    }
    // Then the links only the other end states, by the other decision's declared id.
    const byOtherId = (left, right) => byCodeUnit(left.id, right.id) || byCodeUnit(left.handle, right.handle);
    const derivedSupersedes = new Map();
    const derivedSupersededBy = new Map();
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
