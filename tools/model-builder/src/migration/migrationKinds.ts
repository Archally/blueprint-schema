/**
 * The entity kinds a migration can add, change or remove, stated once.
 *
 * A migration names the kind of each entity it changes (`changes.entities[].entity_type`). Four
 * readers need to know what a kind means, and all four read this table:
 *
 *   - the migration schema's envelope enum, which says which kinds a document may name (a test
 *     compares it with `migrationEntityTypes()`);
 *   - the validator's body route, which checks a `before`/`after` body against the definition a
 *     model file declares the entity with;
 *   - the validator's placement check, which says which file layers may hold the entity;
 *   - the replay, which says which graph entity an added body becomes.
 *
 * The validator runs with no build step, so it reads a plain-ESM emission of this module.
 *
 * DEPENDENCY-FREE on purpose: the emitted copy runs with no node_modules. Graph types and layers are
 * therefore strings here; the model builder's tests check each against `ENTITY_TYPE` and
 * `SCHEMA_TYPE_TO_LAYER`.
 *
 * The rule a row follows: every entity a model file declares in one of its sections under a typed id
 * of its own has a kind. A part declared inside another entity (a concept attribute, a subdomain, a
 * telemetry stream) changes through a property change on the entity that holds it. A process
 * activity changes the same way, through a `set` or `append` on its process's `activities`, yet keeps
 * a kind of its own: that kind says how a property change's value is read, and an entity change
 * naming it is refused (`heldBy`), because a change names no parent and the activity has no node of
 * its own to add, change or remove. `NOT_MIGRATION_KINDS` names every graph type without a row and
 * why.
 */

/** One kind a migration may name. */
export interface MigrationKind {
  /** Schema file (relative to the schema root, without `.schema.yaml`) and `$defs` name of the body. */
  readonly definition: readonly [file: string, name: string];
  /** The file layers (schema types) whose files declare this kind. */
  readonly layers: readonly string[];
  /** The graph entity type a file declaration of this kind produces. */
  readonly graphType: string;
  /** The schema type whose layer that graph entity sits on. */
  readonly graphLayer: string;
  /**
   * Present for a kind a model file declares inside another entity's list: the kind that holds it
   * and the field. Such an entity has no graph node of its own, and an entity change cannot name its
   * parent, so the change is refused and the parent is changed instead.
   */
  readonly heldBy?: { readonly kind: string; readonly field: string };
}

const kind = (
  definition: readonly [string, string],
  layers: readonly string[],
  graphType: string,
  graphLayer: string = layers[0]!,
): MigrationKind => Object.freeze({ definition, layers: Object.freeze([...layers]), graphType, graphLayer });

/** A kind declared inside the `field` list of a `parent` entity (see `MigrationKind.heldBy`). */
const heldIn = (row: MigrationKind, parent: string, field: string): MigrationKind =>
  Object.freeze({ ...row, heldBy: Object.freeze({ kind: parent, field }) });

/**
 * Every kind, in the order the migration schema's envelope enum lists them.
 *
 * Two rows reach more than one graph type, and the replay decides which: `rule` by the id prefix
 * (`SR`, `CR`, `DR`, `EQ`, `VR`, `TR`), `resource` by the file layer it lands in (a 2.6 `rg` file or
 * an infrastructure file). `graphType` names the type each falls back to.
 */
