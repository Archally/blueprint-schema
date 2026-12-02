import type { Entity, Relation } from '../../model/types.js';
import { indexDeclarations, resolveReference, type RefDeclaration, type RefIndex } from './refResolution.js';
import { companionEvidence, declarationOrigin, declarationRelationId, linkWitness, localEvidence } from './linkEvidence.js';
import { ENTITY_TYPE } from '../../model/entityTypes.js';
import { RELATION_TYPE } from '../../model/relationTypes.js';

/**
 * Extract v2.7.7 infrastructure relations from the entity list.
 *
 * Emits (unresolvable targets are dropped silently — no Missing placeholders, mirroring
 * `extractRgRelations`; dangling typed refs are a validation-layer concern):
 *
 *   InfraResource --resource_owner_team-->  Team          (resource.owner.team, a free-string NAME)
 *   InfraResource --{hosted_on|connects_to|depends_on|attaches_to|routes_to}--> InfraResource
 *                                                          (resource.relations[], TOSCA; target
 *                                                           may be in another environment/substrate
 *                                                           for a hybrid network-link)
 *   InfraResource --routes_to-->           Service       (exact declared service id)
 *   InfraResource --realizes_type-->        ResourceType  (resource.type_ref)
 *   Binding       --binds-->                Environment   (binding.environment_ref)
 *   Binding       --binds-->                InfraResource (binding.resource_ref)
 *   Binding       --realizes_type-->        ResourceType  (binding.type_ref)
 *   Service       --needs-->                ResourceType  (service.needs[].type_ref, abstract intent)
 *   Service       --uses_resource-->        InfraResource (service.resource_refs[], concrete intent)
 *   Contract      --contract_broker-->      InfraResource (a messaging contract's broker_ref)
 *   Contract      --contract_store-->       InfraResource (a shared-data contract's store_ref)
 *   Service       --deployed_in_environment-> Environment (service.servers[].environment, where the
 *                                                          server names one by id; a NAME builds no
 *                                                          edge - see the note below)
 *   DeploymentTier--contains-->             InfraResource (tier.resource_refs[] typed + legacy
 *                                                          tier.services[] same-file matches)
 *   Service       --deployed_in_tier-->     DeploymentTier(legacy tier.services[] cross-file service)
 *   InfraResource --grouped_in-->           DeploymentScope(resource.scope_ref — management grouping,
 *                                                          the NON-TOSCA counterpart to hosted_on
 *                                                          placement; a resource can be both, SD2/SD4)
 *   DeploymentScope--nested_in-->           DeploymentScope(scope.parent — subscription→resource-group)
 *   Environment   --targets_scope-->        DeploymentScope(environment.target_scope.ref, promoted inline)
 *   TelemetryFlow --telemetry_source-->     Service | InfraResource (flow.source)
 *   TelemetryFlow --telemetry_target-->     InfraResource (flow.target)
 *   TelemetryFlow --telemetry_lands_in-->   TelemetryStream (flow.stream_ref)
 *   TelemetryFlow --telemetry_fed_by-->     TelemetryFlow (flow.fed_by[]: outgoing hop to each input)
 *   TelemetryFlow --telemetry_overlaps-->   TelemetryFlow (flow.capture.overlap.flow_refs[])
 *   TelemetryFlow --telemetry_convention--> LogConvention (flow.convention_ref)
 *   TelemetryFlow --telemetry_instrumentation--> Package | Service (flow.instrumentation_refs[])
 *   TelemetryFlow --telemetry_carries-->    Metric (flow.carries[]; an OBS### id builds no edge)
 *   TelemetryFlow --telemetry_in_environment--> Environment (flow.environment_refs[])
 *   TelemetryStream --telemetry_stream_in_store--> InfraResource (the store that declares it)
 *   InfraResource --viewer_queries-->       InfraResource | TelemetryStream (telemetry_roles.viewer.queries[])
 *   TelemetryViewpoint --viewpoint_viewer--> InfraResource (viewpoint.viewer_refs[])
 *   TelemetryViewpoint --viewpoint_actor-->  Actor (viewpoint.concerns[].actor_refs[])
 *   TelemetryViewpoint --viewpoint_indicator--> Metric | SLO | KPI (viewpoint.indicator_refs[])
 *   LogConvention --log_convention_supersedes--> LogConvention (convention.supersedes)
 *
 * `hosted_on` (InfraResource→InfraResource) is the canonical PLACEMENT edge; `contains`
 * (DeploymentTier→InfraResource) is a grouping VIEW — distinct types, so a resource that is
 * both `hosted_on` a host and listed in a tier is never double-counted (G8).
 *
 * ResourceType (RT###) entities are catalog-sourced (profile files, not project models); until
 * profiles load through core, `needs`/`realizes_type` targeting RT### resolve to nothing and are
 * dropped. The edge logic is ready and lights up automatically once RT entities exist.
 *
 * WHICH MISSES GET A PLACEHOLDER, and why none of them are here. A placeholder exists for a target
 * the VALIDATOR cannot check: `archDependencies` builds one because a context dependency names a
 * context by NAME, and a name is not a reference the walk resolves. Everything this extractor reads
 * is a typed ref, so a miss is already a cross-reference error with a file and a location - a
 * placeholder would be the same fact told twice, in a vocabulary that reads like model content.
 * `servers[].environment` inherits the rule on both of its forms: as an `ENV###` it is a typed ref
 * the walk resolves, and as a name it is not a reference at all, so neither shape earns one.
 */

