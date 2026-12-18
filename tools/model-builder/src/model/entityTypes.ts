/**
 * Entity type constants for v2 blueprint model.
 * Aligned with step-01 entity kind list and traceability map.
 */
export const ENTITY_TYPE = {
  Concept: 'Concept',
  Actor: 'Actor',
  Persona: 'Persona',
  Enumeration: 'Enumeration',
  Association: 'Association',
  StructuralRule: 'StructuralRule',
  ClassificationRule: 'ClassificationRule',
  DerivationRule: 'DerivationRule',
  EquivalenceRule: 'EquivalenceRule',
  ValidationRule: 'ValidationRule',
  TransitionRule: 'TransitionRule',
  Operation: 'Operation',
  Context: 'Context',
  Service: 'Service',
  Contract: 'Contract',
  // v2.8.44 probes (arch.yaml root `probes:`). An instrument the description is READ with, not a
  // component of the system being described - which is what separates it from the Service it sits
  // beside. A probe may also belong to somebody else: `attention_control: third-party` says its
  // scope of attention can change without notice, so what it omits is dated rather than assumed.
  // The omissions are the point, and they are carried onto the node whole (`blind_spots`).
  Probe: 'Probe',
  // v2.8.67 message channels (arch.yaml root `channels:`, MCH###). A topic producers publish to or a
  // queue a consumer reads from, placed on a broker. Shared by producers and consumers in different
  // contexts, so declared at the document root like a probe, and named by an operation's
  // `exchange.topic.channel_ref` / `exchange.queue.channel_ref` and by a consuming contract's
  // `subscription.channel_ref`.
  MessageChannel: 'MessageChannel',
  // v2.8.84 third-party packages (arch.yaml root `packages:`, PKG###). A library obtained from a
  // supplier or a public registry, at one version; a library the organization builds stays a
  // Service of `kind: library`. Declared at the document root like a channel, imported by services
  // through `service.imports`, and named by governance items and decisions.
  Package: 'Package',
  Goal: 'Goal',
  NonGoal: 'NonGoal',
  Risk: 'Risk',
  Assumption: 'Assumption',
  TradeOff: 'TradeOff',
  Inquiry: 'Inquiry',
  Concern: 'Concern',
  // v2.7.7 vision CR (D045): the product's singular identity claim / north-star — a
  // first-class governance entity distinct from Goal (measurable) and the root description
  // (a blurb). Extracted from the singular `motivation.vision` object (at most one per model);
  // forward-links to the goals/capabilities/value-streams that operationalize it.
  Vision: 'Vision',
  Decision: 'Decision',
  BusinessDecision: 'BusinessDecision',
  TestCase: 'TestCase',
  // An architectural constraint checked against the model itself, declared beside the test
  // cases it sits with. Distinct from TestCase: a test case exercises one scenario, a fitness
  // function asserts something about the whole graph. It was referenced before it was
  // extracted, so every `fitness_function_refs` entry resolved to a Missing placeholder.
  FitnessFunction: 'FitnessFunction',
  Product: 'Product',
  Capability: 'Capability',
  Metric: 'Metric',
  KPI: 'KPI',
  SLO: 'SLO',
  SLA: 'SLA',
  Security: 'Security',
  Compliance: 'Compliance',
  Resilience: 'Resilience',
  Finding: 'Finding',
  Process: 'Process',
  Dynamics: 'Dynamics',
  Models: 'Models',
  RG: 'RG',
  DeploymentTier: 'DeploymentTier',
  // v2.7.7 infrastructure layer (CR-1/CR-2). InfraResource (IR###) supersedes RG for
  // v2.7 `infrastructure.yaml`; RG stays for v2.6 `rg.yaml` back-compat.
  InfraResource: 'InfraResource',
  Environment: 'Environment',
  Binding: 'Binding',
  ResourceType: 'ResourceType',
  // v2.7.7 DeploymentScope CR: substrate-neutral management/lifecycle partition (DSC###) —
  // Azure RG/subscription, AWS account/OU, GCP project/folder, k8s cluster/namespace, on-prem
  // datacenter/host-pool. Nests via `parent`; resources join via `scope_ref`. Under
  // `design.infrastructure` (from `deployment_scopes[]` in infrastructure.yaml).
  DeploymentScope: 'DeploymentScope',
  // Telemetry part of an infrastructure document (`telemetry` section and `telemetry_roles`), all
  // under `design.infrastructure`: a flow is one hop of one signal (TFL###), a log convention one
  // version of a record contract (LGC###), a viewpoint the purpose of a dashboard (VPT###), and a
  // stream a place inside a store where one signal is retained (TSM###, declared in the store role).
  TelemetryFlow: 'TelemetryFlow',
  LogConvention: 'LogConvention',
  TelemetryViewpoint: 'TelemetryViewpoint',
  TelemetryStream: 'TelemetryStream',
  Party: 'Party',
  Department: 'Department',
  Team: 'Team',
  Screen: 'Screen',
  // v2.8.128 reusable visual components (interactions.yaml `visual_components:`, VCP###), placed on
  // screens through `uses_components` and inside other components through `contains`.
  VisualComponent: 'VisualComponent',
  UIAction: 'UIAction',
  UINavigation: 'UINavigation',
  Question: 'Question',
  Error: 'Error',
  UserStory: 'UserStory',
  UseCase: 'UseCase',
  Milestone: 'Milestone',
  WorkItem: 'WorkItem',
  ValueStream: 'ValueStream',
  LeveragePoint: 'LeveragePoint',
  // A watchlist entry of a leverage file (WCH###): a signal monitored and not yet promoted to a
  // leverage point. A graph entity so an inquiry can pin it and its risks and findings are edges.
  WatchItem: 'WatchItem',
  CodeFile: 'CodeFile',
  Missing: 'Missing',
  // v2.8.6 problem-space registry (blueprint.yaml root `domains:`). Domain (DMN###) and, nested
  // under it, Subdomain (SDM###) - exactly two levels, a subdomain declares no subdomains of its
  // own. Distinct from the DDD tactical `domain.yaml` plane (design.domain layer), which models
  // aggregates/entities/events inside a bounded context rather than the strategic problem space.
  Domain: 'Domain',
  Subdomain: 'Subdomain',
  // Where the model has been, from either document that records it: the reader-facing
  // register (`migrations.yaml`) and the executable change program (`*.migration.yaml`).
  // One type for both, with `_genre` on the node saying which - the reader-facing facts are
  // the same facts, and the two `status` vocabularies are not, which is what `_genre` is for.
  Migration: 'Migration',
  // A named line of planned change that groups migrations (blueprint.yaml root `change_streams:`,
  // CS###). It states no team and no scope: both are read from the migrations that name it.
  ChangeStream: 'ChangeStream',
} as const;

