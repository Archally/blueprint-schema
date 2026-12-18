// @ts-check
/**
 * Semantic checks on roadmap work items delivering migrations (`work_item_delivers_migration`).
 *
 * - `workItemDeliversClosedMigration`: a work item whose status is not `cancelled` names a
 *   migration whose status is `cancelled` (register) or `rolled-back` (document).
 * - `workItemMigrationStateDisagrees`:
 *   1. a migration is `applied` or `completed` while a work item naming it is `planned`;
 *   2. every active (non-cancelled) work item naming a migration is `achieved` while the
 *      migration is `draft`, `pending` or `planned`.
 * - `migrationDeliveringTeamNotExecuting`: a work item delivering a migration is owned by a team
 *   that is neither the migration's accountable team nor one of its executing teams. Teams are
 *   compared as the graph resolves them (`owned_by` and `migration_executed_by` edges to a Team),
 *   so `billing.TM001` and `TM001` compare as the entities they resolve to.
 */

const CLOSED_MIGRATION_STATUSES = new Set(['cancelled', 'rolled-back']);
const DONE_MIGRATION_STATUSES = new Set(['applied', 'completed']);
const OPEN_MIGRATION_STATUSES = new Set(['draft', 'pending', 'planned']);

/**
 * @param {any} entity
 * @returns {string}
 */
function entityLabel(entity) {
  return entity.displayId ?? entity.id;
}

/**
 * @type {import('@archally/semantic-checker').CustomRuleFunction}
 */
export function workItemDeliversClosedMigration(model, subject) {
  if (!subject || subject.type !== 'WorkItem') {
    return { ok: true };
  }
  if (subject.data?.status === 'cancelled') {
    return { ok: true };
  }
  const byId = new Map(model.entities.map((entity) => [entity.id, entity]));
  const closed = [];
  const seen = new Set();
  for (const relation of model.relations) {
    if (relation.type !== 'work_item_delivers_migration' || relation.source !== subject.id) {
      continue;
    }
    if (seen.has(relation.target)) {
      continue;
    }
    seen.add(relation.target);
    const migration = byId.get(relation.target);
    if (!migration || migration.type !== 'Migration') {
      continue;
    }
    const status = migration.data?.status;
    if (typeof status !== 'string' || !CLOSED_MIGRATION_STATUSES.has(status)) {
      continue;
    }
    closed.push(`${entityLabel(migration)} (${status})`);
  }
  if (closed.length === 0) {
    return { ok: true };
  }
  return {
    ok: false,
    context: {
      count: String(closed.length),
      migrations: closed.join(', '),
    },
  };
}

/**
 * @type {import('@archally/semantic-checker').CustomRuleFunction}
 */
export function workItemMigrationStateDisagrees(model, subject) {
  if (!subject || subject.type !== 'Migration') {
    return { ok: true };
  }
  const status = subject.data?.status;
  if (typeof status !== 'string') {
    return { ok: true };
  }
  const byId = new Map(model.entities.map((entity) => [entity.id, entity]));
  const workItems = [];
  const seen = new Set();
  for (const relation of model.relations) {
    if (relation.type !== 'work_item_delivers_migration' || relation.target !== subject.id) {
      continue;
    }
    if (seen.has(relation.source)) {
      continue;
    }
    seen.add(relation.source);
    const workItem = byId.get(relation.source);
    if (!workItem || workItem.type !== 'WorkItem') {
      continue;
    }
    workItems.push(workItem);
  }
  if (workItems.length === 0) {
    return { ok: true };
  }

  if (DONE_MIGRATION_STATUSES.has(status)) {
    const planned = workItems.filter((item) => item.data?.status === 'planned');
    if (planned.length === 0) {
      return { ok: true };
    }
    const labels = planned.map(entityLabel).join(', ');
    return {
      ok: false,
      context: {
        finding: `is ${status}, while delivering work item(s) still read planned: ${labels}.`,
      },
    };
  }

  if (OPEN_MIGRATION_STATUSES.has(status)) {
    const active = workItems.filter((item) => item.data?.status !== 'cancelled');
    if (active.length === 0) {
      return { ok: true };
    }
    const allAchieved = active.every((item) => item.data?.status === 'achieved');
    if (!allAchieved) {
      return { ok: true };
    }
    const labels = active.map(entityLabel).join(', ');
    return {
      ok: false,
      context: {
        finding: `is still ${status}, while every delivering work item reads achieved: ${labels}.`,
      },
    };
  }

  return { ok: true };
}

/**
 * The teams a migration names, resolved: its accountable team and its executing teams. `null` when
 * the comparison cannot be made: no team at all, or an executing team that did not resolve.
 *
 * @param {any} migration
 * @param {Map<string, any>} byId
 * @param {any[]} relations
 * @returns {Set<string> | null}
 */
function migrationTeams(migration, byId, relations) {
  const teams = new Set();
  const executors = new Set();
  for (const relation of relations) {
    if (relation.source !== migration.id) {
      continue;
    }
    const target = byId.get(relation.target);
    if (!target) {
      continue;
    }
    if (target.type !== 'Team') {
      continue;
    }
    if (relation.type === 'owned_by') {
      teams.add(target.id);
    }
    if (relation.type === 'migration_executed_by') {
      teams.add(target.id);
      executors.add(target.id);
    }
  }
  const stated = Array.isArray(migration.data?.executed_by) ? migration.data.executed_by : [];
  const statedTeams = new Set(stated.map((item) => item?.team).filter((team) => typeof team === 'string'));
  if (executors.size < statedTeams.size) {
    return null;
  }
  if (teams.size === 0) {
    return null;
  }
  return teams;
}

/**
 * @type {import('@archally/semantic-checker').CustomRuleFunction}
 */
export function migrationDeliveringTeamNotExecuting(model, subject) {
  if (!subject) {
    return { ok: true };
  }
  if (subject.type !== 'WorkItem') {
    return { ok: true };
  }
  const byId = new Map(model.entities.map((entity) => [entity.id, entity]));
  let owner = null;
  for (const relation of model.relations) {
    if (relation.type !== 'owned_by') {
      continue;
    }
    if (relation.source !== subject.id) {
      continue;
    }
    const target = byId.get(relation.target);
    if (!target) {
      continue;
    }
    if (target.type === 'Team') {
      owner = target;
    }
  }
  if (!owner) {
    return { ok: true };
  }
  const outside = [];
  const seen = new Set();
  for (const relation of model.relations) {
    if (relation.type !== 'work_item_delivers_migration') {
      continue;
    }
    if (relation.source !== subject.id) {
      continue;
    }
    if (seen.has(relation.target)) {
      continue;
    }
    seen.add(relation.target);
    const migration = byId.get(relation.target);
    if (!migration) {
      continue;
    }
    if (migration.type !== 'Migration') {
      continue;
    }
    const teams = migrationTeams(migration, byId, model.relations);
    if (!teams) {
      continue;
    }
    if (teams.has(owner.id)) {
      continue;
    }
    outside.push(entityLabel(migration));
  }
  if (outside.length === 0) {
    return { ok: true };
  }
  return {
    ok: false,
    context: {
      team: entityLabel(owner),
      migrations: outside.join(', '),
    },
  };
}
