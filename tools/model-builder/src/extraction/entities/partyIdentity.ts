import type { Entity, Relation } from '../../model/types.js';
import { ENTITY_TYPE } from '../../model/entityTypes.js';
import { getSchemaForFile } from '../../schemaTypes.js';

/**
 * Party identity — the rule, shared; the call site, per stack.
 *
 * A party is ONE node, dual-sourced: `arch.yaml` describes what it runs, `organization.yaml`
 * describes how it is staffed, and `arch.schema.yaml`'s `party.id` says the two reconcile on a
 * single `PRT###`. Extraction emits a row per declaration, so something has to fold them.
 *
 * Two properties are deliberate:
 *
 * 1. **Id-first, name only as a fallback.** A declared `PRT###` establishes identity without a
 *    name-fallback warning. A name-keyed merge always reports that inference.
 * 2. **The name fallback is scoped.** `scope` is the slice folder, and the schema requires
 *    `parties` at arch document root, so a context map split across slices re-declares the party by
 *    design. Those rows stay separate until they carry a shared id, because merging them would be
 *    inference at read time — permanent, unreviewable drift. Writing the ids is a migration, where
 *    the decision is a diff a human approves.
 *
 * This module holds the rule so both stacks agree on WHICH rows are the same party. Each stack still
 * assembles its own model and decides when to call `mergeParties`.
 */

/** `id:<the declared id, exactly>` when the row declares one, else `name:<scope>::<name>`. */
export function partyIdentityKey(entity: Entity): string {
  const declared = (entity.data as Record<string, unknown> | undefined)?.id;
  if (typeof declared === 'string' && declared.length > 0) {
    return `id:${declared}`;
  }
  const scope = (entity.data as Record<string, unknown> | undefined)?._scope;
  return `name:${typeof scope === 'string' ? scope : ''}::${entity.displayId ?? ''}`;
}

/**
 * ─── Reading a folded party ──────────────────────────────────────────────────────────────────────
 *
 * The fold keeps the FIRST part it meets and unions the rest into it, and `extractAllEntities`
 * walks `documentsByType` in **file order**. So the survivor's `layer` and `displayId` come from
 * whichever part the directory walk reached first, which depends on how the model's files sort:
 *
 *   arch.ts  →  displayId = the PRT###, or the party NAME when it declares none   layer = design.arch
 *   org.ts   →  displayId = the PRT###         layer = governance.org
 *
 * Both are correct descriptions of *a part*; neither is a property of the party, because under the
 * partial-class rule no part is authoritative. **Do not branch on either field.** Two consumers did,
 * and both failed silently when the org part happened to sort first — one dropped the party from
 * every architecture diagram, the other resolved its typed id to null. Renaming a slice folder was
 * enough to trigger it.
 *
 * These helpers read what the fold makes stable instead. Prefer them over touching a Party's
 * `displayId` or `layer` directly.
 */

/** Files that declared this party — `data._sources` after a fold, else its own origin. */
export function partySourceFiles(entity: Entity): string[] {
  const listed = (entity.data as Record<string, unknown> | undefined)?._sources;
  if (Array.isArray(listed)) return listed.filter((file): file is string => typeof file === 'string');
  return entity.fileOrigin ? [entity.fileOrigin] : [];
}

/**
 * The party's human name.
 *
 * The authored name of the surviving declaration supplies the display name. Different names
 * on fragments sharing a declared ID are reported as a conflict.
 */
export function partyDisplayName(entity: Entity): string {
  const declared = (entity.data as Record<string, unknown> | undefined)?.name;
  if (typeof declared === 'string' && declared.length > 0) return declared;
  return entity.displayId ?? '';
}

/**
 * Does this party appear in the ARCHITECTURE — did an arch document declare it?
 *
 * The honest form of the `layer === 'design.arch'` test a folded party can no longer answer, since
 * one node now spans both layers. `_sources` is unioned by the fold, so this holds whichever part
 * survived, and `getSchemaForFile` is the canonical filename map — `vendors.arch.yaml` counts too.
 *
 * Deliberately NOT "has a non-empty `contexts`": `arch.ts` emits a Party with no contexts on purpose,
 * so external parties (a CRM, an ESB) render as actor nodes. Keying on contexts would delete them.
 */