/**
 * The typed environment id, as `metamodel.schema.yaml#/$defs/environment_ref` states it. A server's
 * `environment` accepts this, a name from a small vocabulary, or an `x-` prefixed name, and only the
 * first is a reference: matching here is what tells the three apart.
 */
const ENVIRONMENT_ID = /^([a-z][a-z0-9-]*\.)?ENV\d{3,}$/;

const TOSCA_RELATION: Record<string, string> = {
  hosted_on: RELATION_TYPE.HostedOn,
  connects_to: RELATION_TYPE.ConnectsTo,
  depends_on: RELATION_TYPE.DependsOn,
  attaches_to: RELATION_TYPE.AttachesTo,
  routes_to: RELATION_TYPE.RoutesTo,
};

/** Entities of one type, indexed by the id string each was declared with. */
class EntitiesById {
  private readonly declarations: RefDeclaration[] = [];
  private readonly byHandle = new Map<string, Entity>();
  private index: RefIndex | null = null;

  add(entity: Entity, declaredId = entity.displayId): void {
    this.declarations.push({ id: declaredId, handle: entity.id });
    this.byHandle.set(entity.id, entity);
    this.index = null;
  }

  /** The one entity declared with exactly this string; none when no entity or several do. */
  resolve(ref: string): Entity | undefined {
    this.index ??= indexDeclarations(this.declarations);
    const resolution = resolveReference(this.index, ref);
    return resolution.status === 'resolved' ? this.byHandle.get(resolution.handle) : undefined;
  }
}

/**
 * Match a typed ref by the shared resolution function. A scope prefix is part of the id, so
 * `platform.IR001` does not match an `IR001`, and a string several entities declare matches none.
 */
function resolveByRef(index: EntitiesById, ref: string): Entity | undefined {
  return index.resolve(ref);
}

/** The non-empty strings of a list field; anything else reads as no list. */
function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item !== '') : [];
}