export type EntityType = (typeof ENTITY_TYPE)[keyof typeof ENTITY_TYPE];

/** Schema type (filename) to layer id (plane.layer). */
export const SCHEMA_TYPE_TO_LAYER: Record<string, string> = {
  concepts: 'design.concepts',
  rules: 'design.rules',
  domain: 'design.domain',
  arch: 'design.arch',
  models: 'design.models',
  // The narrative file kind is `story`; the entities it holds are processes, so its layer is named
  // after them.
  story: 'design.process',
  dynamics: 'design.dynamics',
  quality: 'design.quality',
  rg: 'design.rg',
  // v2.7.7: `infrastructure` has its own layer id (in v2.6 it was aliased to
  // `design.rg`). `rg` stays `design.rg` for v2.6 back-compat.
  infrastructure: 'design.infrastructure',
  motivation: 'governance.motivation',
  capability: 'governance.capability',
  decisions: 'governance.decisions',
  'test-cases': 'governance.tests',
  org: 'governance.org',
  organization: 'governance.org',
  ui: 'design.ui',
  interactions: 'design.ui',
  roadmap: 'governance.roadmap',
  'value-stream': 'governance.value-stream',
  leverage: 'governance.leverage',
  blueprint: 'blueprint',
  // A migration sits outside both planes. Its layer is its own, and because both adapters
  // derive a plane from the layer prefix and accept only `design` and `governance`, this one
  // yields no plane without either of them learning what a migration is.
  migration: 'migrations',
  migrations: 'migrations',
};