export function partyHasArchFacet(entity: Entity): boolean {
  return partySourceFiles(entity).some((file) => getSchemaForFile(file) === 'arch');
}

/** A merge the rule performed on a guess rather than on a declared id. */
export interface PartyMergeWarning {
  /** The name the rows shared. */
  party: string;
  /** Files that contributed a row, in declaration order. */
  files: string[];
}

/**
 * Two parts of one party define the same member with different values.
 *
 * Reported, never resolved: choosing between them would be read-time inference, and the honest fix
 * is in the model — one party should not carry seven descriptions. The fold does not create this
 * inconsistency, it reveals one the duplication was hiding.
 */
export interface PartyMemberConflict {
  /** The party's name. */
  party: string;
  /** The member key the parts disagree on. */
  key: string;
  /** Files declaring this member, in declaration order. */
  sources: string[];
}

export interface MergePartiesResult {
  entities: Entity[];
  warnings: PartyMergeWarning[];
  /** Members two parts define differently. Empty when every part agrees. */
  conflicts: PartyMemberConflict[];
  /**
   * Internal id of every folded-away row → the id that survived.
   *
   * Folding two rows into one node deletes an id, and any relation still pointing at it would
   * silently vanish — which is how a de-duplication quietly becomes data loss. Callers must rewrite
   * their relation endpoints through this map. It matters most for the arch↔org fold: org parties
   * own departments and teams, so the org row is an edge endpoint even though arch rows are not.
   */
  idRemap: Map<string, string>;
}

/**
 * Fold Party entities that denote the same party, preserving order and leaving every other entity
 * untouched.
 *
 * A party is a **partial class**: no declaration is authoritative or complete, and the node is the
 * UNION OF ALL MEMBERS across its parts. A key only one part declares is copied in; arrays present
 * in several parts are unioned; a scalar two parts define differently keeps the first part's value
 * and is reported as a conflict. `data._sources` lists every contributing file.
 *
 * Unioning only `contexts` — the original behaviour — silently dropped the entire org facet
 * (`departments`, `teams`) from a node whose `_sources` claimed to include `organization.yaml`.
 * The relations survived, so the graph stayed correct while the node itself lied.
 *
 * The surviving node keeps the first row's internal `id`, so every folded row's id disappears. That
 * is **not** free: an *org* party owns departments and teams, so it IS a relation endpoint. (Arch
 * parties are not — relations there resolve against Context/Service/Contract, which this fold leaves
 * untouched. Assuming the arch case generalised cost 14 edges on a real model before it was measured.)
 * Callers must therefore run `remapRelationEndpoints` over their relations with `idRemap`.
 */
export function mergeParties(entities: Entity[]): MergePartiesResult {
  const byKey = new Map<string, { survivor: Entity; parts: Entity[] }>();
  const idRemap = new Map<string, string>();
  const warnings: PartyMergeWarning[] = [];
  const conflicts: PartyMemberConflict[] = [];
  const result: Entity[] = [];

  for (const entity of entities) {
    if (entity.type !== ENTITY_TYPE.Party) {
      result.push(entity);
      continue;
    }

    const key = partyIdentityKey(entity);
    const group = byKey.get(key);
    if (group) {
      const { survivor, parts } = group;
      parts.push(entity);
      if (entity.id !== survivor.id) idRemap.set(entity.id, survivor.id);
      continue;
    }

    const survivor = { ...entity, data: { ...entity.data } };
    byKey.set(key, { survivor, parts: [entity] });
    result.push(survivor);
  }

  for (const [key, { survivor, parts }] of byKey) {
    const data = survivor.data!;
    const files = [...new Set(parts.flatMap((part) => part.fileOrigin ? [part.fileOrigin] : []))];
    if (files.length > 0) data._sources = files;
    const party = survivor.displayId ?? '';
    if (key.startsWith('name:') && files.length > 1) warnings.push({ party, files });

    const conflictingKeys = new Set<string>();
    for (const part of parts.slice(1)) {
      unionMembers(data, part.data ?? {}, conflictingKeys);
    }
    const memberConflicts = [...conflictingKeys].map((key) => ({
      key,
      sources: [...new Set(parts.flatMap((part) => (
        part.fileOrigin && part.data?.[key] !== undefined ? [part.fileOrigin] : []
      )))],
    }));
    if (memberConflicts.length > 0) data._conflicts = memberConflicts;
    for (const member of memberConflicts) conflicts.push({ party, ...member });
  }

  return { entities: result, warnings, conflicts, idRemap };
}