export function extractInfrastructureRelations(entities: Entity[]): Relation[] {
  const relations: Relation[] = [];

  const teamByDisplayId = new EntitiesById();
  const contextByDeclaredId = new EntitiesById();
  const serviceByDisplayId = new EntitiesById();
  const infraByDisplayId = new EntitiesById();
  const routingTargets = new EntitiesById();
  const envByDisplayId = new EntitiesById();
  const resourceTypeByDisplayId = new EntitiesById();
  const scopeByDisplayId = new EntitiesById();
  const infraByFileAndDisplayId = new Map<string, Map<string, Entity>>();
  const flowByDisplayId = new EntitiesById();
  const streamByDisplayId = new EntitiesById();
  const conventionByDisplayId = new EntitiesById();
  const telemetrySources = new EntitiesById();
  const instrumentationTargets = new EntitiesById();
  const actorByDisplayId = new EntitiesById();
  const metricByDisplayId = new EntitiesById();
  const indicatorTargets = new EntitiesById();

  for (const e of entities) {
    switch (e.type) {
      case ENTITY_TYPE.Team:
        teamByDisplayId.add(e);
        break;
      case ENTITY_TYPE.Context:
        if (typeof e.data?.id === 'string') {
          if (e.data.id.length > 0) {
            contextByDeclaredId.add(e, e.data.id);
          }
        }
        break;
      case ENTITY_TYPE.Service:
        serviceByDisplayId.add(e);
        if (typeof e.data?.id === 'string') {
          routingTargets.add(e, e.data.id);
          telemetrySources.add(e, e.data.id);
          instrumentationTargets.add(e, e.data.id);
        }
        break;
      case ENTITY_TYPE.Package:
        instrumentationTargets.add(e);
        break;
      case ENTITY_TYPE.Actor:
        actorByDisplayId.add(e);
        break;
      case ENTITY_TYPE.Metric:
        metricByDisplayId.add(e);
        indicatorTargets.add(e);
        break;
      case ENTITY_TYPE.SLO:
      case ENTITY_TYPE.KPI:
        indicatorTargets.add(e);
        break;
      case ENTITY_TYPE.TelemetryFlow:
        flowByDisplayId.add(e);
        break;
      case ENTITY_TYPE.TelemetryStream:
        streamByDisplayId.add(e);
        break;
      case ENTITY_TYPE.LogConvention:
        conventionByDisplayId.add(e);
        break;
      case ENTITY_TYPE.Environment:
        envByDisplayId.add(e);
        break;
      case ENTITY_TYPE.ResourceType:
        resourceTypeByDisplayId.add(e);
        break;
      case ENTITY_TYPE.DeploymentScope:
        scopeByDisplayId.add(e);
        break;
      case ENTITY_TYPE.InfraResource: {
        infraByDisplayId.add(e);
        routingTargets.add(e);
        telemetrySources.add(e);
        const file = e.fileOrigin ?? '';
        if (!infraByFileAndDisplayId.has(file)) infraByFileAndDisplayId.set(file, new Map());
        infraByFileAndDisplayId.get(file)!.set(e.displayId, e);
        break;
      }
    }
  }

  const emitted = new Set<string>();
  const push = (source: Entity, type: string, target: Entity, data?: Record<string, unknown>, selector?: string) => {
    const id = selector ? declarationRelationId(source, selector, type) : `${source.id}--${type}--${target.id}`;
    if (emitted.has(id)) return;
    emitted.add(id);
    relations.push({
      id,
      source_entity_id: source.id,
      target_entity_id: target.id,
      type,
      ...(data ? { data } : {}),
      ...(selector ? { origin_ref: declarationOrigin(source, selector) } : {}),
    });
  };

  for (const e of entities) {
    const data = (e.data as Record<string, unknown> | undefined) ?? {};

    if (e.type === ENTITY_TYPE.InfraResource) {
      // owner.team → Team
      const owner = data.owner as Record<string, unknown> | undefined;
      const teamRef = owner?.team as string | undefined;
      if (teamRef) {
        const team = teamByDisplayId.resolve(teamRef);
        if (team) push(e, RELATION_TYPE.ResourceOwnerTeam, team);
      }

      // Only routes_to admits a service endpoint; other verbs retain resource-only resolution.
      const rels = data.relations as Array<Record<string, unknown>> | undefined;
      if (Array.isArray(rels)) {
        for (const [occurrence, rel] of rels.entries()) {
          const relType = TOSCA_RELATION[rel.type as string];
          const targetRef = rel.target as string | undefined;
          if (!relType || !targetRef) continue;
          const targetIndex = relType === RELATION_TYPE.RoutesTo ? routingTargets : infraByDisplayId;
          const target = resolveByRef(targetIndex, targetRef);
          if (target) {
            const outputs = target.type === ENTITY_TYPE.InfraResource ? rel.outputs : undefined;
            push(e, relType, target, { ...localEvidence(rel), ...(Array.isArray(outputs) ? { outputs } : {}) }, `relations[occurrence=${occurrence}]`);
          }
        }
      }

      // type_ref → ResourceType
      const typeRef = data.type_ref as string | undefined;
      if (typeRef) {
        const rt = resolveByRef(resourceTypeByDisplayId, typeRef);
        if (rt) push(e, RELATION_TYPE.RealizesType, rt);
      }

      // scope_ref → DeploymentScope (management grouping; distinct from hosted_on placement, SD2)
      const scopeRef = data.scope_ref as string | undefined;
      if (scopeRef) {
        const scope = resolveByRef(scopeByDisplayId, scopeRef);
        if (scope) push(e, RELATION_TYPE.GroupedIn, scope);
      }

      // serves_context_refs[] -> Context (explicit container responsibility, with witness)
      const servesContextRefs = data.serves_context_refs;
      if (Array.isArray(servesContextRefs)) {
        for (const ref of servesContextRefs) {
          if (typeof ref !== 'string') {
            continue;
          }
          if (ref.length === 0) {
            continue;
          }
          const ctx = resolveByRef(contextByDeclaredId, ref);
          if (!ctx) {
            continue;
          }
          const id = `${e.id}--${RELATION_TYPE.ResourceServesContext}--${ctx.id}`;
          if (emitted.has(id)) {
            continue;
          }
          emitted.add(id);
          const selector = `serves_context_refs[target=${encodeURIComponent(ref)}]`;
          relations.push({
            id,
            source_entity_id: e.id,
            target_entity_id: ctx.id,
            type: RELATION_TYPE.ResourceServesContext,
            origin_ref: declarationOrigin(e, selector),
            data: {
              declaration_sources: servesContextRefs.flatMap((target, occurrence) => target === ref
                ? [linkWitness(e, `${selector}[occurrence=${occurrence}]`, {})]
                : []),
            },
          });
        }
      }

      // telemetry_roles.viewer.queries[] → the store, or the named streams of it
      const viewer = (data.telemetry_roles as Record<string, unknown> | undefined)?.viewer as
        Record<string, unknown> | undefined;
      const queries = viewer?.queries as Array<Record<string, unknown>> | undefined;
      if (Array.isArray(queries)) {
        for (const query of queries) {
          const storeRef = query?.store_ref;
          if (typeof storeRef === 'string') {
            const store = resolveByRef(infraByDisplayId, storeRef);
            if (store) push(e, RELATION_TYPE.ViewerQueries, store);
          }
          for (const streamRef of strings(query?.stream_refs)) {
            const stream = resolveByRef(streamByDisplayId, streamRef);
            if (stream) push(e, RELATION_TYPE.ViewerQueries, stream);
          }
        }
      }
    }

    if (e.type === ENTITY_TYPE.TelemetryStream) {
      const storeRef = data._store;
      if (typeof storeRef === 'string') {
        const store = resolveByRef(infraByDisplayId, storeRef);
        if (store) push(e, RELATION_TYPE.TelemetryStreamInStore, store);
      }
    }

    if (e.type === ENTITY_TYPE.TelemetryFlow) {
      const single: Array<[unknown, EntitiesById, string]> = [
        [data.source, telemetrySources, RELATION_TYPE.TelemetrySource],
        [data.target, infraByDisplayId, RELATION_TYPE.TelemetryTarget],
        [data.stream_ref, streamByDisplayId, RELATION_TYPE.TelemetryLandsIn],
        [data.convention_ref, conventionByDisplayId, RELATION_TYPE.TelemetryConvention],
      ];
      for (const [ref, index, type] of single) {
        if (typeof ref !== 'string') continue;
        const target = resolveByRef(index, ref);
        if (target) push(e, type, target, localEvidence(data));
      }
      const capture = data.capture as Record<string, unknown> | undefined;
      const overlap = capture?.overlap as Record<string, unknown> | undefined;
      const lists: Array<[unknown, EntitiesById, string]> = [
        [data.fed_by, flowByDisplayId, RELATION_TYPE.TelemetryFedBy],
        [overlap?.flow_refs, flowByDisplayId, RELATION_TYPE.TelemetryOverlaps],
        [data.instrumentation_refs, instrumentationTargets, RELATION_TYPE.TelemetryInstrumentation],
        [data.carries, metricByDisplayId, RELATION_TYPE.TelemetryCarries],
        [data.environment_refs, envByDisplayId, RELATION_TYPE.TelemetryInEnvironment],
      ];
      for (const [refs, index, type] of lists) {
        for (const ref of strings(refs)) {
          const target = resolveByRef(index, ref);
          if (target) push(e, type, target);
        }
      }
    }

    if (e.type === ENTITY_TYPE.TelemetryViewpoint) {
      for (const ref of strings(data.viewer_refs)) {
        const viewer = resolveByRef(infraByDisplayId, ref);
        if (viewer) push(e, RELATION_TYPE.ViewpointViewer, viewer);
      }
      const concerns = data.concerns as Array<Record<string, unknown>> | undefined;
      for (const concern of Array.isArray(concerns) ? concerns : []) {
        for (const ref of strings(concern?.actor_refs)) {
          const actor = resolveByRef(actorByDisplayId, ref);
          if (actor) push(e, RELATION_TYPE.ViewpointActor, actor);
        }
      }
      for (const ref of strings(data.indicator_refs)) {
        const indicator = resolveByRef(indicatorTargets, ref);
        if (indicator) push(e, RELATION_TYPE.ViewpointIndicator, indicator);
      }
    }

    if (e.type === ENTITY_TYPE.LogConvention) {
      const supersedes = data.supersedes;
      if (typeof supersedes === 'string') {
        const earlier = resolveByRef(conventionByDisplayId, supersedes);
        if (earlier) push(e, RELATION_TYPE.LogConventionSupersedes, earlier);
      }
    }

    if (e.type === ENTITY_TYPE.DeploymentScope) {
      // parent → DeploymentScope (the subscription→resource-group hierarchy)
      const parentRef = data.parent as string | undefined;
      if (parentRef) {
        const parent = resolveByRef(scopeByDisplayId, parentRef);
        if (parent) push(e, RELATION_TYPE.NestedIn, parent);
      }
    }

    if (e.type === ENTITY_TYPE.Environment) {
      // target_scope.ref → DeploymentScope (promoted inline scope, additive)
      const targetScope = data.target_scope as Record<string, unknown> | undefined;
      const scopeRef = targetScope?.ref as string | undefined;
      if (scopeRef) {
        const scope = resolveByRef(scopeByDisplayId, scopeRef);
        if (scope) push(e, RELATION_TYPE.TargetsScope, scope);
      }
    }

    if (e.type === ENTITY_TYPE.Binding) {
      const envRef = data.environment_ref as string | undefined;
      if (envRef) {
        const env = resolveByRef(envByDisplayId, envRef);
        if (env) push(e, RELATION_TYPE.Binds, env, localEvidence(data), 'environment_ref');
      }
      const resourceRef = data.resource_ref as string | undefined;
      if (resourceRef) {
        const resource = resolveByRef(infraByDisplayId, resourceRef);
        if (resource) push(e, RELATION_TYPE.Binds, resource, localEvidence(data), 'resource_ref');
      }
      const typeRef = data.type_ref as string | undefined;
      if (typeRef) {
        const rt = resolveByRef(resourceTypeByDisplayId, typeRef);
        if (rt) push(e, RELATION_TYPE.RealizesType, rt, localEvidence(data), 'type_ref');
      }
    }

    if (e.type === ENTITY_TYPE.Service) {
      // needs[].type_ref → ResourceType (abstract intent)
      const needs = data.needs as Array<Record<string, unknown>> | undefined;
      if (Array.isArray(needs)) {
        const occurrences = new Map<string, number>();
        for (const need of needs) {
          const typeRef = need.type_ref as string | undefined;
          if (!typeRef) continue;
          const key = String(need.id ?? typeRef);
          const occurrence = occurrences.get(key) ?? 0;
          occurrences.set(key, occurrence + 1);
          const rt = resolveByRef(resourceTypeByDisplayId, typeRef);
          if (rt) push(e, RELATION_TYPE.Needs, rt, localEvidence(need), `needs[id=${encodeURIComponent(key)}][occurrence=${occurrence}]`);
        }
      }
      // resource_refs[] → InfraResource (concrete intent)
      const resourceRefs = data.resource_refs as string[] | undefined;
      if (Array.isArray(resourceRefs)) {
        for (const ref of resourceRefs) {
          const resource = resolveByRef(infraByDisplayId, ref);
          if (resource) {
            const selector = `resource_refs[target=${encodeURIComponent(ref)}]`;
            push(e, RELATION_TYPE.UsesResource, resource, {
              ...companionEvidence(data, 'resource_refs', ref),
              declaration_sources: resourceRefs.flatMap((target, occurrence) => target === ref
                ? [linkWitness(e, `${selector}[occurrence=${occurrence}]`, companionEvidence(data, 'resource_refs', ref))]
                : []),
            }, selector);
          }
        }
      }
      // Each typed server declaration retains its own evidence, even in the same environment.
      const servers = data.servers as Array<Record<string, unknown>> | undefined;
      if (Array.isArray(servers)) {
        for (const [occurrence, server] of servers.entries()) {
          const value = server?.environment;
          if (typeof value !== 'string' || !ENVIRONMENT_ID.test(value)) continue;
          const env = resolveByRef(envByDisplayId, value);
          if (!env) continue;
          push(e, RELATION_TYPE.DeployedInEnvironment, env, localEvidence(server), `servers[occurrence=${occurrence}]`);
        }
      }
    }

    if (e.type === ENTITY_TYPE.Contract) {
      const storeRef = data.store_ref;
      if (data._contractType === 'shareddata') {
        if (typeof storeRef === 'string') {
          const store = resolveByRef(infraByDisplayId, storeRef);
          if (store) {
            push(e, RELATION_TYPE.ContractStore, store, companionEvidence(data, 'store_ref', storeRef), 'store_ref');
          }
        }
      }
      // broker_ref → InfraResource: the broker a messaging contract publishes to and receives from.
      const brokerRef = data.broker_ref;
      if (typeof brokerRef === 'string') {
        const broker = resolveByRef(infraByDisplayId, brokerRef);
        if (broker) push(e, RELATION_TYPE.ContractBroker, broker, companionEvidence(data, 'broker_ref', brokerRef), 'broker_ref');
      }
    }

    if (e.type === ENTITY_TYPE.DeploymentTier && e.layer === 'design.infrastructure') {
      const tierFile = e.fileOrigin ?? '';
      const localResources = infraByFileAndDisplayId.get(tierFile) ?? new Map<string, Entity>();

      // typed resource_refs → contains (global by displayId)
      const typedRefs = data._tier_resource_refs as string[] | undefined;
      if (Array.isArray(typedRefs)) {
        for (const ref of typedRefs) {
          const resource = resolveByRef(infraByDisplayId, ref);
          if (resource) push(e, RELATION_TYPE.Contains, resource);
        }
      }

      // legacy services[] → contains (same-file resource) OR service deployed_in_tier (cross-file)
      const services = data._tier_services as string[] | undefined;
      if (Array.isArray(services)) {
        for (const ref of services) {
          const resource = localResources.get(ref);
          if (resource) {
            push(e, RELATION_TYPE.Contains, resource);
            continue;
          }
          const service = serviceByDisplayId.resolve(ref);
          if (service) {
            relations.push({
              id: `${service.id}--${RELATION_TYPE.DeployedInTier}--${e.id}`,
              source_entity_id: service.id,
              target_entity_id: e.id,
              type: RELATION_TYPE.DeployedInTier,
            });
          }
        }
      }
    }
  }

  return relations;
}
