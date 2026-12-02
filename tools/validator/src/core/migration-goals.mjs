// @ts-check
/**
 * The goals a migration may name in `motivation_refs.goals`.
 *
 * A goal reference on a migration resolves only to a Goal: one a motivation file declares in its
 * `goals`, or one a migration document under the model adds, changes or removes through an entity
 * change of the `goal` kind. Any other declaration of the same id - an id inside a metadata bag, a
 * decision, a resource - is not a goal, so a reference resolving only to it is a missing reference.
 * A goal that only a pending tracked change set introduces is not model state and does not resolve.
 *
 * Ids compare as whole strings, the same rule as every other reference: `platform.GL004` and
 * `GL004` are two ids.
 */

import { detectSchemaType } from "./schema-types.mjs";
import { migrationKindOf } from "./migration-kinds.mjs";

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** @param {Set<string>} goals @param {unknown} body */
function addBodyId(goals, body) {
  if (!isRecord(body)) return;
  if (typeof body.id !== "string" || body.id === "") return;
  goals.add(body.id);
}

/**
 * Every goal id the model declares or a migration document's goal change names.
 *
 * @param {Array<{ relFile: string, data: unknown }>} documents the model's parsed documents
 * @returns {Set<string>}
 */
export function declaredGoals(documents) {
  const goals = new Set();
  for (const { relFile, data } of documents) {
    if (!isRecord(data)) continue;
    const schemaType = detectSchemaType(relFile);
    if (schemaType === "motivation" && Array.isArray(data.goals)) {
      for (const goal of data.goals) addBodyId(goals, goal);
      continue;
    }
    if (schemaType !== "migration") continue;
    const changes = isRecord(data.changes) ? data.changes : {};
    for (const change of Array.isArray(changes.entities) ? changes.entities : []) {
      if (!isRecord(change)) continue;
      if (typeof change.entity_type !== "string") continue;
      if (migrationKindOf(change.entity_type)?.graphType !== "Goal") continue;
      if (typeof change.target === "string" && change.target !== "") goals.add(change.target);
      addBodyId(goals, change.before);
      const after = Array.isArray(change.after) ? change.after : [change.after];
      for (const body of after) addBodyId(goals, body);
    }
  }
  return goals;
}

/**
 * Whether a reference sits at a migration's `motivation_refs.goals`: in a migration document's
 * header, or in an entry of the register inside the model.
 *
 * @param {string} relFile
 * @param {ReadonlyArray<string | number>} path the reference's path inside its document
 */
export function isMigrationGoalReference(relFile, path) {
  const schemaType = detectSchemaType(relFile);
  if (schemaType === "migration") {
    return path.length === 4 && path[0] === "migration" && path[1] === "motivation_refs" && path[2] === "goals";
  }
  if (schemaType === "migrations") {
    return path.length === 5 && path[0] === "migrations" && path[2] === "motivation_refs" && path[3] === "goals";
  }
  return false;
}
