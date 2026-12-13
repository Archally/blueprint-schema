# Blueprint Schema Reference

Complete reference for Archally Blueprint Schema definitions. Covers entity types, ID patterns, versioning, traceability, and modeling conventions.

> **Priority order:** Domain-first (B) > Ops-first (C) > Contract-first (A). Blueprint is Project Memory.

---

## 1. What is a Blueprint?

A blueprint is a multi-layer machine-readable specification of a software system. It captures domain vocabulary (concepts), invariants (rules), interactions (operations), design decisions, business intent (motivation), and runtime behavior — all in one coherent model.

Blueprints are consumed by AI agents and humans alike. Every schema field is described. Every ID is typed and traceable across layers.

---

## 2. Architecture

Two planes + one cross-cutting metamodel:

```
┌──────────────────────────────────────────────────────────┐
│                       METAMODEL                          │
│           ID patterns · versioning · shared vocab        │
└────────────────────┬─────────────────────────────────────┘
                     │ consumed by both planes
          ┌──────────┴──────────┐
          │                     │
┌─────────┴────────┐ ┌──────────┴──────────────┐
│   DESIGN PLANE   │ │   GOVERNANCE PLANE       │
│   What & How     │ │   Why & Proof            │
│                  │ │                          │
│ arch             │ │ motivation               │
│ concepts         │ │ capability               │
│ rules            │ │ decisions                │
│ domain           │ │ test-cases               │
│ models           │ │ organization   (v2.2)    │
│ infrastructure   │ │ roadmap        (v2.5)    │
│ story            │ │                          │
│ dynamics         │ │                          │
│ quality          │ │                          │
│ interactions     │ │                          │
└──────────────────┘ └──────────────────────────┘
```

---

## 3. Schema Inventory

| Schema | Plane | Purpose |
|--------|-------|---------|
| `metamodel.schema.yaml` | Cross-cutting | Typed ID refs, versioning, shared vocabulary |
| `migration.schema.yaml` | Cross-cutting | Model migrations: entities, properties, relationships, meta changes |
| `arch.schema.yaml` | Design | Bounded contexts, services, contracts, dependencies |
| `concepts.schema.yaml` | Design | Domain vocabulary, actors, enumerations, state/lifecycle |
| `rules.schema.yaml` | Design | Business rules, invariants, transitions |
| `domain.schema.yaml` | Design | Operations with protocols, payloads, responses |
| `models.schema.yaml` | Design | Data shapes (OpenAPI/AsyncAPI compatible) |
| `infrastructure.schema.yaml` | Design | Infrastructure resources, deployment topology |
| `story.schema.yaml` | Design | Processes, user stories and use cases |
| `dynamics.schema.yaml` | Design | Concurrency, parallelism, ordering, race conditions |
| `quality.schema.yaml` | Design | Metrics, KPIs, SLOs, SLAs, security, compliance, observability |
| `motivation.schema.yaml` | Governance | Vision (identity/north-star), goals, non-goals, risks, assumptions, trade-offs |
| `capability.schema.yaml` | Governance | Business capability map (hierarchical) |
| `decisions.schema.yaml` | Governance | Architecture Decision Log (ADR) |
| `test-cases.schema.yaml` | Governance | Test cases validating rules, operations, concepts |
| `organization.schema.yaml` | Governance | Organizational hierarchy: parties, departments, teams (v2.2) |
| `interactions.schema.yaml` | Design | UI screens, reusable visual components (v2.8), actions, and navigation with cross-links (v2.2) |
| `roadmap.schema.yaml` | Governance | Product milestones with deliverables and success criteria (v2.5); execution-tier work items / WBS with sprint cadence and typed relations (v2.7.2) |

> **Note:** In v2.6 and earlier, `infrastructure.schema.yaml` was named `rg.schema.yaml`, `interactions.schema.yaml` was `ui.schema.yaml`, and `organization.schema.yaml` was `org.schema.yaml`. The v2.7 names are used throughout this document.

### Slice Layout (Recommended for Large Blueprints)

When `layout.mode: slices` is set in `blueprint.yaml`, domain slices are **business domain directories** directly under `.blueprint/` (not nested under `domains/`). A slice groups artifacts by business domain; bounded contexts are architectural boundaries defined in `arch.yaml` and may map 1:1 to slices or subdivide them:

```
.blueprint/
  blueprint.yaml
  # Root-level (optional — only when shared/system content exists)
  arch.yaml                 # System architecture, bounded context map
  motivation.yaml           # System goals
  quality.yaml, capability.yaml, decisions.yaml, dynamics.yaml, infrastructure.yaml

  identity/                 # Domain slice (kebab-case)
    capability.yaml
    concepts.yaml
    decisions.yaml
    domain.yaml
    dynamics.yaml
    models.yaml
    motivation.yaml
    quality.yaml
    infrastructure.yaml
    rules.yaml
    story.yaml
    test-cases.yaml
    README.md               # Slice-specific explanation
  adventure/
    ...
```

A context declares the domain it realizes with `domain_ref`, naming a `DMN###` from the root
`domains[]` registry. That is the problem space, and it is a different question from which folder
the files sit in: a slice is a filesystem partition, and which slice holds a domain's model is
derived from where its contexts are declared.

- **Slices:** Each subfolder is a full artifact set. Use `{slice}.{PREFIX}{NNN}` IDs (e.g. `adventure.CN001`, `identity.CMD001`).
- **Id bands:** A slice may reserve numeric ranges of a typed id prefix with `bands[]`, each naming a `prefix`, a `from` and a `to`. Reserve one where the ids carry NO scope, because those share one numbering space across the whole model and several slices allocating into the prefix have to divide it; declaring the division lets an allocator reserve inside it, and semantic validation report an id that landed outside it. Ids written in the scoped form above need no band - every slice can start at 001 and none of them collide. Optional per prefix - a prefix nobody bands is unconstrained.
- **Root files:** Only add root-level design/governance files for **shared entities** (used by multiple slices) or **system-level content** (arch, goals, quality). Do not create root `concepts.yaml`, `rules.yaml`, etc. if they would only duplicate slice content.
- **Which files form a model:** the root document `blueprint.yaml` at the model root, plus every file named `<layer>.yaml` or `<topic>.<layer>.yaml` at any depth (`orders/domain.yaml`, `orders/pricing.domain.yaml`). `<layer>` is one of `arch`, `capability`, `concepts`, `decisions`, `domain`, `dynamics`, `infrastructure`, `interactions`, `leverage`, `models`, `motivation`, `organization`, `quality`, `roadmap`, `rules`, `story`, `test-cases`, `value-stream` (the v2.6 names `rg`, `ui` and `org` are still read). Migrations are `migration.yaml` or `<name>.migration.yaml`, and their register is `migrations.yaml`. `.yml` is accepted wherever `.yaml` is. The narrative file is `story.yaml`: it holds `processes`, `user_stories` and `use_cases`. Any other file in the model directory (a README, a deployment manifest) is not part of the model: it is not schema-checked, its ids satisfy no reference and its references are not resolved. Validation reports three kinds of file as errors, each naming the file: a name that looks like a model file and is not one (`orders-domain.yaml`, `orders.blueprint.yaml`; the message names the spelling that is read), the retired name `process.yaml` (rename it `story.yaml`, and `orders.process.yaml` to `orders.story.yaml`), and a root document below the model root or a second one at the root.
- **Note:** A "domain slice" is a business domain directory (subfolder); the file `domain.yaml` is a blueprint artifact — the two are unrelated. Bounded contexts are defined in `arch.yaml`.

---

## 4. Versioning

| Level | Field | Required | Example |
|-------|-------|----------|---------|
| Schema definition | `$id` (URN) | Yes | `urn:archally:blueprint:concepts:2.0.0` |
| Document | `version` | Yes | `"1.3.0"` |
| Document | `schemaVersion` | No | `"2.8.119"` |
| Entity | `version` | No | `"1.0.0"` |

SemVer rules: **major** = breaking change, **minor** = new optional capability, **patch** = docs/clarification.

### Schema target and content revision

```yaml
name: Orders
version: "1.4.0"
schemaVersion: "2.8.119"
```

The optional `schemaVersion` targets a schema release. The `version` identifies this model's
content revision. The v2.8 schema accepts canonical strings `2.8.<patch>` with no leading zero
in the patch, plus `2.2.0` through `2.7.0` at minor intervals. A legacy `2.8.0` declaration
may record the line the author used. A nonzero patch requires a validator with schema 2.8.120
or newer on this line.

Validation uses the local schema tree and independently checks document shapes and references.
If the root targets a newer patch on the installed line, validation reports the two versions
in an advisory when the installed patch is known. Other documents may declare their targets too.
Only the root declaration triggers the advisory. A custom schema tree without a release stamp
has unknown patch capability.

When the root omits `schemaVersion`, the standalone validator uses the directory's version or
a schema selection supplied through a flag, configuration or the environment. If a tree is
supplied and the validator cannot infer the line, it applies the current semantic checks.
Server discovery requires a declaration in versioned major/minor directories. It can treat
omission in legacy directories as `2.0.0` when configured. Omitting the field on another
document leaves its target unspecified.

**Version 2.8.119.** Inline relationships and named associations accept the optional
`subject_cardinality` field. Tools using an earlier closed schema require the previous
representation. When converting for those tools, use an equivalent legacy pair if the predicate
allows it and both bounds and the relation's meaning can be preserved. Leave other conversions for
author review, including named associations whose identity or meaning would change.

### Concept relationship multiplicities

An inline relationship takes the declaring concept as its subject. A named association specifies
`subject` explicitly. In either form, a single-end `cardinality` tells how many objects can be
related to each subject. `subject_cardinality` tells how many subjects can be related to each
object. Use values such as `"0..1"`, `"1..*"` and `"0..*"`.

This Whole contains one or more Parts. Each Part belongs to zero or one Whole.

```yaml
version: "1.0.0"
concepts:
  - id: parts.CN001
    name: Whole
    relationships:
      - predicate: contains
        object: parts.CN002
        cardinality: "1..*"
        subject_cardinality: "0..1"
  - id: parts.CN002
    name: Part
```

In this named association, each Import uses one or more Templates. Each Template may be used
by any number of Imports, including none.

```yaml
version: "1.0.0"
concepts:
  - id: imports.CN001
    name: Import
  - id: imports.CN002
    name: Template
associations:
  - id: imports.ASC001
    predicate: uses
    subject: imports.CN001
    object: imports.CN002
    cardinality: "1..*"
    subject_cardinality: "0..*"
```

A legacy `cardinality` ratio such as `"1:*"` supplies the maximum at each end in subject-to-object
order. Both minima remain unknown unless a separate claim supplies one. Omit bounds you do not
know. An unsupported spelling remains visible as raw text and supplies no interpreted bound.
Claims that disagree about the same end in one declaration or a unique inverse containment pair
produce an advisory with the declaration locations. The claims remain available for review.

Blueprint also accepts compatible legacy pairs. Write the Whole and Part example as a
`contains` row on Whole with `cardinality: "1..*"` and a `part-of` row on Part with
`cardinality: "0..1"`. When Blueprint can establish that the pair agrees, reads show the bounds
it contributes and the evidence from both declarations.

Use the Archally Pro Blueprint CLI's `bp neighbors <project> <id> --direction both` or Blueprint
MCP `get_neighbors` with `direction: both` from either concept. Each bound stays tied to its
authored endpoint. Text reads label derived whole/part wording. Structured reads retain the
declared predicate and direction, and each legacy row keeps its own identity.

---

## 5. ID Patterns

Every typed id band a blueprint can carry. The table is the registry: a family that is not here has
no prefix reserved, and two families claiming one prefix is the failure it exists to prevent.
`npm run id-band-check` compares it against the patterns the schema declares, so a band added to the
schema without a row here fails on the same commit.

All IDs support an optional context prefix using dot notation (e.g. `billing.CN001`), except where
the Pattern column says otherwise.

### Concepts and rules

| Entity | Pattern | Example |
|--------|---------|---------|
| Concept | `CN\d{3}` | `CN001`, `billing.CN001` |
| Concept attribute | `CAT\d{3,}` | `CAT001` |
| Actor | `ACT\d{3}` | `ACT001` |
| Persona | `PER\d{3,}` | `PER001` |
| Enumeration | `EN\d{3}` | `EN001` |
| Association | `(ASC\|AS)\d{3}` | `ASC001` |
| Rule | `(SR\|CR\|DR\|EQ\|VR)\d{3}` | `SR001`, `billing.SR001` |
| Transition | `TR\d{3}` | `TR001` |

Rule prefixes: `SR`=structural, `CR`=classification, `DR`=derivation, `EQ`=equivalence, `VR`=validation.

### Operations and payloads

| Entity | Pattern | Example |
|--------|---------|---------|
| Command | `CMD\d{3}` | `CMD001` |
| Event | `EVT\d{3}` | `EVT001` |
| Query | `QRY\d{3}` | `QRY001` |
| Document | `DOC\d{3}` | `DOC001` |
| Error | `ERR\d{3,}` | `ERR001` |
| Model | `MDL\d{3,}` | `MDL001` |

### Architecture and the problem space

| Entity | Pattern | Example |
|--------|---------|---------|
| Bounded context | `BC\d{3,}` | `BC001` |
| Service | `SVC\d{3,}` | `SVC001` |
| Message channel | `MCH\d{3,}` | `MCH001` |
| Package (third-party) | `PKG\d{3,}` | `PKG001` |
| Domain | `DMN\d{3,}` | `DMN001` (no context prefix) |
| Subdomain | `SDM\d{3,}` | `SDM001` (no context prefix) |
| Product | `PDT\d{3,}` | `PDT001` (no context prefix) |
| Change stream | `CS\d{3,}` | `CS001` (no context prefix) |
| Probe | `PRB\d{3,}` | `PRB001` |

