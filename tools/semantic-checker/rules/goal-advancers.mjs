/**
 * What works toward a goal, stated once.
 *
 * Every schema property that names a goal is classified here: either as the field of an advancing
 * kind (`ADVANCER_FIELDS`) or as a reference that does not advance the goal, with the reason
 * (`GOAL_REFERENCES_NOT_ADVANCING`). Each advancing kind carries the entity type, the field path
 * inside its data, and the relation type the model builder draws from that field, so a reader of
 * fields and a reader of relations count the same kinds. `DEFAULT_ADVANCED_BY` says which kinds count.
 *
 * The `goal-not-advanced` rule, the goal map and the goal map's render precondition all read this
 * module. Dependency-free, so any of them may import it.
 */

/**
 * The kinds of entity whose field says it works toward a goal, in the order a reader meets them:
 * the business's abilities and flows, then the interventions, the plan and the changes that deliver
 * them, then the decisions taken for them, then the design elements a goal motivated.
 */
export const ADVANCER_KINDS = /** @type {const} */ ([
  'capability', 'value_stream', 'leverage_point', 'milestone', 'work_item', 'migration', 'decision', 'screen', 'question',
]);
/** @typedef {(typeof ADVANCER_KINDS)[number]} AdvancerKind */

/**
 * Where each kind states its goals: the entity type, the field path inside its data, the schema
 * property that declares the field, and the relation type the model builder draws from it to the goal.
 */
/** @type {Record<AdvancerKind, { type: string; path: readonly string[]; schema: string; relation: string }>} */
export const ADVANCER_FIELDS = {
  capability: { type: 'Capability', path: ['goal_refs'], schema: 'capability.goal_refs', relation: 'capability_goal' },
  value_stream: { type: 'ValueStream', path: ['goal_refs'], schema: 'value_stream.goal_refs', relation: 'value_stream_goal' },
  leverage_point: { type: 'LeveragePoint', path: ['advances_goals'], schema: 'leverage_point.advances_goals', relation: 'leverage_advances_goal' },
  milestone: { type: 'Milestone', path: ['advances_goals'], schema: 'milestone.advances_goals', relation: 'roadmap_advances_goal' },
  work_item: { type: 'WorkItem', path: ['advances_goals'], schema: 'work_item.advances_goals', relation: 'roadmap_advances_goal' },
  migration: { type: 'Migration', path: ['motivation_refs', 'goals'], schema: 'migration_motivation_refs.goals', relation: 'motivation_refs' },
  decision: { type: 'Decision', path: ['motivation_refs', 'goals'], schema: 'motivation_links.goals', relation: 'motivation_refs' },
  screen: { type: 'Screen', path: ['motivated_by'], schema: 'screen.motivated_by', relation: 'screen_motivated_by' },
  question: { type: 'Question', path: ['motivated_by'], schema: 'question.motivated_by', relation: 'question_motivated_by' },
};

/**
 * The default: the seven kinds whose field says the entity supports, serves or advances the goal.
 * `screen` and `question` name a goal through `motivated_by` - the goal caused the screen or the
 * question, which is not a claim that either moves the goal forward - so they count only on request.
 */
/** @type {readonly AdvancerKind[]} */
export const DEFAULT_ADVANCED_BY = [
  'capability', 'value_stream', 'leverage_point', 'milestone', 'work_item', 'migration', 'decision',
];

/** Schema properties that name a goal and do not advance it, each with the reason. */
/** @type {Readonly<Record<string, string>>} */
export const GOAL_REFERENCES_NOT_ADVANCING = {
  'goal_relation.target_goal': 'direct goal claim, read as relations; never an advancement link',
  'goal.id': 'the goal\'s own id',
  'kpi.goal': 'measures the goal; read as the KPI join, not as an advancer',
  'risk.goal_refs': 'threatens the goal; the opposite of advancing it',
  'inquiry.goal_refs': 'an open question about the goal',
  'vision.advances_goals': 'the vision the goal operationalises, above the goal rather than working toward it',
  'fitness_function.verifies.goals': 'guards the goal: a check that fails when the goal stops holding; read as `guards`, not as an advancer',
};

/**
 * Whether a relation from an entity of `sourceType` advances the goal it ends at, for the kinds that
 * count: the relation the model builder draws from one of those kinds' fields.
 * @param {string} sourceType
 * @param {string} relationType
 * @param {readonly AdvancerKind[]} [kinds]
 * @returns {boolean}
 */
export function isAdvancingRelation(sourceType, relationType, kinds = DEFAULT_ADVANCED_BY) {
  return kinds.some(kind => ADVANCER_FIELDS[kind].type === sourceType && ADVANCER_FIELDS[kind].relation === relationType);
}

/** Read a kind's goal references without interpreting their direction or resolving aliases.
 * @param {any} entity
 * @param {AdvancerKind} kind
 * @returns {string[]}
 */
export function readAdvancerGoals(entity, kind) {
  let node = entity.data ?? {};
  for (const key of ADVANCER_FIELDS[kind].path) {
    if (node === null || typeof node !== 'object' || Array.isArray(node)) return [];
    node = node[key];
  }
  return Array.isArray(node) ? node.filter(value => typeof value === 'string' && value.trim() !== '') : [];
}

/** A goal's advancers, using exact, unambiguous declared goal ids, as the goal map does.
 * @param {{entities: readonly any[]}} model
 * @param {any} goal
 * @returns {Array<{kind: AdvancerKind, entity: any}>}
 */
export function goalAdvancers(model, goal) {
  const id = goal.displayId;
  if (typeof id !== 'string' || model.entities.filter(entity => entity.type === 'Goal' && entity.displayId === id).length !== 1) return [];
  return DEFAULT_ADVANCED_BY.flatMap(kind => model.entities
    .filter(entity => entity.type === ADVANCER_FIELDS[kind].type && readAdvancerGoals(entity, kind).includes(id))
    .map(entity => ({kind, entity})));
}

/** @param {{entities: readonly any[]}} model @param {any} subject */
export function goalNotAdvanced(model, subject) {
  return { ok: goalAdvancers(model, subject).length > 0 };
}