export const MIGRATION_KINDS: Readonly<Record<string, MigrationKind>> = Object.freeze({
  concept: kind(['design/concepts', 'concept'], ['concepts'], 'Concept'),
  actor: kind(['design/concepts', 'actor'], ['concepts'], 'Actor'),
  enumeration: kind(['design/concepts', 'enumeration'], ['concepts'], 'Enumeration'),
  association: kind(['design/concepts', 'association'], ['concepts'], 'Association'),
  operation: kind(['design/domain', 'operation'], ['domain'], 'Operation'),
  error: kind(['design/domain', 'error_entry'], ['domain'], 'Error'),
  rule: kind(['design/rules', 'rule'], ['rules'], 'StructuralRule'),
  transition: kind(['design/rules', 'transition_rule'], ['rules'], 'TransitionRule'),
  model: kind(['design/models', 'model_schema'], ['models'], 'Models'),
  process: kind(['design/story', 'process'], ['story'], 'Process'),
  'process-activity': heldIn(kind(['design/story', 'process_activity'], ['story'], 'Process'), 'process', 'activities'),
  'user-story': kind(['design/story', 'user_story'], ['story'], 'UserStory'),
  'use-case': kind(['design/story', 'use_case'], ['story'], 'UseCase'),
  question: kind(['design/domain', 'question'], ['domain'], 'Question'),
  party: kind(['governance/organization', 'party'], ['org', 'organization', 'arch'], 'Party'),
  department: kind(['governance/organization', 'department'], ['org', 'organization'], 'Department'),
  team: kind(['governance/organization', 'team'], ['org', 'organization'], 'Team'),
  context: kind(['design/arch', 'context'], ['arch'], 'Context'),
  service: kind(['design/arch', 'service'], ['arch'], 'Service'),
  contract: kind(['design/arch', 'contracts'], ['arch'], 'Contract'),
  dependency: kind(['design/arch', 'dependency'], ['arch'], 'Service'),
  goal: kind(['governance/motivation', 'goal'], ['motivation'], 'Goal'),
  'non-goal': kind(['governance/motivation', 'non_goal'], ['motivation'], 'NonGoal'),
  risk: kind(['governance/motivation', 'risk'], ['motivation'], 'Risk'),
  assumption: kind(['governance/motivation', 'assumption'], ['motivation'], 'Assumption'),
  'trade-off': kind(['governance/motivation', 'trade_off'], ['motivation'], 'TradeOff'),
  inquiry: kind(['governance/motivation', 'inquiry'], ['motivation'], 'Inquiry'),
  decision: kind(['governance/decisions', 'decision'], ['decisions'], 'Decision'),
  capability: kind(['governance/capability', 'capability'], ['capability'], 'Capability'),
  'test-case': kind(['governance/test-cases', 'test_case'], ['test-cases'], 'TestCase'),
  'fitness-function': kind(['governance/test-cases', 'fitness_function'], ['test-cases'], 'FitnessFunction'),
  metric: kind(['design/quality', 'metric'], ['quality'], 'Metric'),
  kpi: kind(['design/quality', 'kpi'], ['quality'], 'KPI'),
  slo: kind(['design/quality', 'slo'], ['quality'], 'SLO'),
  sla: kind(['design/quality', 'sla'], ['quality'], 'SLA'),
  security: kind(['design/quality', 'security_requirement'], ['quality'], 'Security'),
  compliance: kind(['design/quality', 'compliance_requirement'], ['quality'], 'Compliance'),
  resilience: kind(['design/quality', 'resilience_requirement'], ['quality'], 'Resilience'),
  parallelism: kind(['design/dynamics', 'parallelism_opportunity'], ['dynamics'], 'Dynamics'),
  ordering: kind(['design/dynamics', 'ordering_constraint'], ['dynamics'], 'Dynamics'),
  'race-condition': kind(['design/dynamics', 'race_condition'], ['dynamics'], 'Dynamics'),
  screen: kind(['design/interactions', 'screen'], ['ui', 'interactions'], 'Screen'),
  'visual-component': kind(['design/interactions', 'visual_component'], ['ui', 'interactions'], 'VisualComponent'),
  'ui-action': kind(['design/interactions', 'action'], ['ui', 'interactions'], 'UIAction'),
  'ui-navigation': kind(['design/interactions', 'navigation'], ['ui', 'interactions'], 'UINavigation'),
  resource: kind(['design/infrastructure', 'resource'], ['infrastructure', 'rg'], 'RG', 'rg'),
  milestone: kind(['governance/roadmap', 'milestone'], ['roadmap'], 'Milestone'),
  'value-stream': kind(['governance/value-stream', 'value_stream'], ['value-stream'], 'ValueStream'),
  'telemetry-flow': kind(['design/infrastructure', 'telemetry_flow'], ['infrastructure'], 'TelemetryFlow'),
  'log-convention': kind(['design/infrastructure', 'log_convention'], ['infrastructure'], 'LogConvention'),
  'telemetry-viewpoint': kind(['design/infrastructure', 'telemetry_viewpoint'], ['infrastructure'], 'TelemetryViewpoint'),
  environment: kind(['design/infrastructure', 'environment'], ['infrastructure'], 'Environment'),
  binding: kind(['design/infrastructure', 'binding'], ['infrastructure'], 'Binding'),
  'deployment-scope': kind(['design/infrastructure', 'deployment_scope'], ['infrastructure'], 'DeploymentScope'),
  persona: kind(['design/concepts', 'persona'], ['concepts'], 'Persona'),
  probe: kind(['design/arch', 'probe'], ['arch'], 'Probe'),
  'message-channel': kind(['design/arch', 'message_channel'], ['arch'], 'MessageChannel'),
  package: kind(['design/arch', 'package'], ['arch'], 'Package'),
  concern: kind(['governance/motivation', 'concern'], ['motivation'], 'Concern'),
  'business-decision': kind(['governance/decisions', 'business_decision'], ['decisions'], 'BusinessDecision'),
  product: kind(['blueprint', 'product'], ['blueprint'], 'Product'),
  finding: kind(['design/quality', 'finding'], ['quality'], 'Finding'),
  'work-item': kind(['governance/roadmap', 'work_item'], ['roadmap'], 'WorkItem'),
  'leverage-point': kind(['governance/leverage', 'leverage_point'], ['leverage'], 'LeveragePoint'),
  'watch-item': kind(['governance/leverage', 'watch_item'], ['leverage'], 'WatchItem'),
  domain: kind(['blueprint', 'domain'], ['blueprint'], 'Domain'),
});

