# Blueprint Semantic Checker

Catches modeling issues schema validation cannot detect — orphan entities, missing causal links,
untested rules, domain gaps. As of v2.7.x the **engine is external**: this directory is a thin
blueprint-specific layer over [`@archally/semantic-checker`](https://github.com/archally/semantic-checker):

```
loadFromDirectory ─▶ buildBlueprintModel ─▶ toCheckableModel (adapter) ─▶ @archally/semantic-checker
   (parse YAML)          (entities+relations)        (normalize)             (loadRules → runChecker)
```

The rules are declarative YAML (`rules/*.yaml`) — the table below is the inventory, and it is
machine-checked against those files, so it cannot drift. The engine, severity handling, and JSON-Schema
rule validation come from the package. See its
[`docs/`](https://github.com/archally/semantic-checker/tree/main/docs) for the rule DSL.

## Usage

```bash
npm run build                           # once per clone: the checker runs from dist/
npm run check -- <blueprint-dir>
npm run check:examples                  # ecommerce example
npm run check -- --list
npm run check -- <blueprint-dir> --config .blueprint-lint.yaml
```

## Rules (`rules/*.yaml`)

| Rule ID | Default | What it requires |
|---------|---------|------------------|
| `orphan-entities` | warn | every entity (except Missing/CodeFile) referenced by ≥ 1 relation |
| `org-interaction-diverges-from-architecture` | warn | every `interacts_with` of nature `architectural` matches a dependency the architecture states |
| `org-interaction-underived` | info | a unit that lists its architectural dependencies lists all the ones the architecture shows |
| `org-interaction-unverifiable` | info | reports where that comparison could not be made, so an unwalkable chain does not read as agreement |
| `owner-name-matches-declared-unit` | info | reports an owner stated by name alone (`owned_by: { name: ... }`) whose name equals the name of a declared team, department or party, naming the reference to write; several matches are listed as ambiguous |
| `missing-causal-links` | warn | every command Operation has a `produces` edge to an event |
| `missing-exchange-binding` | warn | every command/query Operation declares an `exchange` (transport binding); events exempt |
| `contract-operation-missing-exchange` | warn | every Operation wired to a service contract (`expose`/`call`/`send`/`receive`) declares an `exchange` |
| `contract-operation-missing-channel-address` | warn | every Operation wired into a contract's `send`/`receive` list names a channel - `exchange.topic.name` or `exchange.queue.name`, or a declared message channel through `exchange.topic.channel_ref` or `exchange.queue.channel_ref`; one that declares no `exchange` at all is left to the rule above |
| `event-transport-without-contract` | warn | an event whose `exchange` names a messaging protocol and a channel is listed under some service contract's `send` or `receive`, so the architecture says who publishes it and who is entitled to hear it. The reverse direction of the two `contract-operation-*` rules above: those start from the contract and ask about the transport, this one starts from the transport and asks about the contract |
| `exchange-missing-payload` | warn | an operation with an exchange declares a request payload or a success response model, except for queue exchanges where the payload is optional |
| `events-with-produces` | warn | no event Operation is the source of a `produces` edge (anti-pattern) |
| `untested-rules` | warn | every business rule has an incoming `validated-by` edge (a test validates it) |
| `activity-steps-reverse-causal-edge` | warn |
| `activity-steps-without-causal-edge` | info |
| `activity-in-two-lanes` | warn | reports a process in which two lanes explicitly list the same activity; an activity repeated within one lane does not count as two lanes |
| `activity-tool-party-not-system` | warn | reports an activity tool that names a resolved party whose `kind` is not `system`; an unresolved reference stays a validator error |
| `lane-team-differs-from-staffing` | warn | reports a lane that states an actor and a team when the team disagrees with the team that staffs the resolved actor; a missing reference stays a validator error |
| `work-activity-without-lane` | info | reports an activity of a process that describes an organization when no lane places it by activity, operation or actor; a slice's `describes` is inherited, and an activity placed in two lanes has its own warning |
| `activity-fork-without-gateway` | warn | reports each process activity with two or more distinct stated successors and no `gateway`; successors inferred from listed order do not count. State `xor`, `or` or `and` on the forking activity |
| `aggregate-root-signals` | info | reports an aggregate root that no command reaches: no operation of `kind: command` names it in `materializes`, and none names a rule about it (one whose `concepts` or `concept` names the root) in `governed_by`, `preconditions` or `postconditions`. The message says whether the root declares `states` and owns a `contains` relationship; neither decides the finding |
| `capability-kind` | error | a feature is a leaf capability with an immediate capability parent; omitted kind means capability at every depth, independently of level and tags |
| `feature-user-stories-exclusive` | error | a declared story is listed by at most one distinct feature across the model |
| `feature-user-stories-mismatch` | warn | a present feature story list is compared with operation-derived membership; unresolved references are reported separately |
| `capability-nested-deeper-than-two-levels` | info | reports each capability nested below an L1 and its direct L2 children, reading depth from `children`; deeper capabilities remain schema-valid and are judged independently by realization checks |
| `capability-realized-nowhere` | info | reports the topmost capability whose realization scope contains no operation: an L1 and its direct L2 children, direct feature children included, or any other capability alone. Resolved `operations` listings and effective `realized_in` attribution count; unresolved listings do not |
| `event-placed-with-producer-capability` | warn | an event placed on a capability is also placed on the capability that realizes its producer command, or on the nearest common parent of several producer capabilities. Events with no capability placement, no placed producer, or producers in separate roots are left unjudged |
| `unanswered-questions` | info | every Question has an outgoing `answered-by` edge |
| `dispatch-with-exchange` | warn | no Operation sets `dispatch: in-process` *and* an `exchange` — they are mutually exclusive |
| `empty-context` | warn | a Context that declares services handles at least one operation (an incoming `handled_by`); a context with no services is a named boundary and is out of scope |
| `unbound-operation` | warn | every Operation is provided by some bounded context (a contract `expose`/`send`, or the deprecated name/scope fallback) |
| `unbound-question` | warn | every competency Question resolves to a bounded context |
| `leverage-point-no-address` | warn | every LeveragePoint addresses at least one finding, risk or decision |
| `leverage-point-no-strategic-intent` | info | every LeveragePoint links to a goal or value stream |
| `goal-not-advanced` | info | reports a goal advanced by no capability, value stream, leverage point, milestone, work item or decision naming its exact, unambiguous declared id; risks, inquiries, KPIs, screens, questions, visions and fitness functions do not count |
| `goal-requires-cycle` | warn | reports each cyclic group of two or more goals connected by `requires`, with sorted goal ids and one deterministic cycle witness; contribution and mixed-kind loops do not count. Mutual necessity is legal and implies neither sufficiency nor temporal order |
| `undescribed-event` | warn | every event Operation carries prose (`description` \| `statement` \| `summary`) — catches the asymmetric `one_of` pair, where only the happy-path half is described |
| `decision-asserted-without-evidence` | warn | every Decision marked `certainty: confirmed` cites `evidence[]` — an evidentiary claim with no source. Speculative/probable decisions are exempt by design |
| `decision-option-without-pros-cons` | warn | reports a current decision whose stated options lack at least one nonblank pro and one nonblank con each, once per decision, naming the incomplete options; decisions without options, deprecated and superseded decisions are silent |
| `evidence-source-credentials` | warn | reports absolute evidence source URLs containing a username or password in `evidence` or `provenance.evidence`, including test cases; one finding per entity names all affected item paths without repeating the URLs or credentials |
| `user-story-use-case-back-reference` | warn |
| `user-story-without-acceptance-criteria` | info | every UserStory has `acceptance_criteria` — without them nothing can be derived into a test case |
| `model-without-purpose` | info | every model declares its CQRS `purpose` (`command-payload` \| `event-payload` \| `read-model` \| `shared` \| `dto`) |
| `model-without-represents` | info | every model maps to the concept(s) it carries via `represents[]`; omit only for envelopes/wrappers |
| `payload-model-unbound` | info | a command or event payload model is referenced by an operation through `payload_model` |
| `read-model-unbound` | info | a read model is tied to an operation through `response_model` or `payload_model` |
| `payload-schema-unresolved` | warn | every Operation's `payload.schema` resolves to a model component that exists - a reference naming nothing becomes a `Missing` placeholder, which no other rule reports; the sibling `payload-model-unbound` asks the reverse question, whether an authored model is referenced at all |
| `story-without-event` | info | every Story names at least one event among its operations, or names a command that `produces` one - a story whose steps neither are nor produce an event states an intent with no observable outcome; info because a read-only journey is a legitimate story |
| `service-without-system` | warn | every Service is placed in a system: nested under a party by position, or under a root-declared context that names `system_ref` (or inherits the document's `system_ref` default). A service with neither renders in no system's box, and the context it belongs to spans one system fewer than it should; advisory because silence is not contradiction - a `system_ref` naming a party nothing declares is reported as an error instead |
| `service-system-is-an-organization` | warn | a Service's `system_ref` names a party of kind `system`, never `organization` - a component belongs to a technical system, while a business unit or company owns it, which is what `owned_by` states. A party that declares no `kind` is not reported |
| `party-parts-disagree` | warn | two declarations of one party do not contradict each other. A party is one node however many documents declare it; the parts are unioned, and a scalar that two of them define differently keeps the first value, so the disagreement is reported rather than resolved. Declare the party whole once and let the other documents name it through `system_ref` |
| `environment-named-not-declared` | warn | a server's `environment` names an environment the model declares. A name from the common vocabulary or an `x-` prefixed name resolves to nothing, so nothing else can notice that the model holds two vocabularies for one set of environments; only the typed id (`ENV###`) is a reference. Silent in a model that declares no environments at all |
| `environment-config-key-not-declared` | warn | per-environment configuration on a resource is keyed by an environment the model declares. The literal `ALL` means every environment rather than naming one and is never reported; a key in the typed form naming no declared environment is a cross-reference error from validation instead, because that form is a reference and a dangling reference is a contradiction rather than a silence |
| `inprocess-consume-without-provide` | warn | an operation consumed in-process is provided in-process by some service. A consumer naming something nothing owns leaves the pair unjoined, so no dependency is drawn between the two contexts |
| `inprocess-provide-without-consume` | warn | an operation provided in-process is started by something in the model: another service consumes it under `contracts.inprocess.consume`, an operation its providing service provides under `expose:`, `send:` or `provide:` `produces` it (as a command produces the domain event its aggregate raises), it reacts to an operation its providing service receives or raises, or an actor initiates it (`initiated_by`). A producer another service provides starts nothing, and neither does a service listing its own operation under `consume:`. Where nothing starts it, either the caller is unmodelled, or the operation is reached some other way and the in-process contract states a coupling that is not there |
| `inprocess-reaction-unreached` | warn | an operation provided in-process reacts to operations its providing service hears: one it receives in a contract's `receive:`, or raises by providing it under `expose:`, `send:` or `provide:` or by providing an operation that `produces` it. One finding per operation, naming every unheard trigger and the service; fix by adding the trigger to that service's `receive:` list, or by providing the operation from the service that hears it. An operation whose reactions all miss its service is reported by this rule alone, not also by `inprocess-provide-without-consume`; a trigger that resolves to no declaration is left to the cross-reference error |
| `shared-document-read-without-writer` | warn | a document read out of a shared store or a scheduled transfer is written by some service. The reader is bound to a schema the model does not say anyone produces |
| `shared-document-write-without-reader` | warn | a document written into a shared store or a scheduled transfer is read by some service. A store nobody reads is not an integration, and the contract kind claims one |
| `inprocess-dispatch-without-provider` | warn | an operation whose `dispatch` says in-process names the service that provides it. Stronger than an unbound operation carrying no `dispatch`: the author has already asserted the operation exists and executes |
| `shared-store-without-common-resource` | warn | the two ends of a `shareddata` contract reference some infrastructure in common, where both name any. Compared within one altitude - instance refs against instance refs, type-level needs against needs - so the two encodings are never read as disagreeing; silent where either end names none |
| `fitness-function-unattached` | warn | a fitness function is attached to something: what it protects in `verifies`, the measure its assertion reads in `metric`, a leverage point that names it in `fitness_function_refs`, or a `code_refs` entry. It is a statement about the whole model and is legal on its own, so this is a recommendation rather than a defect: one attached to nothing states a rule whose motive lives outside the model |
| `implementation-as-is-without-code-refs` | warn | an element marked `implementation: as-is` names the code or infrastructure behind it, through `code_refs` or `iac_refs`. Raise it to `error` where the code is the source of truth; lower it to `off` where the model does not trace code, which is the case a schema constraint could not have allowed for |
| `implementation-to-be-with-code-refs` | info | an element marked `implementation: to-be` names no `code_refs` or `iac_refs`. Info, because a reference can name the place the element will live as legitimately as a slice already landed; `wip` is the value for a partial implementation and `as-is` for a finished one |
| `requirement-confirmed-without-evidence` | warn | reports a metric, KPI, SLO, SLA, security, compliance or resilience requirement, or a fitness function carrying a `quality_characteristic`, that is marked `provenance.certainty: confirmed` and cites nothing under `provenance.evidence`. Only `certainty` is read: a requirement that states no provenance, or another certainty, is not reported |
| `slo-without-metric` | info | reports a service level objective that names no metric of the model, including a `metric` that names no declared entity, an id more than one entity declares, or an entity that is not a metric; the message says which. An SLO with a metric and no `objective` is reported by `requirement-without-objective` instead |
| `kpi-without-metric` | info | reports a key performance indicator that names no metric of the model, including a `metric` that names no declared entity, an id more than one entity declares, or an entity that is not a metric; the message says which. A KPI with a metric and no `objective` is reported by `requirement-without-objective` instead |
| `requirement-without-objective` | info | reports an SLO or KPI that names a metric of the model and states no comparable `objective`: none stated, or a comparator other than `lt`, `le`, `gt`, `ge` or `eq`, or a value that is not a number. Each finding names the fields that clear it |
| `objective-without-measurement` | info | reports an SLO or KPI with a metric and a comparable objective whose metric does not say it is measured by a probe of the model, in four findings by the metric's `collection.status` (none stated, measured with no probe, not measured, no instrument), each naming the field that clears it. It reads `collection.status`, `collection.probe_ref` and `collection.work_item_ref`, never a result or a date |
| `requirement-unverified` | info | reports an SLO, KPI, security, compliance or resilience requirement that no fitness function lists under `verifies`; a test case that validates it does not count. A fitness function with a `quality_characteristic` is its own verification and is never reported, nor is an SLA, which is guarded through its SLOs |
| `activity-item-key-repeated` | error | Two stage questions, or two gates, of one activity share a key, so a record that cites the activity and the key cannot say which one it means. |
| `anemic-event-candidate` | info | An event produced only by ungoverned commands, with no reactor, publication or translation, is a review candidate. |
| `gate-on-fail-not-a-successor` | warn | A gate's on_fail names an activity its own activity does not lead to, so the process order has no path for the failure it states. |
| `gateway-without-route` | warn | A service with role gateway or bff names no authored routes_to targets. An absent or empty list warns; an unresolved authored target belongs to reference validation. Override per-project via .blueprint-lint.yaml. |
| `governed-command-without-event` | info | A governed command whose produces names no event invites review of its decision outcome. |
| `hotspot-statement-empty` | warn | A present Inquiry, Risk or Finding statement contains no non-whitespace text. A summary or description does not satisfy the required statement field. Missing and non-string statements remain schema validation concerns. This warning does not determine whether a renderer omits the entity. |
| `inquiry-passed-on-without-addressee` | warn | An unsettled inquiry that lists earlier addressees (`previously_asked_of`) and states no current `asked_of`: it was passed on, and the model does not say to whom. A source may say "ask someone else" without naming whom, so the state is legitimate and stays valid, but a reader looking for the questions asked of them cannot find this one. An inquiry whose `status` is `resolved` or `closed` is not reported. Reads the two fields only, never prose, and never infers an addressee from `owner`, `owned_by` or `stakeholders`. One finding per inquiry. Override per project via .blueprint-lint.yaml (e.g. `inquiry-passed-on-without-addressee: off`). |
| `inquiry-pin-ambiguous` | warn | An inquiry whose `affects.element_refs` names an id that several elements declare, so the pin names no single element and the graph draws it to an ambiguous placeholder listing them. In practice two processes that declare one activity id: an activity id is unique within its process, not within the model. Reads the placeholder the model builder draws for the pin, so the rule and the graph resolve the id one way. An id also named in a kind list is that list's pin and is not reported here. One finding per inquiry, naming every ambiguous id. Override per project via .blueprint-lint.yaml (e.g. `inquiry-pin-ambiguous: off`). |
| `inquiry-pin-named-twice` | warn | An inquiry that names one id both in `affects.element_refs` and in a kind list beside it (`operation_refs`, `concept_refs`, `process_refs`, `story_refs`, `bounded_context_refs`, `service_refs`, `package_refs`, `capability_refs` or `process_activity_refs`). The two mean the same, and the graph draws the pin once, from the kind list, so the model stays valid; the repeat is reported so each id is named in one place. Compares the ids as written. One finding per inquiry, naming every repeated id. Override per project via .blueprint-lint.yaml (e.g. `inquiry-pin-named-twice: off`). |
| `inquiry-pins-itself` | error | An inquiry that names its own id in `affects.element_refs`. A pin places the inquiry beside the element it is about, and an inquiry is not about itself, so the pin relates nothing and draws no edge. Naming another inquiry is valid: a question about another question. Reads `element_refs` and the inquiry's id only. One finding per inquiry. |
| `link-provenance-correspondence` | error | Companion metadata belongs to the exact written target in the named field of its owner; evidence is optional. |
| `messaging-command-receiver` | warn | A command sent over messaging is handled by its unique receiving service. With zero or several receiving services no unique messaging handler is derived. Declare one receiving service when the command has a single handler. |
| `migration-dependency-reason-unlisted` | warn | An entry of a migration's `depends_on_reasons` names a migration its `depends_on` does not list, or names a migration an earlier entry already named. A reason explains one listed dependency; a reason for a migration the list does not hold explains a wait the model does not state, and a second reason for one dependency leaves a reader to choose between them. The first reason for a dependency is the one a migration map shows. One finding per migration. Override per project via .blueprint-lint.yaml (e.g. `migration-dependency-reason-unlisted: off`). |
| `migration-reach-disagrees` | warn | A migration states its reach (`reach`: the bounded contexts and domains it changes) and the statement disagrees with what its changes show. The reach is derived from each typed change target: the entity it names, that entity's one bounded context, and the domain that context realizes. A context or domain the changes reach that the statement leaves out is reported. A stated one the changes never reach is reported only when every change was traced; while some change names no entity, or one with no single context, the statement may describe that change and is neither confirmed nor reported, and the message counts the untraced changes. A migration that states no `reach` is not checked: its reach is the derived one. One finding per migration, naming each disagreeing id. Override per project via .blueprint-lint.yaml (e.g. `migration-reach-disagrees: off`). |
| `migration-without-team-owner` | warn | A migration states no owner, or names a department or party as its owner rather than a team. A migration is carried out by exactly one team, as one release, and `owned_by.team` names it: a migration map shows that team on the migration and lists a change stream's teams from its migrations, and a wait between two migrations of different teams is a wait between teams. A change too large for one team is several migrations joined by `depends_on`. An owner stated by name alone is a complete statement for a team the model does not declare yet and is not reported. Reads migration documents and register entries; validation reports the same for a tracked register. One finding per migration. Override per project via .blueprint-lint.yaml (e.g. `migration-without-team-owner: off`). |
| `routes-restates-uses` | warn | A service names the same resolved target in routes_to and uses. The warning identifies each uses entry to remove because forwarding already states the dependency. Override per-project via .blueprint-lint.yaml. |
| `routes-target-is-library` | warn | A resolved forwarding target states kind library. Applies to service and infrastructure resource routes. An absent kind is not inferred. Override per-project via .blueprint-lint.yaml. |
| `use-case-step-order` | error | A use case's main scenario must have unique local step ids and acyclic precedence. Omitted after uses the preceding source occurrence; an explicit array replaces that edge. All explicit targets must name steps of this scenario. Optional participation and repetition never remove graph errors. Rule references are checked by the existing reference validator. |
| `leverage-point-migration-back-reference` | warn | A leverage point names migrations through the deprecated `migration_refs` list instead of stating the link on the migration in `leverage_refs`. Each warning names the migration and whether to add the leverage point there before removing its entry. Override per project via .blueprint-lint.yaml. |
| `operation-supersedes-cycle` | warn | An operation names itself in `supersedes`, or a chain of `supersedes` entries returns to the operation it started from, including operations retained in a removal's `before` data. The finding names the cycle once from its lowest id and attaches history-only cycles to their migration. Override per project via .blueprint-lint.yaml. |
| `work-item-delivers-closed-migration` | warn | an active work item names a cancelled or rolled-back migration in `delivers_migrations` |
| `work-item-migration-state-disagrees` | warn | a migration and the active work items that deliver it have conflicting lifecycle states |

The adapter maps `BlueprintModel → CheckableModel` (`term`→`name`, plane derived from the layer
prefix, `validates`→`validated-by`, `question_answered_by`→`answered-by`). Output is now ordered
deterministically by `(rule, id)`; the set of findings on the example models is unchanged.

## Configuration

`.blueprint-lint.yaml` (same `{ rules: { <id>: severity } }` shape; consumed directly as the
engine's `CheckerConfig`):

```yaml
rules:
  orphan-entities: warn
  missing-causal-links: error
  aggregate-root-signals: off
```

Severities: `error` (fails), `warn`, `info`, `off`.

## CLI Options & Exit Codes

| Flag | Description |
|------|-------------|
| `<path>` | blueprint directory (positional; default `.blueprint/v2.8`) |
| `--config`, `-c` | path to `.blueprint-lint.yaml` (auto-detected in cwd otherwise) |
| `--list` | list available rules and exit |
| `--help`, `-h` | show help |

| Code | Meaning |
|------|---------|
| 0 | passed (warnings/info may be present) |
| 1 | failed (≥ 1 error-severity issue) |
| 2 | runner error (missing directory, invalid config) |

## Layout

| File | Responsibility |
|------|----------------|
| `cli.ts` | thin entry point — load model, adapt, run, format (compiled to `dist/cli.js`) |
| `adapter.ts` | `BlueprintModel` → engine `CheckableModel` |
| `rules/*.yaml` | the declarative rule packs the CLI loads (inventory: the Rules table above) |
| `adapter.test.ts` | adapter unit test (field mapping, plane derivation, relation renames) |
| `undeclared-exchange` | warn | every pair of contexts whose contracts carry operations between them has a dependency declared, either way round - the contracts say how two contexts are connected, and only an author says on whose terms |
| `dependency-direction-disagreement` | warn | a declared dependency runs the way its operations do; declared one way with every operation flowing the other is a contradiction rather than a silence, and one of the two statements is wrong |
| `unevidenced-dependency` | info | reports a declared dependency no contract evidences; info because most are real coupling the contract surface cannot describe yet - a shared store, a file drop, a scheduled job - rather than a stale entry |
| `restated-coupling` | warn | a `coupling` is declared only where the contracts cannot reach the pair; where they can they compute it already, and carry the direction, the operations and the broker with it. The finding names both the declared word and the computed one, so agreement and contradiction are one finding with one fix - delete the declaration. An error on the next major line |
| `dangling-relation-endpoint` | warn | every relation's source and target resolve to an entity the model holds, including the `Missing` placeholder |
| `operation-outside-every-contract` | info | every command or query that states how it is reached is named by at least one service contract, in any role |
| `process-end-state-unreachable` | warn | every end state a process declares is produced by an operation one of its own activities runs |
| `process-end-state-unattached` | info | reports each process end state with no activity attached through `from` or the end convention; a `from` id attaches only when it names exactly one activity of that process. One finding per process; silent before v2.8 and for processes without activities |
| `process-listed-order-against-causality` | warn | reports a v2.8 process running in listed order when a main-path activity reacts to an event produced only later in the list, or adjacent main-path activities react to the same event; one finding per process. State `next` links or correct the listed order |
| `process-starts` | error | each alternative start in a process's `triggers` names exactly one activity of its own process by its exact id; a missing, malformed, undeclared, foreign or ambiguous target is reported with the start and its source path. A single `trigger` keeps its own start routing |
| `sent-event-without-receiver` | warn | every integration event a contract `send`s is `receive`d by at least one other contract |
| `use-case-step-action-operation-disagrees` | warn | a use-case step naming both a UI action and an operation agrees with that action's `triggers_operations` |
| `use-case-step-action-screen-disagrees` | warn | a use-case step naming both a UI action and a screen agrees with that action's own `screen` |
| `nav-via-action-screen-disagrees` | warn | a navigation naming `via_action` starts `from` the screen that action belongs to |
| `imports-target-not-library` | warn | every service a service names in `imports` is a library when it states a `kind`; a running kind there is a runtime dependency in the wrong list, or a library whose `kind` misstates it |
| `uses-target-is-library` | warn | no service a service names in `uses` states `kind: library`; a library is built into the service, so the item belongs in `imports` |
| `uses-restates-contract` | info | a `uses` item the service's contracts already state - an operation it calls, receives or consumes that the named service exposes, sends or provides - can be deleted, since the contracts carry the operations, direction and transport |
| `imports-cycle` | warn | no service's `imports` lead back to itself; one finding per cycle group, listing its members and one cycle through them. A cycle among `uses` edges is not reported |
| `operation-exposed-by-many` | info | reports an operation three or more services provide through a contract's `expose`, `send` or `provide`, in any contract kind, naming the services; a service listing it under two kinds counts once |
| `operation-realizes-two-capabilities` | info | reports an operation realized by capabilities containing at least one pair outside a direct L1 parent/L2 child relationship, through listings or effective module attribution; names up to eight capabilities and their attribution origins so the overlap can be confirmed |
| `assumption-unplaced` | info | reports an assumption that names nothing it bears on: no `affects` edge, no `risk_refs`, no decision citing it, and no goal naming it in `assumption_refs`. An owner says who confirms the assumption, not what depends on it, so ownership does not place it |
| `test-case-act-not-validated` | warn | reports a test case whose act, `when.operation`, invokes an operation the case does not list under `validates.operations`; the act is not coverage, so the operation reads untested by the case. The two references are compared after resolution, so a typed id and a `domain:key` agree, and an operation reached only through a validated use case's or process's steps is still reported. Fix by adding the operation to `validates.operations`, or by correcting the act |
| `test-case-given-carries-notes` | warn | reports a test case whose `given.description` names code (`::`, a source file, a call, a class ending in a code role such as `Handler`), carries a review remark (a dated correction, a sentence opening with `Note`, a TODO marker) or runs past 250 characters; the precondition is what a tester sets up, and the rest belongs in `note` |
| `contract-broker-id-superseded` | warn | reports a messaging contract that names its broker with `brokerId`, the free string `broker_ref` supersedes; the string resolves to nothing in the model, so nothing connects the contract to the broker the infrastructure declares. Fix by declaring the broker as an infrastructure resource with `kind: broker` and naming it with `broker_ref` |
| `broker-ref-target-not-a-broker` | warn | reports an infrastructure resource that a messaging contract names as its broker (`broker_ref`) while its `kind` is not `broker`, once per resource, naming the contracts that point at it. Either the contracts name the wrong resource, such as a queue the broker hosts, or the resource is a broker described as something else; fix by setting `kind: broker` on it, or by pointing the contracts at the broker that hosts it |
| `message-queue-unread` | warn | reports a queue channel (`kind: queue`) from which nothing in the model receives a message: no contract names it as its `subscription.channel_ref` and receives the operations bound to it, and no contract receives an operation sent to the queue directly. Fix by naming the queue in the consuming contract's subscription and listing what it receives under `receive:`, or by removing the queue |
| `message-channel-mismatch` | warn | reports a message channel named in a way its own declaration contradicts: an operation names a `queue` channel through `exchange.topic.channel_ref` or a `topic` channel through `exchange.queue.channel_ref`, a contract names a `topic` channel as its subscription, or an operation travels on the channel over a protocol its `bindings` do not declare. Once per channel, naming every disagreeing reference |
| `translation-target-not-internal` | warn | reports an operation whose `translates` does not pair a published integration event with unpublished domain events of its own context: an entry names an operation that is not an event, an event of another context, or an event that is itself published; or the operation carrying `translates` is not an event, or is an event nothing publishes, which is how a pair written on the domain event instead of the integration event shows. Once per operation, naming every disagreeing entry |
| `decision-accepted-without-decision-maker` | warn |
| `decision-date-unknown` | warn |
| `decision-landed-without-evidence` | info |
| `decision-supersedes-contradiction` | info |
| `message-missing-payload` | warn |
| `message-payload-without-example` | warn |
| `telemetry-flow-target-without-role` | warn |
| `telemetry-stream-not-in-target` | error |
| `telemetry-stream-signal-mismatch` | error |
| `telemetry-collector-output-without-inputs` | info |
| `telemetry-fed-by-not-incoming` | error |
| `telemetry-fed-by-signal-mismatch` | error |
| `telemetry-route-crosses-environments` | error |
| `telemetry-as-is-route-over-planned-parts` | warn |
| `telemetry-convention-change-without-transform` | warn |
| `telemetry-endpoint-not-in-environment` | warn |
| `telemetry-tail-into-gateway` | warn |
| `telemetry-legacy-sink-unmatched` | error |
| `telemetry-instrumentation-not-imported` | warn |
| `telemetry-viewer-queries-non-store` | warn |
| `telemetry-viewer-stream-not-in-store` | error |
| `telemetry-viewpoint-viewer-without-role` | warn |
| `concept-cardinality` | warn |
| `service-runs-in-invalid` | error |
| `service-library-runs-in` | warn |
| `resource-container-invalid` | error |
| `action-component-not-on-screen` | warn | Check whether an action's component is placed directly or through containment on its screen. |
| `activity-capability-unstated` | info | Activities of a process state no capabilities. An activity names the capabilities it uses in `capabilities`, with or without an operation, so manual work can state them too. Where its list is absent or empty, a capability footprint of the process stands in the capabilities that realize the activity's operations and marks them derived, and an activity with no operation contributes none. Every activity that states none is reported, whether or not its operations reach a capability, so the stated coverage of a process is countable. This is information, not a defect: state `capabilities` on the activity to close the gap. Read from the model builder's end attachments, so it speaks only of a model on the v2.8 line whose process lists activities; on an older line, and on a process with no activities, it is silent. One finding per process, naming each activity that states none. Override per-project via .blueprint-lint.yaml (e.g. `activity-capability-unstated: off`). |
| `activity-cause-without-route` | warn | A declared causal link between operations in different process activities should have a route through the activity graph. A direct, indirect or shared-activity occurrence can carry the cause. The check reports absence only where all candidate source routes resolve. |
| `activity-gateway-without-branches` | warn | An outgoing gateway relates multiple branches. A gateway on a nonterminal activity without a second outgoing branch has no choice to coordinate. Join declarations have separate rules. |
| `activity-join-single-predecessor` | warn | A process activity states a `join.mode` and has fewer than two distinct predecessors. A join says how incoming branches converge. An `and` join waits for every branch, an `xor` join continues on exactly one, and an `or` join waits for the branches that were taken. Each predecessor counts once, even if it names the joining activity more than once. Only stated links count. Listing the activities in order supplies no link for this check. Remove the join when the activity has a single route in, or state the missing incoming links if several branches converge there. One finding per process names every affected activity and its stated predecessors. Override per-project via .blueprint-lint.yaml (e.g. `activity-join-single-predecessor: off`). |
| `activity-step-action-disagrees` | warn | A process activity step names a UI action whose screen or triggered operations disagree with the step's own screen or operation. A missing optional field alone is silent. |
| `activity-use-case-process-unlisted` | warn | An activity places a use case whose `processes` does not name the activity's process. An activity names the use cases whose path runs through it in `use_cases`; a use case placed there is a path of the process that contains the activity, so its own `processes` names that process, also when the activity calls a subprocess. Two statements that disagree are reported, including a use case that lists no processes at all. References compare by the entity they resolve to. A use case that names a process without being placed on any of its activities is silent, and so is a process that places use cases on some activities and not others. Read from the model builder's end attachments, so it speaks only of a model on the v2.8 line. One finding per process, naming each activity and use case pair. Fix it by naming the process in the use case's `processes`, or by removing the use case from the activity. Override per-project via .blueprint-lint.yaml (e.g. `activity-use-case-process-unlisted: off`). |
| `binding-ambiguous-winner` | warn | Equally specific bindings for a service need and environment yield different effective values. Align those values or give the intended selection a distinct scope. |
| `capability-level-disagrees` | warn | A capability or feature with a known hierarchy depth declares that depth as its level. |
| `capability-parentage-conflict` | warn | A capability or feature declaration has one placement across the complete model. |
| `capability-realization-unresolved` | warn | A capability subtree with an explicit realization claim has a resolved operation or a realizing context explicitly served by a resource with existing IaC evidence. |
| `capability-stream-disagrees` | warn | Each resolved capability value_stream_refs claim agrees with the union of the named stream's stage capability lists. |
| `code-ref-path-invalid` | warn | A code reference should name a repository-relative path. This check compares only the written text. Existence and containment beneath a repository root are checked when a reader opens a file. |
| `context-owner-ambiguous` | warn | A context has more than one distinct resolved accountable owner at the same precedence. Several contexts can have the same owner. An explicit owner overrides the inherited default. |
| `contract-counterpart-transport-mismatch` | warn | A contract calls a resolved operation over a transport that none of its modeled providers offers. The presence of at least one provider on another transport establishes the discrepancy. An operation with explicitly external execution can have a provider outside the model. |
| `coverage-claimed-not-owned` | warn | A screen or operation example names a declared test case, but the test case has no resolved validates link to the requirement. User stories are exempt because validates has no user story field. Unresolved references are handled by validation. |
| `dependency-direction-unstated` | warn | A resolved dependency with a directional relationship should state which context supplies the other. Peer, shared-kernel, partnership and separate-ways relationships need no polarity. |
| `external-actor-staffing` | warn | Leave staffed_by absent for an actor explicitly classified as external. The organization may still own the actor definition. |
| `goal-kpi-backlink-disagrees` | warn | A goal names a KPI whose stated goal resolves to a different declaration. Either side may state a link on its own. |
| `idempotency-key-without-guarantee` | warn | A request key is meaningful when the operation guarantees idempotency. An explicit denial conflicts with the key. An absent guarantee needs clarification. |
| `implementation-evidence-mixed` | warn | Positive implementation references and references documenting an implementation gap make different claims about the same element. Use wip to state partial implementation explicitly. |
| `inquiry-history-conflict` | warn | The current recipient appears in the handoff history, or stated handoff dates are out of order. Compare typed references first and use exact names for two name-only entries. |
| `inquiry-resolution-disagrees` | warn | When status and the legacy resolved boolean are both stated, resolved must agree with the status. Boolean-only inquiries can still express legacy resolution. |
| `leverage-dependency-cycle` | warn | A leverage point is its own prerequisite, directly or through other leverage points. Report one warning per component using resolved dependent-to-prerequisite edges. |
| `lifecycle-isolated-state` | warn | A lifecycle state has no valid incoming or outgoing owned transition. |
| `lifecycle-outgoing-terminal` | warn | An owned transition leaves a state the concept declares terminal. |
| `lifecycle-transition-wrong-owner` | warn | A listed transition declares a different concept as its owner. |
| `lifecycle-unknown-initial-state` | warn | The initial state must belong to this concept’s lifecycle vocabulary. |
| `lifecycle-unknown-terminal-state` | warn | Each terminal state must belong to this concept’s lifecycle vocabulary. |
| `lifecycle-unknown-transition-from` | warn | The source state must belong to the transition owner’s lifecycle vocabulary. |
| `lifecycle-unknown-transition-to` | warn | The destination state must belong to the transition owner’s lifecycle vocabulary. |
| `lifecycle-unreachable-state` | warn | A state cannot be reached from the valid initial state along valid owned transitions. |
| `message-channel-broker-disagrees` | warn | A contract and the queue explicitly selected by its subscription name different resolved brokers. The comparison requires broker references on both declarations and a typed channel link from the subscription. |
| `migration-delivering-team-not-executing` | info | A roadmap work item names a migration in `delivers_migrations` and is owned by a team that neither is the migration's accountable team (`owned_by.team`) nor executes it (`executed_by`). Either the team does part of the migration's work and belongs in its `executed_by`, or the work item is owned by the wrong team. A migration with no `executed_by` is executed by its accountable team. Nothing is reported where the work item names no team owner, or where the migration names no accountable team and no executing team. One finding per work item. Override per project via .blueprint-lint.yaml (e.g. `migration-delivering-team-not-executing: off`). |
| `migration-executed-only-by-owner` | info | A migration lists only its accountable team in `executed_by`. An absent list already says that the accountable team carries the migration out alone, so the list adds nothing; remove it, or add the other teams that do part of the work. Reads migration documents and register entries. One finding per migration. Override per project via .blueprint-lint.yaml (e.g. `migration-executed-only-by-owner: off`). |
| `operation-effect-conflict` | warn | Queries are read-only with respect to business data. A pure operation promises no side effects, including explicitly declared writes. |
| `operation-responses-without-success` | warn | A nonempty response list should include a successful outcome. An operation that intentionally returns only failures can declare the exact operation tag `failure-only`. |
| `ordering-parallel-without-step` | warn | The parallel flag qualifies operations sharing a numbered step. The explicit can_parallel_with peer list can state concurrency independently. |
| `ordering-precedence-conflict` | warn | Resolved requires and enables links impose execution precedence. A precedence cycle or an explicit concurrency claim that contradicts precedence cannot hold under the same execution conditions. Unconditional and identically guarded constraints can be combined. |
| `organization-inverse-duplicate` | warn | The same supply relationship is declared on both parties for the same subject. Compare supplier_to and customer_of by their oriented pair of canonical parties and about. |
| `parallel-join-unmatched` | warn | The resolved activity branches of an AND split have no common AND join. Incomplete routes and branches that can terminate the whole process leave the result uncertain. |
| `parallelism-status-disagrees` | warn | A parallelism opportunity's legacy implemented flag and its richer implementation status should agree when both state whether it currently exists. A missing or unclear status leaves that comparison open. |
| `party-relation-consistency` | warn | A cycle of subsidiary_of relationships claims that parties own one another, directly or indirectly. Report once per circular group of canonical parties. Reciprocal dependencies and distinct commercial relationships are allowed. |
| `policy-context-direction` | warn | A policy binding across two resolved contexts needs a compatible relationship. The reacting context can be downstream or the pair can be unranked. Declared relationships take precedence over relationships inferred from traffic or service imports. |
| `process-activity-unreachable` | warn | Every activity should be reachable by following process routes from at least one start. The check follows resolved successors and valid list-order continuations around loops. An unresolved start or reachable successor leaves reachability uncertain. |
| `process-end-source-unresolved` | warn | Each explicitly attached end source should name one activity in the same process. Unresolved sources can occur alongside valid sources, even on an attached end. |
| `process-join-unsatisfiable` | warn | An AND join cannot receive both incoming branches of a closed XOR diamond. This check requires a single entry to the fork, two exclusive activities with one route each to the join, and no other incoming route to either activity or the join. |
| `process-operation-lane-conflict` | warn | Explicit lane assignments for a resolved operation should agree. A process-level operation assignment applies to its occurrences, and may conflict with an explicitly placed activity. |
| `process-operation-unplaced` | warn | A process can place its local produced operations in an activity. Where the process declares lanes, it can assign a held operation directly or through its activity. Published events and documents with a declared transfer may legitimately leave the process without a local activity. |
| `produces-target-kind` | warn | A command's produces.operations list conventionally names events or documents. Reference validation handles unresolved targets separately. |
| `production-mode-targets` | warn | An explicit one_of production choice needs at least two distinct resolved operation targets. Aliases that resolve to the same operation count once. |
| `protobuf-contract-without-method` | warn | A Protocol Buffers contract lists neither an exposed nor a called RPC. The model does not supply an RPC surface for the contract. The source declaration determines whether the file also defines a service. |
| `received-without-publisher` | warn | A received operation has no modeled messaging publisher. Look for an actual send of the resolved operation. An operation declaring `task_type: external` states third-party execution and may have a publisher outside the model. |
| `retention-total-shorter` | warn | A store's or stream's total retention includes its interactive period. Hours, days and weeks can be compared with each other. Compare calendar years only with calendar years. |
| `roadmap-buffer-before-end` | warn | The authored buffer ends before the work item's committed end. Equal bounds are allowed. |
| `roadmap-precedence-cycle` | warn | Resolved roadmap prerequisites contain a cycle, regardless of authored dates. Report one finding per strongly connected component of finish-to-start edges. |
| `roadmap-prerequisite-overlap` | warn | A resolved prerequisite finishes after the dependent's known start or milestone target. Applies to milestone dependencies and work-item depends_on. Equal bounds are allowed. |
| `roadmap-span-invalid` | warn | The authored work item ends before it starts. Only comparable calendar or same-roadmap sprint bounds are checked. Explicit dates override sprint values independently. |
| `roadmap-sprint-without-cadence` | warn | Sprint endpoints need a roadmap cadence unless overridden by explicit dates. |
| `root-component-uses-slice-component` | warn | Report product-wide components that contain or depend on components declared in a slice. |
| `separate-ways-with-traffic` | warn | A separate-ways declaration says the contexts go their own ways. Contract operation traffic between those same contexts in either direction contradicts the declaration. |
| `stream-kpi-goal-disjoint` | warn | A stream's KPI names a goal outside its resolved goal list. Indirect measures are allowed. |
| `subfunction-not-included` | info | A use case is marked `goal_level: subfunction` and no use case includes it. A subfunction supports a user goal and is usually reached through another use case's `includes`. Only an `includes` that resolves to this use case from a declared use case counts; an `extends` does not, because extending adds behaviour under a condition. Silent where `goal_level` is absent or names another level. This is information, not a defect: name the use case in the `includes` of the use case it supports, or state the level it has. Override per-project via .blueprint-lint.yaml (e.g. `subfunction-not-included: off`). |
| `subprocess-recursion` | warn | A process can call another process, but a chain of resolved calls that returns to the original process recurses when expanded. Each call that participates in a cycle is named. |
| `superseded-decision-still-live` | warn | A decision still has a live status after a resolved successor reached agreement. Either replacement link form can establish the same pair. |
| `trigger-outside-start` | warn | The first-listed fallback starts a process before the activity that holds its legacy trigger operation. Check every resolved entry and report the authored places that hold the trigger. |
| `visual-component-contains-and-depends` | warn | Report targets that the same visual component both contains and depends on. |
| `visual-component-depends-on-cycle` | warn | Report one finding per dependency cycle's strongly connected component with two or more members. |
| `visual-component-promotion-candidate` | info | Suggest promotion when a slice component is placed on screens from at least two other slices. |
| `visual-component-supersedes-cycle` | warn | A component cannot be its own successor through a chain of replacements. Each resolved replacement cycle is reported once. The validator handles direct self-references. |
| `visual-component-unplaced` | warn | Report components with no direct or nested screen placement. Future components are exempt. |
| `work-item-after-milestone` | warn | The authored work item ends after the known target date of its resolved release milestone. Work finishing on the target date is allowed. |

## Custom rules

Add a YAML rule pack under `rules/`, or for logic the DSL can't express, use the engine's
TypeScript escape hatch (`check.custom`) — see the package's `docs/extension-rules.md`.