### Infrastructure

| Entity | Pattern | Example |
|--------|---------|---------|
| Infrastructure resource | `IR\d{3,}` | `IR001` |
| Environment | `ENV\d{3,}` | `ENV001` |
| Resource type | `RT\d{3,}` | `RT001` |
| Binding | `BND\d{3,}` | `BND001` |
| Deployment scope | `DSC\d{3,}` | `DSC001` |
| Telemetry flow | `TFL\d{3,}` | `TFL001`, `shop.TFL001` |
| Log convention | `LGC\d{3,}` | `LGC001` |
| Telemetry stream | `TSM\d{3,}` | `TSM001` (declared inside a store's `telemetry_roles`) |
| Telemetry viewpoint | `VPT\d{3,}` | `VPT001` |
| Observability signal | `OBS\d{3,}` | `OBS001` (optional id on a quality observability signal) |

### Narrative

| Entity | Pattern | Example |
|--------|---------|---------|
| Process | `PRC\d{3}` | `PRC001`, `orders.PRC001` |
| Process activity | `PA\d{3}` | `PA001` |
| Process activity step | `PAS\d{3,}` | `PAS001` (unique within one activity, no context prefix) |
| User story | `US\d{3,}` | `US001`, `orders.US001` |
| Use case | `UC\d{3,}` | `UC001`, `orders.UC001` |
| Use case step | `UCS\d{3,}` | `UCS001` (unique within one main scenario; no context prefix) |

### Interactions

| Entity | Pattern | Example |
|--------|---------|---------|
| Screen | `SCR\d{3}` | `SCR001` |
| Visual component | `VCP\d{3}` | `VCP001`, `orders.VCP001` |
| UI action | `UAC\d{3}` | `UAC001` |
| UI navigation | `UNV\d{3}` | `UNV001` |

### Dynamics

| Entity | Pattern | Example |
|--------|---------|---------|
| Parallelism | `PAR\d{3}` | `PAR001` |
| Ordering | `ORD\d{3}` | `ORD001` |
| Race condition | `RC\d{3}` | `RC001` |

### Quality

| Entity | Pattern | Example |
|--------|---------|---------|
| Metric | `MT\d{3}` | `MT001` |
| KPI | `KPI\d{3}` | `KPI001` |
| SLO | `SLO\d{3}` | `SLO001` |
| SLA | `SLA\d{3}` | `SLA001` |
| Security | `SEC\d{3}` | `SEC001` |
| Compliance | `CMP\d{3}` | `CMP001` |
| Resilience | `RES\d{3}` | `RES001` |

### Governance

| Entity | Pattern | Example |
|--------|---------|---------|
| Decision | `(DC\|D)\d{3}` | `DC001`, `billing.DC001` |
| Business decision | `BD\d{3,}` | `BD001` |
| Goal | `(GL\|G)\d{3}` | `GL001` |
| Non-goal | `NG\d{3}` | `NG001` |
| Risk | `(RSK\|R)\d{3}` | `RSK001` |
| Assumption | `(ASM\|A)\d{3}` | `ASM001` |
| Trade-off | `(TRO\|T)\d{3}` | `TRO001` |
| Inquiry | `INQ\d{3,}` | `INQ001` |
| Concern | `CNC\d{3,}` | `CNC001` |
| Question | `QN\d{3,}` | `QN001`, `billing.QN001` |
| Finding | `FN\d{3}` | `FN001` |
| Leverage point | `LP\d{3}` | `LP001` |
| Watch item | `(WCH\|W)\d{3}` | `WCH001` |
| Capability | `CAP\d{3}` | `CAP001` |
| Value stream | `VS\d{3,}` | `VS001` |
| Fitness function | `FF\d{3}` | `FF001` |
| Test (happy / edge / error) | `(TC\|EC\|ER)\d{3}` | `TC001`, `EC001`, `ER001` |
| Migration | `MIG\d{3}` | `MIG001` |
| Milestone | `MS\d{3,}` | `MS001`, `roadmap.MS001` |
| Work item | `WI\d{3,}` | `WI001`, `roadmap.WI001` |
| Party / Department / Team | `(PRT\|DPT\|TM)\d{3}` | `PRT001`, `DPT001`, `TM001` |

### Bands accepted in two spellings

Seven bands are written two ways. The longer spelling is the one to write; the shorter one still
validates on this line and stops validating in the next major, and a model carrying it is reported
by name with its replacement.

| Write | Also accepted | Entity |
|-------|---------------|--------|
| `DC###` | `D###` | Decision |
| `RSK###` | `R###` | Risk |
| `GL###` | `G###` | Goal |
| `TRO###` | `T###` | Trade-off |
| `ASM###` | `A###` | Assumption |
| `ASC###` | `AS###` | Association |
| `WCH###` | `W###` | Watch item |

The pairs are declared as `x-retired-bands` in `metamodel.schema.yaml`, which is what the validator
and the model update both read.

**Operation ID numbering:** Use a single counter across all operation kinds within a slice. IDs reflect creation order, not kind-specific sequences. Gaps within a prefix are expected (e.g., CMD001, EVT002, CMD003 - there is no CMD002).

**ID-kind consistency:** The operation ID prefix must match the `kind` field. Validator warns on mismatch.

---

## 6. Naming Conventions

- **File names**: kebab-case (`test-cases.schema.yaml`)
- **SpecPath segments**: kebab-case (`test-cases.happy-path.TC001`)
- **Property names**: snake_case (`logic_tuple`, `change_kind`)
- **Context prefixes**: kebab-case (`order-mgmt`)
- **Enum values**: kebab-case (`event-driven`, `very-low`)

---

## 7. Profiles (Extensibility)

Profiles allow domains to extend the blueprint without forking core schemas.

**How profiles work:**
1. Define a profile in `blueprint.yaml` -> `profiles[]`
2. Add schema files that extend or complement core schemas
3. Document constraints the profile enforces
4. Tooling loads core + profile schemas for validation

**Example — Healthcare profile:**
```yaml
profiles:
  - name: healthcare
    description: "HIPAA compliance, patient data, clinical concepts."
    extends:
      - quality.schema.yaml
      - concepts.schema.yaml
    schemas:
      - file: "./profiles/healthcare/hipaa-compliance.schema.yaml"
        description: "HIPAA-specific compliance requirements."
    constraints:
      - "All concepts with PII must have compliance_ref to CMP entries"
      - "All operations handling patient data must have SEC entries"
```

**Profile design rules:**
1. Profiles MUST NOT remove or weaken core schema constraints
2. Profiles MAY add required fields to specific entity types
3. Profiles MAY introduce new schemas alongside core ones
4. Core schemas remain valid without any profile

---

## 8. Getting Started

### Minimal Blueprint (~10 lines)

The smallest valid blueprint. Two files, one concept.

```yaml
# blueprint.yaml
version: "1.0.0"
name: "Todo App"
```

```yaml
# concepts.yaml
version: "1.0.0"
concepts:
  - id: CN001
    term: "Todo Item"
    summary: "A task to be completed"
    definition: "A unit of work with a title and completion status"
```

### Medium Blueprint (~80 lines)

A small service with concepts, rules, one operation, one process, one test, and a goal. Shows cross-layer traceability.

```yaml
# concepts.yaml
version: "1.0.0"
concepts:
  - id: CN001
    term: "Order"
    summary: "A customer purchase request"
    definition: "Collection of items a customer wants to buy"
    states:
      - name: draft
      - name: submitted
      - name: confirmed
    initial_state: draft
    terminal_states: [confirmed]
    transition_rules: [TR001]
actors:
  - id: ACT001
    name: "Customer"
    type: human
    summary: "End user placing orders"
```

```yaml
# rules.yaml
version: "1.0.0"
structural:
  - id: SR001
    name: "Order must have items"
    summary: "An order requires at least one item"
    logic:
      then: "Order.items.count > 0"
    modality: necessary
    concepts: [CN001]
transition:
  - id: TR001
    name: "Submit order"
    summary: "Order transitions from draft to submitted"
    concept: CN001
    from: draft
    to: submitted
    guard:
      when: "all items validated"
```

```yaml
# domain.yaml
version: "1.0.0"
name: "Orders"
operations:
  submitOrder:
    id: CMD001
    kind: command
    name: "Submit Order"
    governed_by:
      - rule: SR001
    postconditions:
      - rule: TR001
```

```yaml
# motivation.yaml
version: "1.0.0"
goals:
  - id: GL001
    statement: "Process orders within 2 seconds"
    priority: high
```

```yaml
# test-cases.yaml
version: "1.0.0"
happy_path:
  - id: TC001
    name: "Submit valid order"
    summary: "Order with items submits successfully"
    validates:
      rules: [SR001, TR001]
      operations: [CMD001]
```

### Full Blueprint

A complete e-commerce bounded context with all planes populated demonstrates all schemas in a cohesive example: architecture with contracts, concepts with actors and enumerations, rules with transitions, operations, models, a process, dynamics, quality with metrics/SLOs, motivation with goals/risks, capabilities, decisions, and tests.

---

## 9. Traceability Map

Goals, risks, assumptions, inquiries and findings share the same optional `affects` fields.
Alongside the target lists below, `operation_refs`, `concept_refs` and `process_refs` name
operations, concepts and whole processes. `context_refs` names slices by scope and creates
no link. Each typed ID names only the declared element or part. List each target once.

Cross-layer reference paths for tooling validation:

| From | To | Via | Strength |
|------|----|-----|----------|
| Goal | KPI | `goal.kpi` | Optional (recommended) |
| KPI | Metric | `kpi.metric` | Required if KPI exists |
| Metric | Operation/Concept | `metric.measures` | Optional |
| SLO | Metric + Operations | `slo.metric`, `slo.operations` | Required if SLO exists |
| SLA | SLOs | `sla.slos` | Required if SLA exists |
| Capability | Operations | `capability.operations` | Optional |
| Capability | Domains / Bounded contexts | `capability.realized_in` | Optional (v2.8) |
| Capability | Products it is available in (PDT###), declared in `blueprint.yaml` `products[]`; a capability without the list takes the nearest stating ancestor's | `capability.products` | Optional (v2.8) |
| Migration | Accountable team (TM###), the one team that answers for the migration | `migration.owned_by.team` | Optional (v2.8) |
| Migration | Executing teams (TM###), each team that carries it out; absent, the accountable team carries it out alone | `migration.executed_by[].team` | Optional (v2.8.121) |
| Migration | Change stream (CS###), declared in `blueprint.yaml` `change_streams[]` | `migration.change_stream_ref` | Optional (v2.8) |
| Migration | Bounded contexts and domains it changes, stated where its changes cannot show them | `migration.reach` | Optional (v2.8) |
| Decision | Motivation | `decision.motivation_refs` | Optional (recommended) |
| Decision | Capability | `decision.capability_refs` | Optional |
| Decision | Related decisions or migrations in the model, plus URLs or labels for outside records | `decision.links.related` | Optional |
| Decision | Participants by role (ACT### or TM###): who decides, who is consulted, who is informed; an empty `consulted` or `informed` states nobody, an absent role is not recorded | `decision.participants.{decision_makers,consulted,informed}` | Optional (v2.8) |
| Migration register entry | Decisions that motivated it | `migrations[].related_decisions` | Optional (v2.8) |
| Migration business case | Assumptions the estimate rests on | `business_case.assumption_refs` on `migration` or `migrations[]` | Optional (v2.8) |
| Test | Rules/Operations/Concepts | `test.validates` | Required |
| Operation | Rules | `operation.governed_by` | Required (typed ref) |
| Rule | Concepts | `rule.concepts` | Optional (recommended) |
| Concept | Transition rules | `concept.transition_rules` | Optional |
| Concept attribute | Model property | `represents[].property_map` | Optional (v2.2) |
| Model | Concept | `represents[].concept` | Optional (v2.2) |
| Decision | Models/Processes/UI | `declared_impact.direct` | Optional (v2.2) |
| Test | Models/Processes/UI/Ownership | `test.validates` | Optional (v2.2) |
| Screen | Models | `screen.uses_models` | Optional (v2.2) |
| Screen | Processes | `screen.processes` | Optional (v2.2) |
| Action | Operations | `action.triggers_operations` | Optional (v2.2) |
| Navigation | Screens | `navigation.from/to` | Required (v2.2) |
| Entity | Team/Dept/Party, or a name | `owned_by` | Optional (v2.2; a name from v2.8) |
| Entity | Source code | `code_refs` | Optional (v2.4) |
| Concept | DDD classification | `stereotype` | Optional (v2.4) |
| Question | Operations | `answered_by` | Optional (v2.4) |
| Question | Concepts | `concepts` | Optional (v2.4) |
| Question | Goals | `motivated_by` | Optional (v2.4) |
| Service | API URLs | `servers` | Optional (v2.4) |
| Operation | Test examples | `examples` | Optional (v2.4) |
| User Story | Actor | `user_story.actor` | Required (v2.5) |
| User Story | Operations | `user_story.operations` | Optional (v2.5) |
| User Story | Tests | `user_story.test_cases` | Optional (v2.5) |
| User Story | Use Case | `user_story.use_case` | Optional (v2.5) |
| Use Case | Actor | `use_case.primary_actor` | Required (v2.5) |
| Use Case | User Stories | `use_case.user_stories` | Optional (v2.5) |
| Use Case | Processes | `use_case.processes` | Optional (v2.5) |
| Use Case | Process activity step | `activity_step_ref` on a main or branch step | Optional (v2.8) |
| Use Case | Operations and UI | `operation`, `screen`, `ui_action` on a standalone main or branch step | Optional |
| Milestone | Milestones | `milestone.dependencies` | Optional (v2.5) |
| Milestone | Deliverables | `milestone.deliverables[].ref` | Optional (v2.5) |
| Question | Owner | `question.owner` | Optional (v2.5) |
| Risk | Owner | `risk.owner` | Optional (v2.5) |
| Question / KPI / Capability / Risk / Inquiry | Owner: an actor or a team (`owner_ref`) | `owner` | Optional (v2.8) |
| Goal / Risk / Assumption / Inquiry / Finding | Bounded contexts (BC###) | `affects.bounded_context_refs` | Optional (v2.8) |
| Goal / Risk / Assumption / Inquiry / Finding | Services (SVC###) | `affects.service_refs` | Optional (v2.8) |
| Goal / Risk / Assumption / Inquiry / Finding | Third-party packages (PKG###) | `affects.package_refs` | Optional (v2.8) |
| Goal / Risk / Assumption / Inquiry / Finding | Capabilities and features by declared ID | `affects.capability_refs` | Optional (v2.8) |
| Goal / Risk / Assumption / Inquiry / Finding | Process activities by declared ID | `affects.process_activity_refs` | Optional (v2.8) |
| Goal / Risk / Assumption / Inquiry / Finding | Model elements and their parts by declared typed ID, such as an infrastructure resource, resilience requirement or concept attribute | `affects.element_refs` | Optional (v2.8) |
| Watch item | Risks (RSK###) and findings (FN###) the watch item concerns | `watchlist[].risk_refs`, `watchlist[].finding_refs` | Optional (v2.7) |
| Inquiry | Findings (FN###) | `inquiry.finding_refs` | Optional (v2.8) |
| Inquiry | Addressee, who is expected to answer it now: an actor (ACT###) or a team (TM###), or a name alone that draws no edge; never inferred from `owner` | `inquiry.asked_of.actor`, `inquiry.asked_of.team` | Optional (v2.8) |
| Inquiry | Earlier addressees, oldest first, each with how the inquiry left them (`redirected`, `partly-answered`, `reassigned`) | `inquiry.previously_asked_of[].asked_of.actor`, `inquiry.previously_asked_of[].asked_of.team` | Optional (v2.8) |
| Decision | Bounded contexts / Services / Third-party packages | `declared_impact.direct.bounded_contexts`, `declared_impact.direct.services`, `declared_impact.direct.packages` | Optional (v2.8) |
| Service | Libraries it is built on: a service (SVC###), normally `kind: library`, or a third-party package (PKG###), in one list | `service.imports` | Optional (v2.8) |
| Service | Services it forwards requests to (SVC###), stated by a gateway or a backend for frontend (`service.role`) | `service.routes_to` | Optional (v2.8) |
| Service | Deployable host service (SVC###) or nonempty unique list of host services supplying its runtime boundary; each host must be `webapp`, `api`, `service` or `worker` (or another non-library service with `standalone_runtime: true`) with no `runs_in` of its own, and hosted service may not declare `servers` or `standalone_runtime` | `service.runs_in` | Optional (v2.8) |
| Service | Bounded contexts (BC###) explicitly served by a standalone or hosting service container | `service.serves_context_refs` | Optional (v2.8) |
| Infrastructure resource | A service it forwards requests to (SVC###), for `type: routes_to` only; every other verb names a resource (IR###) | `resource.relations[].target` | Optional (v2.8) |
| Infrastructure resource | System party (PRT###, `kind: system`) a logical `database` or `broker` container belongs to | `resource.system_ref` | Optional (v2.8) |
| Infrastructure resource | Bounded contexts (BC###) explicitly served by a logical `database` or `broker` resource that declares `system_ref` | `resource.serves_context_refs` | Optional (v2.8) |
| Package | Supplier party (PRT###) | `package.vendor_ref` | Optional (v2.8) |
| Shared-data contract | The store the shared data lives in (IR###) | `contracts.shareddata.store_ref` | Optional (v2.8) |
| Link evidence | The target of a link its owner already states, as a map key: a service, package, resource, operation, broker, store or channel | `link_provenance.<field>.<target>` on a service, a contract, a channel, a subscription, a topic or a queue | Optional (v2.8) |

Enforcement levels:
- **Required:** Schema validation rejects if missing
- **Recommended:** Tooling warns if missing; not schema-enforced
- **Optional:** Available for depth; no validation

### Which operations realize a capability (`realized_in`, `operations`)

A capability says where it is realized in two ways, at two grains:

- **`realized_in`** names the modules that realize it: problem-space domains (`DMN###`, declared
  in `blueprint.yaml` `domains[]`) and bounded contexts (`BC###`, the arch context id, optionally
  prefixed). A domain's operations are those whose document names that domain in its header
  `domain_ref` (or, without one, those in the slice folder named after the domain); a bounded
  context's operations are those its services provide. Subdomain ids, slice scopes and kebab
  context names are not accepted, and an id nothing declares is a cross-reference error.
- **`operations`** lists operations one by one. A listing is the stated attribution and takes
  precedence over every module default: an operation listed under at least one capability is
  attributed to exactly the capabilities that list it, whichever modules other capabilities name.
  An empty list states nothing.

So a module split across capabilities is written as `realized_in` on the capability that holds most
of it, plus an `operations` listing on each capability that holds an exception. Attribution is
many-to-many: several capabilities may name one module, one capability may name several, and one
operation may be listed under several capabilities. It is never inherited: a capability is not
credited with its children's operations or its parent's, and a roll-up follows `children`.

In the built model graph each capability is linked to the modules it names and to every operation
attributed to it, one link per capability and operation, and each operation link records whether
the attribution was stated in `operations` or came from a module, and from which modules.

From those operation links the graph also links each process and use case to every capability it
supports: one link per capability that realizes at least one operation the process orders, or the
use case's main scenario or alternative flows name. Each link counts the distinct operations the
capability realizes there against all the distinct operations the process or use case holds, names
the origins that contributed, and, for a process, says whether its trigger operation is among them.
An operation realized by two capabilities counts for both, so the shares of one process overlap and
do not add up to its total. An operation named only in a process's trigger, a subprocess's
operations, and the operations of the processes a use case lists are not credited.

The semantic checker reports two signals at info: an operation realized by two capabilities that
are not one another's ancestor or descendant (`operation-realizes-two-capabilities`), and a
capability whose subtree realizes no operation, once at the topmost such capability, with the
reason (`capability-realized-nowhere`).

```yaml
capabilities:
  - id: CAP001
    name: Order Management
    level: 1
    realized_in: [DMN001, BC003]        # every operation of the sales domain and of BC003
  - id: CAP002
    name: Returns
    level: 1
    operations: [orders.CMD007]         # an operation of BC003 that belongs here, not to CAP001
```

### Evidence and certainty

Design entities, including test cases, cite their sources in `provenance.evidence[]`.
Governance entities that carry evidence directly use `evidence[]`: capabilities, decisions,
leverage points, value streams, and motivation's vision, goals, non-goals, risks, assumptions,
trade-offs and inquiries. Each item requires `kind` and `summary`; `source` identifies the URL
or written source and `date` records when the evidence was collected.

An item may state `certainty: speculative | probable | confirmed` for the assertion it supports,
including an inferred association between a source record and a test. Speculative means assumption
or analogy, probable means partial evidence, and confirmed means research or stakeholder agreement.
Missing item certainty is unstated, with no default. Several items may cite different records and
state different certainty values. Enclosing entity or provenance certainty remains a separate
judgement; `confidence_impact: supports | weakens | invalidates` states the direction of the
item's effect on confidence, independently of its certainty. Sources remain evidence, while
`code_refs` locates implementation and `validates` states test-to-blueprint traceability.

### Evidence for an architectural link

An entity's `provenance` is about the entity. A link between two entities, such as a dependency
between bounded contexts or a relation between two resources, states its own evidence, in the same
`provenance` shape, and the evidence of the records at either end is not evidence for it. A link
without evidence of its own states none.

Where the link is an object of its own, it carries `provenance` itself:

| Link | Field |
|---|---|
| A bounded context's dependency on another context or an external system | `dependency.provenance` |
| An infrastructure relation, for every verb and either kind of target | `resource.relations[].provenance` |
| A service's abstract infrastructure need | `service.needs[].provenance` |
| A service's deployment at a server for an environment | `service.servers[].provenance` |
| A binding's realization of a type or need in an environment | `binding.provenance` |
| An operation's protocol binding | `operation.exchange.provenance` |

Where the link is a reference written in a list or a single field, the record that writes it
carries `link_provenance`: a map keyed by the field's name, then by the target exactly as written
there, whose values are `provenance`. The map describes links its record states; it neither adds a
link nor redirects one, and one entry covers every occurrence of its target in a list. A single
reference has at most one entry.

| Record | Fields `link_provenance` may name |
|---|---|
| Service | `imports`, `uses`, `routes_to`, `resource_refs` |
| Contract of every kind that lists operations | its operation lists: `expose`, `call`, `send`, `receive`, `provide`, `consume`, `write`, `read`; a messaging contract also `broker_ref`, a shared-data contract also `store_ref` |
| GraphQL contract | `queries`, `mutations`, `subscriptions`, keyed by field name, never by operation reference |
| Message channel | `broker_ref` |
| Messaging contract subscription | `channel_ref` |
| Topic or queue of an operation's exchange | `channel_ref` |
| Test UI validation (`validates.ui.link_provenance`) | `screens`, `actions`, `navigation`, `components` |

Every contract kind also carries `provenance` for the contract as a whole; it is not evidence for
any one operation the contract lists. A key that is a typed id resolves like every other reference,
so a key naming nothing declared is a cross-reference error.

The records at a link's ends state their own evidence in the same shape, and it is about the record
alone: it is not evidence for a link the record takes part in, and a link's evidence is not evidence
for the record. Beside the entities that already carry it, these records carry `provenance`:

| Record | Field |
|---|---|
| Message channel | `channels[].provenance` (evidence for its broker stays in `link_provenance.broker_ref`) |
| Infrastructure resource | `resources[].provenance` |
| Environment, in its object form | `environments[].provenance` |
| Deployment scope | `deployment_scopes[].provenance` |
| Access grant, one per grant | `resources[].access[].provenance` |

```yaml
services:
  - id: SVC001
    name: order-api
    uses: [SVC002]
    link_provenance:
      uses:
        SVC002:
          certainty: confirmed
          evidence:
            - kind: codebase-analysis
              source: services/orders/payments-client.ts
              date: "2026-11-02"
              summary: The order service builds a payments client at start-up.
    contracts:
      openapi:
        contract_name: orders-api
        expose: [orders.CMD001]
        link_provenance:
          expose:
            orders.CMD001: { certainty: probable }
```

### Implementation status (`implementation`)

`code_refs` say *where* an element is implemented. `implementation` says *whether* it is, and it is
a status rather than a reference, which is why it has no row in the table above.

| Value | Meaning |
|---|---|
| `as-is` | The element exists in the system today. In a model that traces code, `code_refs` say where. |
| `wip` | It is being built. Some code exists; the element is not yet what the model describes. |
| `to-be` | It is planned or proposed and does not exist yet. |
| `unclear` | The modeler looked and cannot say. |

**Absent means unclear, never `as-is`.** A model states implementation; it is not assumed, and it
is not inferred from the presence of `code_refs` - a reference can name the file an element will
live in as legitimately as one it already occupies.

Eighteen definitions carry the field, being every design-plane definition that also carries
`code_refs` apart from `user_story` and `use_case`, which state intent and carry their own delivery
state: `concept`, `actor`, `enumeration` and `association`; `operation` and `error_entry`;
`service`; `resource`; `rule` and `transition_rule`; `process`; `screen`, `action` and
`navigation`; `parallelism_opportunity`, `ordering_constraint` and `race_condition`; and
`model_schema`. Governance entities do not carry it: an element can claim to be implemented only
where it can also say where in the code it is.

Two semantic rules compare the claim with the evidence.
`implementation-as-is-without-code-refs` reports an `as-is` element that names neither `code_refs`
nor - for a resource - `iac_refs`, or whose only references have `role: planned` or `role: gap`,
since neither a planned place nor code that shows the element absent is evidence that it exists. `implementation-to-be-with-code-refs` notes a `to-be` element
that names one, unless one of its references has `role: planned`: such a reference points at the
place the element is to be built, so the element states in data that it is not there yet. An
element marked `wip` is reported by neither. Both severities are per project in
`.blueprint-lint.yaml`: a model authored from interviews, and a greenfield slice inside a brownfield
model, both hold `as-is` elements with nothing to point at and no defect, so this is a project's
decision and not a schema constraint.

Applying a change program does not move the marker. A change to the model does not put code in
production, so each step from `to-be` through `wip` to `as-is` is a stated change.

---

## 10. v2.1 New Fields

### Domain (domain.schema.yaml)
- **operations**: Dictionary keyed by a camelCase identifier (e.g. `submitOrder`). Each operation has required `id` (CMD/EVT/QRY/DOC + number). Keys provide human-readable references in arch.yaml expose lists (e.g. `orders:submitOrder`).
- **produces**: Optional object with `operations[]` (operation_ref) and `mode` (any|one_of|all). Commands typically produce events/documents.
- **reacts_to**: Optional array of `{ operation, policy?, condition?, rule? }` — events this operation reacts to.
- **task_type**: Optional enum (automated|manual|user-decision|external).
- **errors[]**: Optional top-level catalog of domain errors (ERR001, etc.) with category, severity, http_status.
- **response.error**: Optional error_ref linking to errors catalog.
- **tags**: Root and entity level.

An `operations` or `errors` key is validated against `^[a-z][A-Za-z0-9]*$`: it starts lowercase and
carries only letters and digits. The key is an ADDRESS, not a label. Contract lists in arch.yaml name
an operation as `<slice>:<key>`, so a key with a space or a punctuation mark cannot be written into a
reference at all, and what looks like a formatting preference is a reference that no tool can
resolve. Uniqueness needs no rule: YAML rejects a mapping with two identical keys before a validator
sees the file.

The key does not have to be derived from `name`. `name` is prose for a reader and may say whatever
reads best; a key is free to be a shortening of it (`exportEventIcs` for "Export Event As ICS"), and
models in practice shorten roughly one key in ten. Read the key from the model rather than computing
it from the name.

### Narrative (story.schema.yaml)
- **activities[]**: Replaces operations[]. Each activity has required `id` (PA001) and `name`. The
  activities are listed in execution order: the main-path activities run in the order they are
  listed unless a main-path activity states a main-path successor (`next` or `next_activities`), in
  which case the stated links are the whole order. An `error` or `compensation` activity is never
  placed in the listed order; only a stated link reaches it. The model builder reads this order once
  for every renderer and the checker: each activity's successors (`_next`) carry an `origin`,
  `stated` or `declared-order`, and each process carries where it starts (`_start`) and which
  activity leads to each end state (`_ends`).
- **entry_operation**: Domain operation where the activity begins; the generator follows the causal chain from here. Optional - an activity without an operation describes manual or human work, and no placeholder operation is needed.
- **steps[]**: Optional. The authoritative order and inclusion of operations within the activity (see `design/story.schema.yaml` `#/$defs/process_activity/properties/steps`); causality stays on the operations' `produces` / `reacts_to`, and the validator warns when a step reverses a declared causal edge.
- **next[]**: Where an activity goes next. Each entry names the following activity in `to` and may
  carry a `condition` saying what takes that branch, in the model's own terms; the condition reaches
  a generated Arazzo step as its criterion. One link between two main-path activities states the
  process's whole order, so a process that writes one writes every main-path link it has; a plain
  sequence needs none. A link to an `error` or `compensation` activity leaves the listed order of
  the main path standing: the listed continuation is then the default flow of an exclusive split.
- **gateway** (and|xor|or): How an activity's outgoing branches relate. Declared once on the activity
  that forks, so three branches cannot state the fact three times and disagree.
- **join**: How the branches arriving at an activity converge, with its own `mode` on the same
  vocabulary - a merge is a fork read from the other end.
- **calls_subprocess**: The process this activity runs inside the current one, joining two processes
  through the activity that invokes one of them.
- **next_activities**: The successors alone, with no room for what chooses between them. Superseded
  by `next` since v2.8.23; accepted and read until the next major line, warned once per activity, and
  rewritten by the schema-update chain. An activity declares one or the other, never both.
- **path_type** (happy|error|compensation): Optional flow metadata. An activity that states none is
  on the main path.
- **trigger**, **end_states**, **lanes**: Optional BPMN metadata, direct properties of the process.
  The process starts at the activity holding `trigger.operation` (as its entry or a step), else at
  its first listed main-path activity; in a process with no main-path link, at its first listed
  main-path activity. An end state's `from` names the activities of the process that lead to it;
  where any end state states `from`, the stated attachments are the process's whole end routing,
  and an end state that states none is attached to no activity. Where none states it, the
  attachments follow a convention: where exactly one end state is `complete`, the last listed
  main-path activity with no successor leads to it and every other one ends its own branch; where
  every main-path activity has a successor, the last listed main-path activity leads to it when all
  of its stated links go to `error` or `compensation` activities. Any other end state is attached
  to no activity.
- **tags**: Root, process, and activity level.

### Models (models.schema.yaml)
- **purpose**: Optional enum (command-payload|event-payload|read-model|shared|dto).
- **concept**: Optional back-reference to domain concept.
- **tags**: Root and model level.

### Test-cases (test-cases.schema.yaml)
- **fitness_functions[]**: Optional array of architectural fitness functions (FF001) with assertion, scope, severity.
- **tags**: Root and entity level.

### Blueprint (blueprint.schema.yaml)
- **constitution**: Optional principles, naming_conventions, conventions. Produces convention documented. Operation ID-Kind Consistency: prefix must match kind (CMD/EVT/QRY/DOC); validator warns on mismatch.

---

## 11. v2.2 New Fields

### Concept Attributes (concepts.schema.yaml)

Concepts gain structured `attributes` — keyed by business name, each with a typed ID (CAT###):

```yaml
concepts:
  - id: CN001
    term: "Order"
    attributes:
      orderId:
        id: CAT001
        description: "Unique order identifier"
        example: "ORD-2026-0042"
      status:
        id: CAT002
        description: "Current lifecycle state"
        example: "submitted"
```

Attributes enable **concept-to-model traceability** — each model property can map to a specific concept attribute via `property_map`.

### Model Represents & x-model-id (models.schema.yaml)

`concept` back-ref replaced with `represents[]` array supporting multiple concept mappings with strategy:

```yaml
components:
  schemas:
    Order:
      x-model-id: MDL002
      represents:
        - concept: CN001
          kind: persistence          # api | event | persistence | ui | report | other
          mapping:
            strategy: property-map   # property-map | same-names
            property_map:
              orderId: CAT001
              status: CAT002
```

- **x-model-id** (MDL###): Optional typed ID for viewer graph identity (JSON Schema x-extension — doesn't pollute OpenAPI schemas)
- **kind**: How the model represents the concept (API payload, persistence, event, UI, report)
- **strategy**: `property-map` for explicit mapping, `same-names` when properties match attributes

### Process IDs (story.schema.yaml)

Processes get typed IDs via `process_ref` (PRC###), and activities via `process_activity_ref` (PA###):

```yaml
processes:
  - id: PRC001
    title: "Customer submits order"
    activities:
      - id: PA001
        name: "Submit Order"
        entry_operation: "orders.CMD001"
```

### Organization Schema (organization.schema.yaml) — NEW

Party > Department > Team hierarchy for organizational ownership:

```yaml
parties:
  - id: PRT001
    name: "E-Shop"
    departments:
      - id: DPT001
        name: "Engineering"
        teams: [TM001, TM002]
    teams:
      - id: TM001
        name: "Order Platform Team"
        contact:
          email: orders@eshop.example
          slack: "#team-orders"
```

### Ownership (owned_by)

File-level default + entity-level override; an entity's own `owned_by` replaces the default
whole. An owner is a name, a reference to one team, department or party, or a name beside one
reference. A name alone is a complete owner statement for a unit the model does not declare yet
and draws no graph edge; beside a reference, the reference is the owner and the name is the owner
as the source states it. A name is never a typed id, and at most one reference is allowed:

```yaml
# File-level (applies to all entities in file)
owned_by:
  team: TM001

# Entity-level override
concepts:
  - id: CN002
    term: "Order Line"
    owned_by:
      department: DPT002    # overrides file-level TM001
  - id: CN003
    term: "Refund"
    owned_by:
      name: "The team for returns"    # no team declared yet
  - id: CN004
    term: "Payment"
    owned_by:
      name: "Payments squad"    # what the source calls TM004
      team: TM004
```

### Interactions Schema (interactions.schema.yaml) — NEW

Screens, actions, and navigation with cross-links to models, processes, tests, and operations:

```yaml
screens:
  - id: SCR001
    name: "Order List"
    uses_models: [OrderList]
    processes: [PRC001]
actions:
  - id: UAC001
    name: "Submit Order"
    screen: SCR002
    triggers_operations: [orders.CMD001]
navigation:
  - id: UNV001
    from: SCR001
    to: SCR002
    condition: "Order selected from list"
```

### Expanded Decision Impact (decisions.schema.yaml)

`declared_impact.direct` gains models, processes, and UI arrays:

```yaml
declared_impact:
  direct:
    concepts: [CN001]
    operations: [QRY001]
    models: [OrderList, Order]
    processes: [PRC001]
    ui:
      screens: [SCR001, SCR002]
      actions: [UAC001]
      navigation: [UNV001]
  transitive_hints:
    - "Pagination logic may need backend query support"
```

### Expanded Test Validates (test-cases.schema.yaml)

`validates` gains models, processes, UI, and ownership:

```yaml
validates:
  operations: [CMD001]
  concepts: [CN001]
  models: [SubmitOrderRequest, Order]
  processes: [PRC001]
  ui:
    screens: [SCR002]
    actions: [UAC001]
  ownership: [TM001]
```

### Multi-Protocol Exchange (domain.schema.yaml)

Operations support additional protocols beyond HTTP:

```yaml
exchange:
  protocol: kafka           # http | grpc | amqp | amqp091 | amqp1 | mqtt | kafka | x-custom
  topic:
    name: "orders.submitted"
    description: "Kafka topic for order events"
```

Supported: `http`, `http-sse`, `tcp`, `tds/tcp`, `grpc`, `trpc`, `orpc`, `json-rpc`, `x-ws`, `amqp`, `amqp091`, `amqp1`, `mqtt`, `kafka`, `graphql`, `stdio`, and `x-*` custom protocols. RPC protocols (`tcp`/`grpc`/`trpc`/`orpc`/`json-rpc`/`x-ws`) require the `method` binding.

### Typed Contracts (arch.schema.yaml)

Service contracts use typed protocol sections with `operation_ref[]`:

```yaml
services:
  - name: order-api
    kind: api              # service | worker | api | webapp | cli | library | function
    contracts:
      openapi:
        expose: [orders:submitOrder, orders:getOrder]
      asyncapi:
        send: [orders:orderSubmitted]
        receive: [orders:sendConfirmation]
      inprocess:
        provide: [pricing:recalculateTotals]
```

An operation belongs to the bounded context(s) whose services provide it, and every way of saying so
lives inside a contract. Each kind names the medium the coupling travels over, and the verb names
which end this service is.

| Kind | Provider verb | Consumer verb | The medium |
|---|---|---|---|
| `openapi` | `expose:` | - | HTTP, described by an OpenAPI document |
| `httpClient` | - | `call:` | the same, seen from the caller |
| `asyncapi` | `send:` | `receive:` | a broker or queue, described by an AsyncAPI document |
| `openrpc` | `expose:` | `call:` | JSON-RPC |
| `protobuf` | `expose:` | `call:` | a remote procedure call, usually gRPC, defined by the `.proto` file `file:` names - that file is the contract |
| `inprocess` | `provide:` | `consume:` | none - a call inside one process and one deployment unit |
| `shareddata` | `write:` | `read:` | a store one service writes and another reads |
| `scheduledtransfer` | `write:` | `read:` | a run on a schedule that moves data between the two |

The last three cross no wire, and they are declared for the same reason as the rest: the coupling is
real whether or not a spec file describes it. On the two data kinds the WRITER is the provider even
though it calls nobody - it owns the schema, and the reader is bound to it without being asked.

`inprocess` is the one kind that names no document. No notation describes a module's published
interface in a transport-independent, hand-authorable form, so it carries no `file:`, no
`contract_name` and no placement. The two data kinds keep all three, because the dataset they move
is what a data contract describes.

A `shareddata` contract may also name the store the data lives in, with `store_ref`: the
infrastructure resource (IR###) that declares it, usually a `database`, a `storage` or a `cache`.
One store per contract holds every document the contract lists, and both ends name the same store,
because the data sits in one place both services address. Without it the contract says that the two
services share data, not where: a service's `resource_refs` name the resources it uses, not which of
them holds this data. The reference resolves like every other typed id, so a store nothing declares
is a cross-reference error.

```yaml
services:
  - id: orders.SVC001
    name: Order Service
    contracts:
      shareddata:
        contract_name: order-ledger
        write: [orders.DOC001]
        store_ref: IR001
  - id: orders.SVC002
    name: Reporting Service
    contracts:
      shareddata:
        contract_name: order-ledger
        read: [orders.DOC001]
        store_ref: IR001
```

### Choosing between the three that cross no wire

They are close enough that the same coupling can be argued into any of them, so decide in this
order and stop at the first answer.

**1. Does one service run the other's code?** If a call, an injected dependency or an in-VM event
carries control from one side to the other, it is `inprocess`, whatever data moves with it. The
other two are couplings where *neither service calls the other* - the dependency exists because one
owns data the other needs.

**2. Then: does the data sit in one place, or does something move it?** One place both services
address is `shareddata`. A run that copies it from one side to the other is `scheduledtransfer`.

**The case that is genuinely hard is a store read on a schedule**, and the way to settle it is to
take the schedule away and ask what the reader can still do:

| after removing the schedule | the reader | so the kind is |
|---|---|---|
| the store is still there and still readable | gets current data, just less often | `shareddata` - the schedule was the reader's own policy |
| nothing arrives | gets nothing, because the run *was* the delivery | `scheduledtransfer` - the run is the coupling |

Put the other way round, the question is **whose clock decides what the reader sees**. Under
`shareddata` it is the reader's own read time; under `scheduledtransfer` it is the time of the last
run, which is why that kind is named for the schedule and not for the file or the medium.

Nothing validates this choice, and nothing can: no field in either kind records whether a run
exists, and a check that guessed would be wrong in both directions. It is an authoring decision, and
the reason to make it deliberately is that a reader of the model takes the lag from the kind.

Consumer verbs are the ones to be careful with. `call:`, `receive:`, `consume:` and `read:` name
operations this service DEPENDS ON, not ones it owns. Binding a service to an operation it merely
reaches would record the caller as the handler.

Every provider verb is m:n. Two services in different bounded contexts may each declare the same
operation, and each declaration produces its own binding, because an operation the domain shares
really is handled in more than one place.

Never add a channel an operation does not have in order to silence the `unbound-operation` rule: the
model then states a transport that does not exist, and every diagram generated from it draws that
transport as fact. `inprocess.provide` exists so the honest answer is expressible.

A service declares the operations it provides in-process under `contracts.inprocess.provide`.
`service.handles:` is not a property of this line; a model arriving from an earlier one carries it, and
the Archally Pro `bp schema-update` verb relocates it.

---

## 12. v2.3 New Fields

### Properties Extension Bag (all schemas)
Every entity type gains an optional `properties` object for custom metadata. Core schema keeps `additionalProperties: false` for typo protection; the `properties` bag is the escape hatch:

```yaml
concepts:
  - id: CN001
    name: "Order"
    properties:
      term: "Purchase Order"
      definition: "Collection of items a customer intends to purchase."
      domain_expert: "Jane Doe"
```

### Name/Description Primacy (concepts, rules)
- `name` replaces `term` as primary field (both accepted for backward compatibility)
- `description` replaces `definition` as primary field
- DDD-specific terms (`term`, `definition`) move to `properties` as recommended location

### Progressive Enrichment (domain, rules)
- `exchange` made optional on operations (events are domain facts, not API endpoints)
- `logic` made optional on rules (enables Phase 1 sketching with just name + description)
- `summary` made optional where previously required <!-- public-docs-scan:allow version-history is user-facing migration guidance -->
- `operation.properties` renamed to `operation.traits` (frees `properties` for extension bag)

---

## 13. v2.4 New Fields

### Concept Stereotype (concepts.schema.yaml)

Concepts gain an explicit DDD stereotype for deterministic classification:

```yaml
concepts:
  - id: CN001
    name: "Order"
    stereotype: aggregate-root    # entity | value-object | aggregate-root | domain-service | specification
    description: "Customer purchase request with line items and payment intent"
```

Stereotypes are author-declared, not inferred. The Event Storming view derives aggregate stickies directly from `stereotype: aggregate-root`. The semantic checker's `aggregate-root-signals` rule reports, as information, an aggregate root that no command reaches: no operation of `kind: command` names it in `materializes`, and none names a rule about it (one whose `concepts` or `concept` names the root) in `governed_by`, `preconditions` or `postconditions`. The finding says whether the root declares `states` and owns a `contains` relationship; neither decides it. A project may raise the rule to `warn` in its `.blueprint-lint.yaml`.

### Code References (`code_refs`)

28 entity types across blueprint layers support an optional `code_refs` array linking the domain model entity to its implementation in source code. (Excluded: motivation, capability, and organization entities — strategic-level constructs without direct code counterparts.)

#### What to reference (guidance for authors and AI agents)

| Entity Type | Worth Referencing | Examples |
|-------------|------------------|----------|
| **Concept** | Class/interface defining the domain type | `src/models/Order.ts`, `src/interfaces/IOrder.ts` |
| **Operation** | Handler/controller implementing the operation | `src/handlers/CreateOrderHandler.ts` |
| **Rule** | Validation logic enforcing the rule | `src/rules/validateOrderTotal.ts` |
| **Service** | Main entry point or service root | `src/services/order-service/index.ts` |
| **Decision** | ADR document or config reflecting the decision | `docs/adrs/003-use-event-sourcing.md` |
| **Test Case** | Test file exercising the scenario | `tests/integration/createOrder.test.ts` |
| **Model** | Schema definition file | `src/schemas/OrderSchema.json` |
| **Process** | Acceptance test or E2E test for the flow | `tests/e2e/orderFlow.spec.ts` |

#### When NOT to reference

- Generated files (they change on rebuild)
- Node_modules or vendor dependencies
- Large files where the entity is a small part (reference the specific module instead)
- Files that change frequently for unrelated reasons

#### Cross-repository references

For files in a different repository, use URI-style prefix:

```yaml
code_refs:
  - path: src/models/Order.ts          # same repo
    role: model
  - path: acme/shared-types#src/Order.ts  # different repo
    role: interface
    description: "Shared TypeScript interface"
```

The viewer constructs clickable links using the blueprint's `repository` config (single repo) — or the `repositories` map for cross-repo prefixes (see below) — plus the hosting provider's URL pattern.

### Repository Configuration (blueprint.schema.yaml)

Enable clickable code references in the viewer by configuring the repository:

```yaml
repository:
  url: "https://github.com/acme/order-service"
  branch: "main"
  provider: "github"     # github | gitlab | bitbucket
```

For blueprints whose `code_refs` span **multiple repositories** (the `org/repo#path` form above), use the
`repositories` map (added v2.7.1). The map **key** is the code_ref prefix (the `org/repo` segment before `#`);
unprefixed (same-repo) refs fall back to the single `repository`:

```yaml
repositories:
  "acme/order-service":      # resolves code_refs "acme/order-service#..."
    url: "https://github.com/acme/order-service"
    provider: "github"
  "acme/shared-types":       # a different repo, different provider
    url: "https://gitlab.com/acme/shared-types"
    branch: "main"
    provider: "gitlab"
```

### Domain Questions (`questions[]`)

Questions model **what knowledge this domain slice was created to provide**. They are first-class entities in `domain.schema.yaml` with typed IDs (`QN001`, `billing.QN001`).

#### Why questions are separate entities

Questions are modeled as independent entities — not embedded properties on operations — for five fundamental reasons grounded in knowledge modeling and ontology engineering:

1. **Questions exist before operations.** Requirements precede implementation. A question like "What is the customer's lifetime value?" may exist as a domain requirement long before any operation implements it. Unanswered questions (empty `answered_by`) are the most valuable artifact for **gap analysis** — they reveal what the domain *should* be able to answer but can't yet.

2. **Questions span all operation kinds.** Not just queries:
   - "What is the order status?" -> answered by a **query** (QRY)
   - "Can a customer cancel after shipping?" -> answered by a **command** (CMD)
   - "What happens when inventory hits zero?" -> answered by an **event** chain (EVT)
   - "What data does the invoice contain?" -> answered by a **document** (DOC)

3. **Questions have N:M relationships with operations.** One question ("What is the financial health of this customer?") may require multiple operations to answer. One operation (GetOrderDetails) may answer multiple questions.

4. **Questions are referenceable from the strategic layer.** Goals reference them (why does this question matter?). Decisions reference them (this decision was driven by the need to answer question X). Test cases validate them (does the system correctly answer this?). Embedded properties can't be referenced by ID from other schemas.

5. **Unanswered questions drive backlog prioritization.** A question with empty `answered_by` is a domain gap — a knowledge requirement with no implementation. This is the killer feature for domain completeness analysis.

**Pattern origin:** Competency Questions (Gruninger & Fox 1995, ontology engineering), Goal-Question-Metric (Basili 1984, measurement theory).

#### Relations

| Direction | Relation | Target | Description |
|-----------|----------|--------|-------------|
| **Outbound** | `answered_by` | operation (any kind) | Operations that answer this question |
| **Outbound** | `concepts` | concept | Domain terms the question is about |
| **Outbound** | `motivated_by` | goal | Strategic goals driving this question |
| **Outbound** | `stakeholders` | actor | People who need the answer |
| **Inbound** | `validates.questions` | test_case | Tests validating answer quality |
| **Inbound** | `motivation_refs.questions` | decision | Decisions driven by this question |

#### Traceability chain

```
Goal -> Question -> Operation -> Read Model -> UI Screen
       ^                                    ^
    Decision                            Test Case
```

#### Example

```yaml
questions:
  - id: QN001
    statement: "What is the current status of a customer's order?"
    name: Order Status
    category: measurement
    priority: critical
    answered_by: [QRY003]
    concepts: [CN001, CN002]
    motivated_by: [GL001]
    stakeholders: [ACT001]

  - id: QN002
    statement: "Can a customer cancel an order after it has shipped?"
    name: Post-Ship Cancellation
    category: behavioral
    priority: high
    answered_by: [CMD005]

  - id: QN003
    statement: "What is the customer's lifetime value?"
    name: Customer LTV
    category: measurement
    priority: medium
    answered_by: []             # DOMAIN GAP — no operation answers this yet
```

#### Question categories (Competency Question taxonomy)

| Category | Pattern | Example |
|----------|---------|---------|
| `existence` | Does X exist? | "Is there an active subscription for this customer?" |
| `enumeration` | What are all X? | "What products are in the catalog?" |
| `relationship` | How does X relate to Y? | "Which orders belong to this customer?" |
| `measurement` | What is the value of X? | "What is the current order total?" |
| `temporal` | When did X happen? | "When was the last payment received?" |
| `behavioral` | What happens when X? | "What happens when inventory reaches zero?" |
| `compliance` | Does X satisfy Y? | "Does this order meet the minimum amount rule?" |

### Server Definitions (arch.schema.yaml)

Services gain an optional `servers[]` array for API endpoint URLs, distinct from `infrastructure.yaml` infrastructure resources:

```yaml
services:
  - name: order-api
    kind: api
    servers:
      - url: "https://api.example.com/v1"
        description: "Production API"
        environment: production        # production | staging | development | test | x-custom
      - url: "http://localhost:3000/v1"
        description: "Local development"
        environment: development
```

**servers[] vs infrastructure.yaml:** `servers[]` describes the *external contract surface* — URLs that API consumers use. `infrastructure.yaml` describes *internal infrastructure topology* — databases, message brokers, caches, deployment tiers. A service has servers (how clients reach it) and resources (what it runs on).

### Operation Examples (domain.schema.yaml)

Operations gain optional `examples[]` for contract testing scenarios:

```yaml
operations:
  submitOrder:
    id: CMD001
    kind: command
    name: "Submit Order"
    examples:
      - name: "Standard order submission"
        scenario: happy-path
        provider_state: "Customer has items in cart"
        request: { orderId: "ORD-001", items: [{sku: "WIDGET-001", qty: 2}] }
        response: { status: "submitted" }
        response_code: "200"
      - name: "Empty cart rejection"
        scenario: error
        provider_state: "Customer has empty cart"
        request: { orderId: "ORD-002", items: [] }
        response: { error: "ERR001" }
        response_code: "400"
```

Examples support Pact-style `provider_state` for consumer-driven contract tests.

### GraphQL Protocol (domain.schema.yaml)

Operations support GraphQL as a first-class protocol:

```yaml
operations:
  getOrder:
    id: QRY001
    kind: query
    name: "Get Order"
    exchange:
      protocol: graphql
      graphql:
        field: "order"
        type: query              # query | mutation | subscription
```

### Idempotency and Correlation (domain.schema.yaml)

Commands gain optional `idempotency_key` for safe retries. Operations gain optional `correlation_id` for distributed tracing:

```yaml
operations:
  submitOrder:
    id: CMD001
    kind: command
    idempotency_key: "X-Idempotency-Key"
  sendConfirmation:
    id: CMD002
    kind: command
    correlation_id:
      location: "$.headers.X-Correlation-ID"
      description: "Distributed tracing correlation identifier"
```

### GraphQL Contracts (arch.schema.yaml)

Service contracts support GraphQL alongside OpenAPI and AsyncAPI:

```yaml
contracts:
  openapi:
    expose: [orders:submitOrder, orders:getOrder]
  asyncapi:
    send: [orders:orderSubmitted]
  graphql:
    expose: [orders:getOrder]
```

---

## 14. Tags System (from v2.1)

Tags are free-form string arrays for flexible multi-dimensional categorization.

**Root-level tags** describe the document. **Entity-level tags** describe the entity. Nothing propagates between them: an entity carries exactly the tags it declares, and a tag on the document reaches no entity.

**Common tag patterns:**
- DDD tactical: `aggregate-root`, `value-object`, `entity`, `domain-service`
- DDD strategic: `core-domain`, `support-domain`, `generic-domain`
- Audience: `consumer-facing`, `internal`, `partner-api`
- Lifecycle: `draft`, `stable`, `deprecated`
- Priority: `critical`, `important`, `nice-to-have`
- Domain slice: `order-domain`, `payment-domain`, `shipping-domain`

---

## 15. Multi-File Loading

Blueprint files can be split into multiple sub-files per schema type within a domain slice.

**Pattern A — Single file per type:**
```
orders/
  concepts.yaml
  domain.yaml
  rules.yaml
  story.yaml
```

**Pattern B — Multiple sub-files per type:**
```
orders/
  consumer.concepts.yaml
  organization.concepts.yaml
  domain.yaml
  checkout.story.yaml
  fulfillment.story.yaml
```

**File naming:** `{descriptive-name}.{schema-type}.yaml` (e.g. `consumer.concepts.yaml`). Schema types: concepts, domain, rules, models, story, dynamics, quality, infrastructure, arch, motivation, capability, decisions, test-cases.

**Loader behavior:** All files of the same schema type within a slice are merged. Root-level tags from each file apply to entities in that file. Per-file and per-slice validation (unique IDs, resolvable refs) applies.

---

## 16. Minimum Viable Blueprint per Target

| Target | Minimum schemas needed |
|--------|------------------------|
| OpenAPI | domain.yaml + models.yaml + arch.yaml (contracts) |
| AsyncAPI | domain.yaml + models.yaml + arch.yaml (contracts) |
| Event Storming | domain.yaml (with produces/reacts_to) + concepts.yaml (actors) |
| BPMN | story.yaml (processes with trigger, end_states, lanes) + domain.yaml (with causal links) + concepts.yaml (actors) |
| Context Map | arch.yaml (parties, contexts, dependencies) |
| UML State | concepts.yaml (states) + rules.yaml (transitions) |
| UML Sequence | story.yaml + arch.yaml (contracts) |
| ADR | decisions.yaml |
| Capability Map | capability.yaml |
| Arazzo | story.yaml + domain.yaml |
| Contract Tests | test-cases.yaml + domain.yaml + models.yaml |

---

## 17. Produces Convention

Commands typically produce events and/or documents. Events do not produce — they trigger reactions via `reacts_to` on other operations. Queries and documents typically do not produce. Validators WARN on non-conventional usage but do NOT reject.

| Pattern | Conventional? |
|---------|---------------|
| Command -> produces -> Event | Yes |
| Command -> produces -> Document | Yes |
| Event -> produces -> anything | Warning (validator warns) |
| Query -> produces -> anything | Warning (validator warns) |
| Document -> produces -> anything | Warning (validator warns) |

### An integration event states the domain event it translates

A context often holds two events for one business fact: the domain event its aggregate raises,
which stays inside, and the integration event it publishes for other contexts, with a payload of its
own. Both are operations of `kind: event`. The integration event names the domain events it is the
published form of with `translates`, a list of operation references; the domain event carries no
field for it. An event published with no domain event behind it states none.

```yaml
operations:
  setPaid:
    id: ordering.CMD006
    kind: command
    produces: {operations: [ordering.EVT106]}   # the aggregate raises the domain event
  orderPaidDomain:
    id: ordering.EVT106
    kind: event
    name: Order Paid                            # no exchange: it stays inside Ordering
  orderPaid:
    id: ordering.EVT006
    kind: event
    name: Order Status Changed To Paid
    translates: [ordering.EVT106]
    exchange: {protocol: amqp, topic: {name: OrderStatusChangedToPaidIntegrationEvent}}
```

`translates` changes no event's reach: whether an event is published is still read from the
contracts that send or receive it and from its exchange. The semantic rule
`translation-target-not-internal` warns when an entry names something other than an unpublished
event of the same context, or when the event carrying `translates` is not itself published. The
Event Storming Big Picture draws a pair as one sticky named after the domain event, carrying the
integration mark. Process draws a one-to-one pair the same way, with the policies that react to the
integration event drawn from that sticky, and draws both stickies, joined by an arrow labelled
`published as`, when one integration event translates several domain events or one domain event is
translated by several integration events. Software Design always draws both, joined.

---

## 18. Validation and Quality Gates

Three deterministic checks, each answering a different question. They are ordered because each one assumes the previous passed — a semantic finding on an unparseable model is noise.

```bash
npm run validate .blueprint/v2.8 --schemas schema/v2.7   # is it legal?
npm run check    .blueprint/v2.8                          # is it connected?
npm run quality  .blueprint/v2.8                          # does it say anything?
```

| Tool | Question | Fails the build on |
|---|---|---|
| **validator** | Is this legal? | schema errors, unresolvable references |
| **semantic checker** | Is this connected? | any finding whose configured severity is `error` (none by default) |
| **quality gate** | Does it say anything? | nothing by default; threshold or baseline breach under `--strict` |

The default posture is deliberate: only the validator rejects out of the box. A newcomer's first model must be able to be small and thin without three tools shouting at it — the other two report until a project decides to gate.

### Validator — is it legal?

```bash
# Validate a blueprint directory
blueprint-validate .blueprint/v2.8

# Or via npm script
npm run validate -- .blueprint/v2.8
```

#### Errors (reject blueprint)
- Duplicate entity IDs within the same schema type in a slice
- Required fields missing (id, name, entry_operation on activities, etc.)
- Invalid ref patterns (ID doesn't match expected regex)
- Unresolvable refs (reference to non-existent entity)
- Schema validation failures (invalid enum values, wrong types)

#### Warnings (report but load)
- Process steps that reverse a declared domain causal edge (steps state order, `produces` / `reacts_to` state causality)
- Non-conventional produces usage (event producing something, query producing, etc.)
- Operation with task_type=user-decision but no initiated_by referencing a human actor
- Orphaned entities (defined but never referenced)
- Activity with entry_operation that has no produces chain (single-step activity — might be intentional)

#### Info (log)
- File-level tags applied to entities (confirmation of inheritance)
- Multi-file aggregation count (e.g. "Loaded 3 concepts files into orders slice: 15 concepts total")

### Semantic checker — is it connected?

Structural findings a schema can never express: an entity nothing references, a command that produces no event, a rule no test validates, a question nothing answers. The rules are declarative YAML packs in `tools/semantic-checker/rules/`; that directory's README is the authoritative rule inventory, and it is machine-checked against the rule files themselves.

```bash
npm run check .blueprint/v2.8
npm run check .blueprint/v2.8 --config .blueprint-lint.yaml
node tools/semantic-checker/dist/cli.js --list          # every rule and its default severity
```

Severity per rule is a project decision, set in `.blueprint-lint.yaml`:

```yaml
rules:
  orphan-entities: warn
  missing-causal-links: error     # this project treats a missing causal link as fatal
  aggregate-root-signals: off
```

Four severities: `error` (exit 1), `warn`, `info`, `off`. Exit `0` passed (warnings and info may be present) · `1` at least one `error`-severity finding · `2` runner error.

Raising a rule to `error` is how a mature model locks in an invariant it has already satisfied. Doing it on a model that does not yet satisfy it just blocks the work; fix first, then ratchet.

### Quality gate — does it say anything?

The validator and the checker both pass on a model whose every description is missing. That model is legal, connected, and useless downstream: model properties become fields in generated OpenAPI contracts, so an undescribed property is a bare field in every generated client and every viewer. The quality gate measures **self-description coverage** — see [Self-Description and Examples](modeling-guide.md#self-description-and-examples) for what the bar is per entity type.

```bash
npm run quality .blueprint/v2.8                       # report; never fails
npm run quality .blueprint/v2.8 --strict              # release gate
npm run quality .blueprint/v2.8 --strict --since HEAD~1   # gate only what you changed
npm run quality .blueprint/v2.8 --json worklist.json  # machine-readable backfill worklist
```

Exit `0` clean · `1` threshold or baseline breach under `--strict` · `2` usage or configuration error.

#### Covered, filler, missing

Every observed field resolves into exactly one of three states:

| State | Meaning |
|---|---|
| **covered** | present and substantive |
| **filler** | present but says nothing — a placeholder, or prose that merely restates the field name |
| **missing** | absent or blank |

`filler` exists because a presence-only check is gameable by construction: `description: "The criteria field."` turns a presence check green and leaves the generated contract exactly as bare as before. Filler counts against a metric exactly like missing, and the report keeps them apart because they need different fixes — missing needs authoring, filler needs someone to notice that the gate was answered rather than the question. The rules behind it are deterministic (minimum length, a placeholder denylist, and an echo check that normalizes case, punctuation and articles before comparing prose against the name it describes). No model is involved.

#### Three ways to gate

| Mechanism | Question it answers | Where it is set |
|---|---|---|
| `threshold` | Is this model good enough to release? | `quality-spec.yaml`, corpus-calibrated |
| `patch_threshold` | Is the work being authored *right now* good enough? | `quality-spec.yaml`, higher than `threshold` |
| `baseline` | Has this model got worse? | `.blueprint-quality.yaml`, ratchets upward only |

The distinction matters most on an existing model. One sitting at 19% property-description coverage can never pass an 85% absolute bar, so an absolute-only gate gets switched off and stops doing anything at all. With `--since`, that same model is still required to write its *next* property properly, and the baseline stops the overall number sliding.

#### Per-project configuration

`.blueprint-quality.yaml`, discovered in the model root or up to three directories above it:

```yaml
thresholds:
  model.property.description: 0.70   # this project holds itself to a higher bar

baseline:                            # written by --update-baseline
  model.property.description: 0.842

deferrals:
  - metric: domain.command.exchange
    reason: >-
      No wire bindings authored yet; backfill tracked in MIG012.
    expires: 2026-10-31
```

A deferral **must** carry both a `reason` and an `expires` date. A deferral without a reason is just a disabled check; one without an expiry becomes permanent. Missing either is a configuration error (exit 2). Past its expiry the tool warns loudly but does not fail.

Metrics whose calibration sample was too thin ship with `threshold: null`: they still report and still ratchet, but they do not gate.

#### What the report tells a QA reader

Two metrics are read most often from outside the modeling team. `user_story.acceptance_criteria` is the one that decides whether test cases can be derived at all — a user story without acceptance criteria has nothing a test can assert against, and `user-story-without-acceptance-criteria` names each one. `test_case.provenance` shows whether the test cases in the model record where they came from (derived from a rule, written by hand, imported), which is what makes a coverage claim auditable rather than asserted. `--json` emits per-finding records, so "which stories are not yet testable" is a query, not a reading exercise.

### Definition of done for a slice

> A slice is done when the validator is green, the semantic checker reports no new findings, and the quality gate is clean for the files the slice touched (`--since <base-ref> --strict`) — or every remaining gap is recorded in `.blueprint-quality.yaml` as a deferral with a reason and an expiry date.

Note what that does *not* say: the whole model never has to be clean. On an existing model that bar is unreachable, and an unreachable bar gets switched off. The slice is accountable for the slice. Deferring is legitimate; deferring silently is not.

---

## 19. Migrations

Migrations are versioned, ordered changes to a blueprint **model** — not schema migrations (handled by `blueprint.changelog`). Schema evolution != model evolution.

**When to use migrations vs direct edit:** Use migrations when you need AS-IS vs TO-BE comparison, traceability to decisions, reversibility, or incremental evolution through ordered changes. Use direct edit when you are authoring the current (AS-IS) model and need no history or rollback. Migrations add overhead; reserve them for deliberate model evolution.

### When to use migrations

| Scenario | Approach |
|----------|----------|
| Schema format changes (field rename, structure) | `blueprint.changelog` + migration scripts |
| Model content changes (add concept, split aggregate, bulk tag) | Migrations |
| Direct edit of AS-IS model | Manual edit; no migration needed |
| AS-IS vs TO-BE comparison | Migrations with `status: pending` |

Use migrations when you want: two-state generation (AS-IS vs TO-BE), traceability to decisions, reversibility, or incremental model evolution through ordered changes.

### Migration lifecycle

```
draft -> pending -> applied
                 -> rolled-back
```

- **draft**: Authoring. Not visible to generators.
- **pending**: Ready for review. TO-BE generators include pending migrations.
- **applied**: Committed to AS-IS model. Changes are now in the base model.
- **rolled-back**: Reverted. Model returns to pre-migration state.

### Loader modes

| Mode | Behavior |
|------|----------|
| **as-is** | Load base blueprint only. Ignore all migrations. Generate from current committed state. |
| **to-be** | Load base model, then apply all `pending` migrations in dependency order. Generate from projected future state. |
| **point-in-time** | Load base model, apply migrations up to a specified migration ID. Reconstruct historical state. |

### Migration file structure

Four change collections:

| Collection | Purpose |
|------------|---------|
| **entities** | Add, modify, deprecate, remove, rename, split, merge or move whole entities (concepts, operations, rules, etc.). |
| **properties** | Set, unset, rename, append, or remove-item on existing entity fields. |
| **relationships** | Add, remove, redirect, or modify edges between entities (produces, reacts_to, governed_by, etc.). |
| **meta** | Tag operations, bulk-tag, reclassify, move-to-slice, constitution-amend, or note (informational). No meta operation changes an entity when the migration applies. |

**Placement:** An entity change of kind `add`, `split` or `merge` may state where the entity it creates is declared, as `placement: { slice, file }` with either or both. With a slice alone, the entity is read from that slice's one file for its layer, or from the layer's plain file name in the slice when it has none. A change of kind `move` requires `placement` and may state `placement_before`, where the entity is declared before the move; it keeps its id and content. Without a placement, an added entity is placed beside entities of the same type that share its id's slice prefix, and one with no such siblings is read from the migration document, so an addition with an unscoped id states its placement. For example:

```yaml
changes:
  entities:
    - kind: add
      entity_type: resource
      target: IR014
      placement: { slice: billing }
      after: { id: IR014, name: Billing database, kind: database }
    - kind: move
      entity_type: resource
      target: IR009
      placement: { slice: billing }
      placement_before: { slice: orders }
```

A tracked change set stages the same relocation within one slice and layer as a `move` operation (`target`, `file`, optional `from`).

**Atomic groups:** Changes with the same `group` must apply together or not at all. Groups are local to one migration.

**Ordering:** Use `order` (lower = first) within a migration. Changes without `order` apply after ordered ones.

**Targeting:** Migration `target` fields support three patterns:
- **Typed ref:** `CN005`, `CMD012`, `SR003` — entity-level within current scope
- **SpecPath:** `orders/domain/operations/CMD005` — unambiguous cross-slice targeting
- **Comma-separated:** `CN005,CN006` — for merge operations (multiple sources become one)

### Migration business case

A migration can state its forecast economics in `business_case`, on a migration document (`migration.business_case`) or on a register entry (`migrations[].business_case`). The estimate belongs to the migration, the unit people and time are given to; the decisions and goals it serves give its reasons and carry no amounts. A model declares each migration id once, so one migration carries at most one business case.

| Field | Meaning |
|-------|---------|
| `horizon_months` | Whole months the estimate covers, at least 1. Required. |
| `currency` | ISO 4217 alphabetic code, three uppercase letters (`EUR`). Every amount is in it. Required. |
| `initial_cost` | One-time cost of carrying out the migration, zero or more. Required. |
| `recurring_cost` | Running cost the migration adds per `period`, zero or more. Required. |
| `recurring_benefit` | Benefit expected per `period`, including running costs removed, zero or more. Required. |
| `period` | `month` or `year`: what the two recurring amounts are stated per. Required. |
| `assumption_refs` | Assumptions (ASM###) the estimate rests on. Optional. |
| `evidence` | Sources of the estimate, in the shared evidence shape. Optional. |

All six inputs are required, so a business case is complete or absent; an absent one states no estimate, never zero. Over the horizon the undiscounted totals are: cost = `initial_cost` + `recurring_cost` × periods, and benefit = `recurring_benefit` × periods, where periods is `horizon_months` for `month` and `horizon_months` / 12 for `year`. A business case of 24 months, 12000 EUR, 100 EUR and 900 EUR a month totals 14400 EUR of cost and 21600 EUR of benefit. No discounting, currency conversion or rate of return is implied, and the figures are a forecast, not a measured outcome. A benefit several dependent migrations yield together is recorded once, on the migration that releases it.

A register entry names the decisions behind it in `related_decisions`, as a migration document does. Who takes part in a decision is stated on the decision, in `participants`; those roles are not an approval and leave its `status` unchanged.

### Migration pre-application validation

Before applying a pending migration, the loader validates:

**Errors (reject):** `depends_on` references non-existent or draft/rolled-back migration; circular `depends_on`; add targets existing ID; modify/remove targets non-existent ID; `before` mismatches current state; duplicate edge on add; remove/redirect targets non-existent edge; same entity+property modified by two migrations without `depends_on`; applied result fails schema validation.

**Warnings (report, allow):** remove without `before`; set on new property without `old_value`; no `related_decisions`; no `rationale`; bulk-tag with broad filter.

**Atomic groups:** All changes with the same `group` succeed or all fail. Groups are local to one migration.

**Conflict detection:** Different properties on same entity -> no conflict. Same property -> conflict unless `depends_on` orders. Remove + modify same entity -> conflict.

### Migration file convention

```
.migrations/
  001-add-payment-retry.migration.yaml
  002-split-order-aggregate.migration.yaml
  003-tag-payment-operations.migration.yaml
```

Pattern: `{id}-{name}.migration.yaml` (e.g., `001-add-payment-retry.migration.yaml` or `MIG001-add-payment-retry.migration.yaml`). Loader discovers from `migrations[]` in blueprint or `.migrations/` directory. Root `.migrations/`; slice-scoped: `orders/.migrations/`. Dot-prefix distinguishes from domain-slice folders.

### Example 1: Add concept and connect it

```yaml
migration:
  id: MIG001
  name: add-payment-retry-concept
  date: "2026-02-18"
  status: pending
  description: "Add PaymentRetry concept and Retry Payment command with exponential backoff."
  related_decisions: [DC012]
  rationale: "Payment gateway timeouts require structured retry logic. See ADR DC012."
  tags: [payment, reliability]

changes:
  entities:
    - kind: add
      entity_type: concept
      target: CN025
      description: "New concept for payment retry attempt."
      after:
        id: CN025
        term: "PaymentRetry"
        summary: "Tracked payment retry attempt."
        definition: "A tracked attempt to re-process a failed payment with backoff strategy."
        states: [scheduled, in-progress, succeeded, exhausted]
        initial_state: scheduled
        terminal_states: [succeeded, exhausted]
      reason: "Payment failures need structured retry tracking."

    - kind: add
      entity_type: operation
      target: CMD050
      description: "Command to initiate a payment retry."
      after:
        id: CMD050
        name: "Retry Payment"
        kind: command
        task_type: automated
        description: "System retries a failed payment with exponential backoff."
      reason: "Automated retry on payment failure."

  relationships:
    - kind: add
      subject: CMD050
      predicate: reacts_to
      object: EVT005
      edge_properties:
        policy: "Retry failed payments up to 3 times"
        condition: "retry_count < 3"
      description: "Retry command reacts to PaymentFailed event."

    - kind: add
      subject: CMD050
      predicate: produces
      object: EVT004
      edge_properties:
        mode: one_of
      description: "Retry can produce PaymentConfirmed on success."

  properties:
    - kind: set
      target: EVT005
      entity_type: operation
      property: description
      value: "Fact: payment authorization was declined. Triggers retry logic if retry count not exhausted."
      old_value: "Fact: payment authorization was declined."
      description: "Update PaymentFailed description to reference retry."

rollback:
  automatic: true
  data_loss: false
```

### Example 2: Split an aggregate

```yaml
migration:
  id: MIG002
  name: split-order-aggregate
  date: "2026-02-20"
  status: draft
  description: "Split Order into Order (header) and OrderLineItem (detail) for partial fulfillment."
  depends_on: [MIG001]
  related_decisions: [DC015]
  breaking: true
  semver_impact: major
  rationale: "Current Order aggregate too large. Partial fulfillment requires line-item granularity."

changes:
  entities:
    - kind: split
      entity_type: concept
      target: CN001
      description: "Split Order into Order and OrderLineItem."
      before:
        id: CN001
        name: "Order"
        definition: "A customer's purchase request including all line items."
        properties:
          total_amount: "decimal"
          status: "string"
          items: "array of line items"
      after:
        - id: CN001
          term: "Order"
          summary: "Purchase request header."
          definition: "Purchase request header. Order-level data only."
        - id: CN030
          term: "OrderLineItem"
          summary: "Single product line."
          definition: "Single product line. Independently fulfillable."
      reason: "Enable partial fulfillment at line-item level."
      group: "order-split"

  relationships:
    - kind: add
      subject: CN001
      predicate: contains
      object: CN030
      description: "Order contains OrderLineItems."
      group: "order-split"

  meta:
    - kind: tag-add
      target: CN030
      value: "aggregate-root"
      description: "OrderLineItem becomes its own aggregate root."
      group: "order-split"

rollback:
  automatic: true
  data_loss: false
  warnings:
    - "If generators produced artifacts from TO-BE state, those artifacts reference CN030 which will not exist after rollback."
```

### Example 3: Bulk tagging

```yaml
migration:
  id: MIG003
  name: tag-payment-operations
  date: "2026-02-22"
  status: pending
  description: "Tag all payment-related operations for upcoming payment microservice extraction."
  tags: [payment, extraction-prep]

changes:
  meta:
    - kind: bulk-tag
      target: "payment-domain"
      value: "extraction-candidate"
      filter:
        entity_type: operation
        slice: payments
      description: "Mark all payment operations as extraction candidates."

    - kind: note
      target: "MIG003"
      value: "This migration prepares for payment service extraction planned in Q3. No model changes — tagging only."
      description: "Documentation note for reviewers."

rollback:
  automatic: true
  data_loss: false
```

### Migration validation rules (loader)

**Errors (reject):** Circular `depends_on`; migration targets non-existent entity; `before`/`old_value` mismatch (conflict); duplicate edge; schema validation failure after apply.

**Warnings (allow):** `remove` without `before` (incomplete rollback); missing `related_decisions`; broad bulk-tag filter.

---

## 20. Schema Evolution

| Version | Date | Summary |
|---------|------|---------|
| v2.0.0 | 2025-12-01 | Initial release: metamodel, domain, concepts, rules, arch, story, motivation, decisions, test-cases, capability, dynamics, quality, models, migration |
| v2.1.0 | 2026-01-15 | Domain dictionaries, produces/reacts_to, tags, story activities, models purpose, fitness functions, constitution |
| v2.2.0 | 2026-02-01 | Concept attributes (CAT###), model represents, story IDs (STR###), organization (PRT/DPT/TM), interactions (SCR/UAC/UNV), owned_by, expanded decision impact and test validates, multi-protocol exchange, typed contracts |
| v2.3.0 | 2026-02-15 | Properties extension bag, name/description primacy, progressive enrichment |
| v2.4.0 | 2026-03-01 | Concept stereotypes, code_refs (28 entities), domain questions (QN###), operation examples, servers[], GraphQL protocol/contracts, idempotency, correlation, repository config |
| v2.5.0 | 2026-03-15 | User stories (US###), use cases (UC###), milestones (MS###), persona on actors, question enrichment, risk enrichment, delivery priority (MoSCoW), design references, roadmap schema |
| v2.6.0 | 2026-03-19 | Value streams (VS###), personas 1:many, read-model stereotype, materializes, enum transitions, evidence chains, CAT### context prefix |
| v2.7.0 | 2026-05-26 | Rename acronym files: rg->infrastructure, ui->interactions, org->organization |

---

## 21. CHANGELOG: v2.3 -> v2.4

### New Metamodel Definitions
- `question_ref` (QN###): Typed domain question IDs
- `code_refs`: Array of `{path, role, description}` for source code traceability
- `repository`: Blueprint-level `{url, branch, provider}` for constructing clickable code links
- `concept_stereotype`: Enum for DDD classification (`entity`, `value-object`, `aggregate-root`, `domain-service`, `specification`)
- `correlation_id`: Object `{location, description}` for distributed tracing
- `server`: Object `{url, description, environment}` for API endpoint definitions

### Non-Breaking Additions
- **Concepts**: `stereotype` enum for explicit DDD classification (entity, value-object, aggregate-root, domain-service, specification)
- **Domain**: `questions[]` — first-class competency questions with `answered_by`, `concepts`, `motivated_by`, `stakeholders`
- **Domain**: `examples[]` on operations — Pact-style contract test scenarios with `provider_state`, `request`, `response`, `response_code`
- **Domain**: `idempotency_key` on commands for safe retries
- **Domain**: `correlation_id` on operations for distributed tracing
- **Domain**: `graphql` protocol with `{field, type}` exchange binding
- **Arch**: `servers[]` on services — API endpoint URLs with environment
- **Arch**: `graphql` contract type alongside `openapi` and `asyncapi`
- **Blueprint**: `repository` configuration for code reference URL construction
- **All 28 eligible entities**: Optional `code_refs[]` linking blueprint entities to source code (excludes motivation, capability, org entities)

### Domain Dictionaries & Arch Restructure
- **Domain**: `operations` changed from array to **dictionary** keyed by a camelCase identifier (e.g. `submitOrder: { id: CMD001, ... }`). Each operation retains required `id` for machine-stable cross-file references.
- **Domain**: `errors` changed from array to **dictionary** keyed by a camelCase identifier (e.g. `orderValidationFailed: { id: ERR001, ... }`). Same dual-ref pattern as operations.
- **Metamodel**: `operation_ref` supports **dual format** — ID-based (`orders.CMD001`) and domain:key (`orders:submitOrder`). Both are valid; ID-based is machine-stable, domain:key is human-readable.
- **Metamodel**: `error_ref` supports the same dual format as `operation_ref`.
- **Arch**: Root-level arch files describe systems and MUST NOT declare `scope`. File name identifies the system (e.g. `eshop.arch.yaml`).
- **Arch**: Contract `expose`/`send`/`receive`/`call` arrays migrated from ID-based refs (`orders.CMD001`) to domain:key refs (`orders:submitOrder`).
- **Quality**: SLO and metric `operations` arrays migrated to domain:key format.

### Breaking Changes
- **Domain**: `operations` and `errors` changed from array to dictionary. Existing array-format files must be converted. The `id` field is preserved on each entry; each entry gains a camelCase key matching `^[a-z][A-Za-z0-9]*$`.
- **Arch**: Expose/send/receive/call refs in arch contracts changed from `{context}.{ID}` format to `{domain}:{key}` format. Both formats validate against the updated `operation_ref` schema, but all example and project files have been migrated.

### Migration Notes
**Operations/errors**: Convert array items to dictionary entries. For each operation, derive a starting camelCase key from the `name` field (e.g. "Submit Order" -> `submitOrder`), then nest the operation under that key. The `id` field is preserved. Shorten the key where the name is long, since the key is what every reference has to spell; it must match `^[a-z][A-Za-z0-9]*$`. Once written, the key is read from the model, not recomputed from the name.

**Arch refs**: Update all `expose`, `send`, `receive`, and `call` arrays from `{context}.{ID}` to `{domain}:{key}` format (e.g. `orders.CMD001` -> `orders:submitOrder`). Build the mapping from domain.yaml operation keys.

**Quality refs**: Update SLO and metric `operations` arrays from ID-based to domain:key format.

**Additive v2.4 features**: add `stereotype` to concepts, add `code_refs` to entities, add `questions[]` to domain.yaml, add `repository` to blueprint.yaml, add `servers[]` to services in arch.yaml, add `examples[]` to operations.

---

## 22. CHANGELOG: v2.4 -> v2.5

### New Metamodel Definitions
- `user_story_ref` (US###): Typed user story IDs (3+ digits)
- `use_case_ref` (UC###): Typed use case IDs (3+ digits)
- `milestone_ref` (MS###): Typed milestone IDs (3+ digits)
- `delivery_priority`: MoSCoW enum (`must-have`, `should-have`, `could-have`, `wont-have`)
- `release_target`: Free-form string for release/milestone labels

### New Schema File
- **Roadmap** (`governance/roadmap.schema.yaml`): `milestones[]` (MS###) with `target_date`, `status`, `deliverables[]` (polymorphic kind+ref), `success_criteria[]`, `dependencies[]`

### Non-Breaking Additions
- **Story**: `user_stories[]` (US###) — Agile user stories with actor, goal, benefit, acceptance_criteria, delivery_priority, release_target, status
- **Story**: `use_cases[]` (UC###) — dual-mode use cases: functional (operation per step) and journey (screen + emotion + pain_point per step)
- **Concepts**: `persona` on actors — goals, pain_points, behaviors, tech_savviness, job_to_be_done, context, demographics
- **Domain**: Question enrichment — `owner` (actor_ref), `blocking`, `due_date`, `resolution`, `resolved` + expanded `category` enum (7->14 values)
- **Domain**: Operation `delivery_priority` (MoSCoW) + `release_target`
- **Motivation**: Risk enrichment — `contingency`, `owner` (actor_ref), `status` (5-value lifecycle), `review_date`
- **Capability**: `delivery_priority` (MoSCoW), orthogonal to existing `strategic_importance`
- **Interactions**: `design_references` — `figma_url`, `storybook_url`, `design_system`, `prototype_url`, `accessibility_standard` (WCAG enum)
- **Blueprint**: `governance.roadmap` reference

### Breaking Changes
None. All changes are additive (new optional fields, new optional arrays, new optional file).

### Migration Notes
No action required. Existing v2.4 blueprints validate against v2.5 without modification.

---

## 23. PRD Mapping

Blueprint sections map to PRD (Product Requirements Document) sections:

| PRD Section | Blueprint Source |
|-------------|----------------|
| Executive Summary | `blueprint.yaml` name + description |
| Stakeholders | `concepts.yaml` actors[] |
| User Stories | `story.yaml` user_stories[] (US###) |
| Use Cases | `story.yaml` use_cases[] (UC###) |
| Personas | `concepts.yaml` actors[].persona |
| Functional Requirements | `domain.yaml` operations{} |
| Business Rules | `rules.yaml` rules[] |
| Non-Functional Requirements | `quality.yaml` metrics/KPIs/SLOs |
| Architecture | `arch.yaml` contexts/services |
| Timeline / Milestones | `roadmap.yaml` milestones[] (MS###) |
| Risks | `motivation.yaml` risks[] |
| Open Questions | `domain.yaml` questions[] (QN### with blocking/resolution) |
| Design References | `interactions.yaml` design_references |
| Decisions | `decisions.yaml` decisions[] |
| Capabilities | `capability.yaml` capabilities[] |

---

## 24. v2.5 New Fields

### User Stories (`story.schema.yaml`)

New optional `user_stories[]` array in story.yaml, alongside the narrative processes (`stories[]` at the time; `processes[]` since v2.8.10):

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | `user_story_ref` | Yes | US### pattern |
| `actor` | `actor_ref` | Yes | "As a..." clause |
| `goal` | string | Yes | "I want..." clause |
| `benefit` | string | No | "So that..." clause |
| `acceptance_criteria` | string[] | No | Gherkin or plain-language |
| `delivery_priority` | enum | No | MoSCoW: must-have, should-have, could-have, wont-have |
| `release_target` | string | No | Target release label |
| `story_points` | integer | No | Effort estimate |
| `status` | enum | No | draft, refined, ready, in-progress, done, deferred |
| `use_case` | `use_case_ref` | No | Back-pointer to parent UC |
| `operations` | operation_ref[] | No | Domain operations exercised |
| `test_cases` | test_ref[] | No | Validating test cases |

### Use Cases (`story.schema.yaml`)

The optional `use_cases[]` array supports linked and standalone scenario steps.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | `use_case_ref` | Yes | UC### pattern |
| `name` | string | Yes | Use case name |
| `primary_actor` | `actor_ref` | Yes | Initiating actor |
| `main_scenario` | step[] | No | Ordered steps |
| `extensions` or `alternative_flows` | alternative_flow[] | No | Conditional branches anchored to a main scenario step |
| `user_stories` | user_story_ref[] | No | Grouped stories |
| `processes` | process_ref[] | No | Implementing PRC### processes |
| `delivery_priority` | enum | No | MoSCoW |
| `release_target` | string | No | Target release |

### Linked and standalone use-case steps

Give the source activity step an ID such as `PAS001` in its `steps` list.
The ID is local to that activity. The tuple in `activity_step_ref` selects
the owning process, its activity and one explicit step. The use case lists
each referenced process in `processes`. This excerpt shows a main step in
one process and a branch in another.

```yaml
processes: [orders.PRC001, orders.PRC002]
main_scenario:
  - step: 1
    action: The shopper submits the order.
    activity_step_ref: {process: orders.PRC001, activity: PA001, step: PAS001}
alternative_flows:
  - step: 1
    condition: The payment needs another attempt.
    action: The shopper retries the payment.
    activity_step_ref: {process: orders.PRC002, activity: PA002, step: PAS001}
```

In the branch, `step: 1` anchors the branch to the main scenario. The two
`PAS001` IDs refer to distinct activity steps. A linked row takes its operation,
screen and UI action from the source step, which declares them as
`operation_ref`, `screen` and `ui_action`. Leave `operation`, `screen` and
`ui_action` off the linked row. Keep the scenario's own action text, order
and branch condition in the use case.

A standalone step can name UI before the use case lists a process. Main and
branch steps can also name an operation directly.

```yaml
main_scenario:
  - step: 1
    action: The shopper reviews the delivery address.
    screen: checkout.SCR001
    ui_action: checkout.UAC001
```

The reference validator accepts both forms and checks that a linked row resolves
to exactly one step within a listed process. Archally Pro's `bp check` reports
advisory activity occurrence candidates for unlinked rows that name an operation
or UI. In JSON, see `activity_occurrence_candidates`. Each row identifies the use
case and scenario position and reports explicit matches, entry operation hints
and reasons. One explicit match still calls for author review. Several matches
need disambiguation, and an entry operation hint alone gives you no step to link.
Keep a row standalone until you can confirm its occurrence and reconcile any
differences in the screen or UI action.

### Milestones (`governance/roadmap.schema.yaml`) — NEW FILE

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | `milestone_ref` | Yes | MS### pattern |
| `name` | string | Yes | Milestone name |
| `target_date` | date (ISO 8601) | Yes | Delivery target |
| `status` | enum | No | planned, in-progress, achieved, deferred, cancelled |
| `deliverables` | object[] | No | kind (enum) + ref (string) + description |
| `success_criteria` | string[] | No | Measurable criteria |
| `dependencies` | milestone_ref[] | No | Prerequisite milestones |

Deliverable `kind` enum: `capability`, `user-story`, `use-case`, `operation`, `migration`.

### Persona on Actor (`concepts.schema.yaml`)

Optional `persona` block on actor entities:

| Field | Type | Description |
|-------|------|-------------|
| `quote` | string | Representative user quote |
| `goals` | string[] | What the persona tries to achieve |
| `pain_points` | string[] | Current frustrations |
| `behaviors` | string[] | Observable workflow patterns |
| `tech_savviness` | enum | low, medium, high, expert |
| `job_to_be_done` | string | JTBD-style core job |
| `context` | string | Typical environment |
| `demographics` | object (open) | role, industry, team_size, custom keys |

### Question Enrichment (`domain.schema.yaml`)

New optional fields on existing `question` $def:

| Field | Type | Description |
|-------|------|-------------|
| `owner` | `actor_ref` | Person driving resolution |
| `blocking` | boolean (default: false) | Blocks downstream work |
| `due_date` | date (ISO 8601) | Resolution target |
| `resolution` | string | Answer when resolved |
| `resolved` | boolean (default: false) | Whether resolved |

Expanded `category` enum (14 values): existence, enumeration, relationship, measurement, temporal, behavioral, compliance, **business**, **technical**, **ux**, **legal**, **data**, **dependency**, **feasibility**.

### Risk Enrichment (`governance/motivation.schema.yaml`)

New optional fields on existing `risk` $def:

| Field | Type | Description |
|-------|------|-------------|
| `contingency` | string | Fallback if mitigation fails |
| `owner` | `actor_ref` | Individual responsible |
| `status` | enum | identified, open, mitigated, accepted, closed |
| `review_date` | date (ISO 8601) | Reassessment date |

### Design References (`design/interactions.schema.yaml`)

Optional `design_references` object on interactions.yaml root:

| Field | Type | Description |
|-------|------|-------------|
| `figma_url` | string | Figma file link |
| `storybook_url` | string | Storybook link |
| `design_system` | string | Design system name/URL |
| `prototype_url` | string | Prototype link |
| `accessibility_standard` | enum | WCAG-2.0-AA, WCAG-2.1-AA, WCAG-2.2-AA, WCAG-2.1-AAA |

### Delivery Priority (cross-cutting)

`delivery_priority` (MoSCoW) added to operations, capabilities, user stories, and use cases. `release_target` (free-form string) added to the same entities.

**Important:** `delivery_priority` (MoSCoW for release planning) is distinct from `priority` on questions (urgency of knowledge gap).

---

## 25. v2.7.2 New Fields

### Roadmap Work Items (`governance/roadmap.schema.yaml`)

The roadmap gains an execution-tier **work breakdown (WBS)** below milestones — the structure a Gantt view renders as lanes and child bars. Milestones (`MS###`, dated releases) are unchanged; work items (`WI###`) are the new tier. Existing milestone-only roadmaps continue to validate (all additions are optional).

**Sprint cadence (optional, roadmap root):**

| Field | Type | Description |
|-------|------|-------------|
| `cadence.anchor_sprint` | integer | Sprint number of the anchor point |
| `cadence.anchor_start` | date | ISO date the anchor sprint starts |
| `cadence.sprint_length_days` | integer | Sprint length in days |

When `cadence` is set, work items may be placed by sprint number; dates derive as `anchor_start + (sprint − anchor_sprint) × sprint_length_days`.

**Work items (`work_items[]`, recursive via `children`):**

| Field | Type | Description |
|-------|------|-------------|
| `id` | `WI\d{3,}` | Work-item identifier (`WI001`) |
| `kind` | enum | epic, phase, foundation, subscope, task |
| `name` / `description` | string | Title and detail |
| `status` | enum | planned, in-progress, achieved, deferred, cancelled (lifecycle) |
| `confidence` | enum | committed, estimated, tentative (planning confidence — orthogonal to `status`) |
| `progress` | integer 0–100 | Percent complete |
| `milestone` | `MS\d{3,}` | The release this rolls up to |
| `start_sprint` / `end_sprint` | number | Sprint placement (fractional allowed: `30.5`) |
| `start_date` / `end_date` | date | Explicit dates (override sprint placement) |
| `buffer_end_sprint` / `buffer_end` | number / date | Buffer tail after the committed end |
| `owned_by` | owned_by | Org owner: a team, department or party reference, a name, or a name beside one reference |
| `executor` | string[] | Human owner name(s), distinct from typed `owned_by` |
| `tracker_ref` | string | External issue-tracker key/URL (base-URL construction is a view concern) |
| `depends_on` | (`WI` \| `MS`)[] | Predecessor work items or milestones |
| `blockers` | (string \| {text, tracker_ref, blocked_by})[] | Active blockers |
| `children` | work_item[] | Nested subscopes / tasks |

**Typed relations (on both `milestone` and `work_item`):**

| Field | Target | Meaning |
|-------|--------|---------|
| `advances_goals` | `G\d{3}` | Motivation goals advanced |
| `mitigates_risks` | `R\d{3}` | Motivation risks mitigated |
| `realizes_decisions` | `D\d{3}` | Decisions (ADR) realized |
| `value_streams` | `VS\d{3,}` | Value streams contributed to |
| `user_stories` | `US\d{3,}` | User stories delivered |
| `use_cases` | `UC\d{3,}` | Use cases delivered |

**Views vs structure.** Pure-rendering concerns (tracker base URL, axis bounds, marker / "today" lines, colours, hatching) are **not** modelled here — they belong to a Gantt *view-config*. The roadmap is the single source of truth; the Gantt is a derived view.

## Direct goal relations

From 2.8.77, `goal.goal_relations` optionally records claims about achievement of other goals.
The list, when present, is nonempty. Each item requires `target_goal`, `kind` and a nonblank
`rationale`; `certainty` and `evidence` use the common definitions. Omitted certainty is unstated,
never confirmed. A goal's own confidence does not confirm its edges; effect is independent of
confidence. Missing evidence/certainty is reported as a quality gap, including confirmed claims
without evidence. Absence of an edge makes no independence claim.

| Kind authored on A | Effect | Raw relation | Meaning |
|---|---|---|---|
| `contributes_to` B | required `help` or `hurt` | `goal_contributes_to`, A -> B | Partial positive or negative effect on B. |
| `requires` B | forbidden | `goal_requires`, A -> B | B is necessary for A, without sufficiency or temporal order. |
| `conflicts_with` B | forbidden | `goal_conflicts_with`, A -> B | Incompatibility read symmetrically by incident queries, stored as one assertion. |

```yaml
goals:
  - id: checkout.GL002
    statement: Reduce checkout waiting.
    priority: high
    goal_relations:
      - target_goal: GL001
        kind: contributes_to
        contribution: help
        rationale: Lower waiting removes one cause of abandonment.
        certainty: speculative
```

`GL001` must be declared elsewhere in this model. Targets resolve to exactly one declared Goal by
exact-string identity, including scoped and legacy `G###` ids. A bare id never aliases a scoped id.
Missing, ambiguous, wrong-type and self-targets are errors at the authored target path. Raw graphs
keep diagnostic placeholders when a target cannot resolve to one Goal.

This is a typed multigraph. Every authored assertion retains its effect, rationale, certainty,
evidence and `source_path` (file and structured path), with an occurrence discriminator in its
stable raw edge id. Distinct kinds/effects and repeated assertions cannot overwrite one another.
Duplicate semantic keys (source, target, kind, effect) warn even when rationale differs; conflict
pairs normalize endpoint order. Opposing help/hurt and conflict plus necessity on an unordered
pair also warn while retaining every claim.

Requires cycles are legal: `goal-requires-cycle` reports one warning per strongly connected
component, sorted member ids and one deterministic witness path. It follows only `goal_requires`,
so contribution loops and mixed-kind paths do not fabricate necessity cycles. Override severity or
disable the rule in `.blueprint-lint.yaml`. Mutual necessity alone implies no temporal deadlock.

No transitive edge, effect multiplication or causal conclusion is inferred. Shared work creates no
goal relation. The six default advancing kinds and the union of `goal.kpi` and `kpi.goal` stay
unchanged. Goal-only support cannot clear an unadvanced-goal gap; work advancing A never silently
advances B. Use typed graph queries (`bp follow-path`, MCP `follow_path`) for traversal and incident
queries (`bp neighbors --json`, MCP `get_neighbors` with direction `both`) for symmetric conflicts.
Relation metadata stays on raw edges. See the [complete synthetic retail fixture](../v2.8/examples/retail-goal-relations/motivation.yaml).

The change is BACKWARD only: old valid goals remain valid; older closed schemas reject enriched
goals. No migration record is required.