/**
 * Spellings the 2.1 to 2.7 schema lines use for a kind: a process is `story` and its activity
 * `activity`. The replay accepts them, so a migration written on such a line replays; the 2.8
 * envelope does not list them.
 */
export const MIGRATION_KIND_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  story: 'process',
  activity: 'process-activity',
});

/** Graph entity types with no migration kind, each with the reason. */
export const NOT_MIGRATION_KINDS: Readonly<Record<string, string>> = Object.freeze({
  ResourceType: 'belongs to the resource-type catalog, which is outside the model',
  Migration: 'records change; it is not model state',
  ChangeStream: 'groups migrations; it is not model state',
  Vision: 'one per model and carries no id, so no change can name it',
  DeploymentTier: 'carries no id',
  Subdomain: 'a part of its domain; it changes through a property change on the domain',
  TelemetryStream: 'a part of the store resource that holds it; it changes through a property change on that resource',
  CodeFile: 'built by the loader from code references',
  Missing: 'built by the loader for an unresolved reference',
});

/** The kinds the migration schema's envelope enum lists, in its order. */
export function migrationEntityTypes(): string[] {
  return Object.keys(MIGRATION_KINDS);
}

/** The row for a kind, or for an earlier line's spelling of it; undefined for any other value. */
export function migrationKindOf(entityType: string): MigrationKind | undefined {
  if (Object.hasOwn(MIGRATION_KINDS, entityType)) {
    return MIGRATION_KINDS[entityType];
  }
  if (Object.hasOwn(MIGRATION_KIND_ALIASES, entityType)) {
    return MIGRATION_KINDS[MIGRATION_KIND_ALIASES[entityType]!];
  }
  return undefined;
}

/**
 * Why an entity change cannot name a kind another entity holds, and what to change instead; null for
 * a kind with a node of its own. The validator and the replay give the same reason.
 */
export function heldKindReason(entityType: string): string | null {
  const row = migrationKindOf(entityType);
  if (!row?.heldBy) {
    return null;
  }
  const { kind: parent, field } = row.heldBy;
  const canonical = Object.hasOwn(MIGRATION_KIND_ALIASES, entityType) ? MIGRATION_KIND_ALIASES[entityType]! : entityType;
  return `a ${canonical.replace(/-/g, ' ')} is declared inside its ${parent}'s \`${field}\`, and an entity change cannot name that ${parent}; `
    + `change the ${parent} instead (a \`set\` or \`append\` property change on its \`${field}\`, or a \`modify\` of the ${parent})`;
}

/** The `after` bodies a change of `kind` applies, each with the label a finding names it by. */
export function appliedBodies(kind: string, after: unknown): Array<{ label: string; body: unknown }> {
  if (kind === 'split') {
    return Array.isArray(after) ? after.map((body, index) => ({ label: `after[${index}]`, body })) : [];
  }
  const replacesWithAfter = new Set(['add', 'modify', 'merge']);
  if (!replacesWithAfter.has(kind)) {
    return [];
  }
  return after === undefined ? [] : [{ label: 'after', body: after }];
}

/** Whether a body is a map of fields, the only shape a replay can apply. */
export function isFieldMap(body: unknown): body is Record<string, unknown> {
  return body !== null && typeof body === 'object' && !Array.isArray(body);
}