/**
 * Rewrite relation endpoints through a `mergeParties` remap. A relation that BECOMES a self-loop is
 * dropped - two rows of one party pointing at each other say nothing once they are one node.
 *
 * A relation that was ALREADY a self-loop keeps its place: an entity referring to itself is a thing
 * a model states on purpose - a category whose parent is a category, a concept that depends on
 * itself - and it has nothing to do with the fold. Dropping every self-loop cost one such edge on a
 * model whose only sin was declaring a party in eleven files, and the loss was invisible: the fold
 * reports what it merges, never what it discards, so the edge simply was not in the graph.
 */
export function remapRelationEndpoints(
  relations: Relation[],
  idRemap: Map<string, string>,
): Relation[] {
  if (idRemap.size === 0) return relations;
  const remapped: Relation[] = [];
  for (const relation of relations) {
    const source = idRemap.get(relation.source_entity_id) ?? relation.source_entity_id;
    const target = idRemap.get(relation.target_entity_id) ?? relation.target_entity_id;
    const rewritten = source !== relation.source_entity_id || target !== relation.target_entity_id;
    if (rewritten && source === target) continue;
    remapped.push(
      source === relation.source_entity_id && target === relation.target_entity_id
        ? relation
        : { ...relation, source_entity_id: source, target_entity_id: target },
    );
  }
  return remapped;
}

/**
 * Keys that establish WHICH party this is, rather than describing it. They are settled by the
 * identity rule before any member is merged, so folding them would be circular.
 *
 * `id` never needs copying: a part without an id keys on `name:<scope>::<name>` and a part with one
 * keys on `id:<PRT###>`, so two parts that disagree about having an id can never share a key and
 * never reach this function.
 */
const IDENTITY_KEYS = new Set(['id', '_scope', '_sources', '_conflicts']);

/** A member's identity within its array — `id`, else `name`, else the value itself. */
function memberKey(member: unknown): string {
  const record = member as { id?: unknown; name?: unknown } | null;
  if (record && typeof record === 'object') {
    if (typeof record.id === 'string' && record.id.length > 0) return `id:${record.id}`;
    if (typeof record.name === 'string' && record.name.length > 0) return `name:${record.name}`;
  }
  return `raw:${JSON.stringify(member)}`;
}

/** Append members of `additions` whose key is not already present. First declaration wins. */
function unionArray(existing: unknown[], additions: unknown[]): unknown[] {
  const merged = [...existing];
  const seen = new Set(existing.map(memberKey));
  for (const member of additions) {
    const key = memberKey(member);
    if (seen.has(key)) continue;
    merged.push(member);
    seen.add(key);
  }
  return merged;
}

/**
 * Fold `incoming`'s members into `target` — the partial-class union.
 *
 * A key `target` does not declare is copied. Arrays both declare are unioned by member identity
 * (`id ?? name`), which subsumes the original union-by-context-name: checked against the corpus
 * before generalising, 92 context rows across 15 folding groups produced 0 same-name/different-id
 * clashes, so the two rules agree here. A scalar both declare keeps `target`'s value and is
 * reported.
 */
function unionMembers(
  targetData: Record<string, unknown>,
  incomingData: Record<string, unknown>,
  conflictingKeys: Set<string>,
): void {
  for (const [key, value] of Object.entries(incomingData)) {
    if (IDENTITY_KEYS.has(key) || value === undefined) continue;

    const current = targetData[key];
    if (current === undefined) {
      targetData[key] = value;
      continue;
    }
    if (Array.isArray(current) && Array.isArray(value)) {
      targetData[key] = key === 'tags' ? [...new Set([...current, ...value])] : unionArray(current, value);
      continue;
    }
    if (JSON.stringify(current) !== JSON.stringify(value)) conflictingKeys.add(key);
  }
}
