import type { BlueprintModel, Entity } from '../model/types.js';
import type { Diagnostic } from './replayKernel.js';
import { ENTITY_TYPE } from '../model/entityTypes.js';
import { RELATION_TYPE } from '../model/relationTypes.js';
import { SYSTEM_REF_DEFAULT } from '../extraction/entities/systemDefaults.js';

const SERVICE_REF_RE = /^([a-z][a-z0-9-]*\.)?SVC\d{3,}$/;
const BC_REF_RE = /^([a-z][a-z0-9-]*\.)?BC\d{3,}$/;
const PARTY_REF_RE = /^([a-z][a-z0-9-]*\.)?PRT\d{3}$/;
const ALLOWED_HOST_KINDS: ReadonlySet<string> = new Set(['webapp', 'api', 'service', 'worker']);
const ALLOWED_CONTAINER_RESOURCE_KINDS: ReadonlySet<string> = new Set(['database', 'broker']);

interface ServiceRecord {
  entity: Entity;
  id: string;
  kind: string | null;
  hasRunsIn: boolean;
  runsIn: unknown;
  hasServers: boolean;
  hasStandaloneRuntime: boolean;
  standaloneRuntime: unknown;
  hasServesContextRefs: boolean;
  servesContextRefs: unknown;
  effectiveSystem: string | null;
}

interface ResourceRecord {
  entity: Entity;
  id: string;
  kind: string | null;
  hasSystemRef: boolean;
  systemRef: unknown;
  hasServesContextRefs: boolean;
  servesContextRefs: unknown;
}

interface ParsedRunsIn {
  shape: 'scalar' | 'array' | 'other';
  empty: boolean;
  targets: string[];
  duplicates: string[];
  invalidItems: unknown[];
}

interface ParsedContextRefs {
  isArray: boolean;
  empty: boolean;
  targets: string[];
  duplicates: string[];
  invalidItems: unknown[];
}

function declaredIdOf(entity: Entity): string {
  const data = (entity.data ?? {}) as Record<string, unknown>;
  if (typeof data.id === 'string' && data.id.length > 0) {
    return data.id;
  }
  return entity.displayId ?? entity.id;
}

function parseRunsIn(value: unknown): ParsedRunsIn {
  if (typeof value === 'string') {
    if (SERVICE_REF_RE.test(value)) {
      return { shape: 'scalar', empty: false, targets: [value], duplicates: [], invalidItems: [] };
    }
    return { shape: 'scalar', empty: false, targets: [], duplicates: [], invalidItems: [value] };
  }
  if (Array.isArray(value)) {
    const targets: string[] = [];
    const seen = new Set<string>();
    const duplicates: string[] = [];
    const reportedDuplicates = new Set<string>();
    const invalidItems: unknown[] = [];

    for (const item of value) {
      if (typeof item !== 'string' || !SERVICE_REF_RE.test(item)) {
        invalidItems.push(item);
        continue;
      }
      if (seen.has(item)) {
        if (!reportedDuplicates.has(item)) {
          reportedDuplicates.add(item);
          duplicates.push(item);
        }
        continue;
      }
      seen.add(item);
      targets.push(item);
    }

    return {
      shape: 'array',
      empty: value.length === 0,
      targets,
      duplicates,
      invalidItems,
    };
  }
  return { shape: 'other', empty: false, targets: [], duplicates: [], invalidItems: [value] };
}

function parseServesContextRefs(value: unknown): ParsedContextRefs {
  if (!Array.isArray(value)) {
    return { isArray: false, empty: false, targets: [], duplicates: [], invalidItems: [value] };
  }
  const targets: string[] = [];
  const seen = new Set<string>();
  const duplicates: string[] = [];
  const reportedDuplicates = new Set<string>();
  const invalidItems: unknown[] = [];

  for (const item of value) {
    if (typeof item !== 'string' || !BC_REF_RE.test(item)) {
      invalidItems.push(item);
      continue;
    }
    if (seen.has(item)) {
      if (!reportedDuplicates.has(item)) {
        reportedDuplicates.add(item);
        duplicates.push(item);
      }
      continue;
    }
    seen.add(item);
    targets.push(item);
  }

  return {
    isArray: true,
    empty: value.length === 0,
    targets,
    duplicates,
    invalidItems,
  };
}

function effectiveSystemOf(
  service: Entity,
  systemByServiceHandle: ReadonlyMap<string, string>,
  partyIdByFileAndName: ReadonlyMap<string, string>,
): string | null {
  const fromRelation = systemByServiceHandle.get(service.id);
  if (fromRelation) {
    return fromRelation;
  }
  const data = (service.data ?? {}) as Record<string, unknown>;
  if (typeof data._party === 'string' && data._party.length > 0) {
    const envelopeId = partyIdByFileAndName.get(`${service.fileOrigin ?? ''}|${data._party}`);
    if (envelopeId) {
      return envelopeId;
    }
  }
  if (typeof data.system_ref === 'string' && data.system_ref.length > 0) {
    return data.system_ref;
  }
  const inherited = data[SYSTEM_REF_DEFAULT];
  if (typeof inherited === 'string' && inherited.length > 0) {
    return inherited;
  }
  return null;
}

function isEligibleHost(host: ServiceRecord): boolean {
  if (host.kind === 'library') {
    return false;
  }
  if (host.kind !== null && ALLOWED_HOST_KINDS.has(host.kind)) {
    return true;
  }
  if (host.standaloneRuntime === true) {
    return true;
  }
  return false;
}

function formatHostTargets(targets: string[]): string {
  if (targets.length === 1) {
    return `'${targets[0]}'`;
  }
  return `[${targets.map((target) => `'${target}'`).join(', ')}]`;
}

function findCycles(edges: ReadonlyMap<string, string[]>): { cycles: string[][]; cycleEdges: Set<string> } {
  const cycles: string[][] = [];
  const emitted = new Set<string>();
  const cycleEdges = new Set<string>();
  const starts = [...edges.keys()].sort();

  for (const start of starts) {
    const path: string[] = [start];
    const onPath = new Set<string>([start]);

    const walk = (current: string): void => {
      const nextList = edges.get(current) ?? [];
      for (const next of nextList) {
        if (next < start) {
          continue;
        }
        if (next === start) {
          if (path.length >= 2) {
            const key = path.join('->');
            if (!emitted.has(key)) {
              emitted.add(key);
              cycles.push([...path]);
              for (let i = 0; i < path.length; i += 1) {
                const from = path[i]!;
                const to = path[(i + 1) % path.length]!;
                cycleEdges.add(`${from}->${to}`);
              }
            }
          }
          continue;
        }
        if (onPath.has(next)) {
          continue;
        }
        onPath.add(next);
        path.push(next);
        walk(next);
        path.pop();
        onPath.delete(next);
      }
    };

    walk(start);
  }

  return { cycles, cycleEdges };
}

/**
 * Validate `service.runs_in`, `service.standalone_runtime`, `service.serves_context_refs`,
 * `resource.system_ref`, and `resource.serves_context_refs` invariants on a post-migration state.
 */
export function validateServiceRunsInState(model: BlueprintModel, migrationId: string): Diagnostic[] {
  const entityById = new Map<string, Entity>();
  const partyIdByFileAndName = new Map<string, string>();
  const partyKindById = new Map<string, string | null>();
  const contextCountById = new Map<string, number>();

  for (const entity of model.entities) {
    entityById.set(entity.id, entity);
    const data = (entity.data ?? {}) as Record<string, unknown>;
    if (entity.type === ENTITY_TYPE.Context) {
      if (typeof data.id === 'string' && data.id.length > 0) {
        contextCountById.set(data.id, (contextCountById.get(data.id) ?? 0) + 1);
      }
      continue;
    }
    if (entity.type !== ENTITY_TYPE.Party) {
      continue;
    }
    const partyName = typeof data.name === 'string' ? data.name : entity.displayId ?? '';
    const partyId = declaredIdOf(entity);
    partyIdByFileAndName.set(`${entity.fileOrigin ?? ''}|${partyName}`, partyId);
    const kind = typeof data.kind === 'string' && data.kind.length > 0 ? data.kind : null;
    if (!partyKindById.has(partyId)) {
      partyKindById.set(partyId, kind);
    } else if (partyKindById.get(partyId) === null && kind !== null) {
      partyKindById.set(partyId, kind);
    }
  }

  const systemByServiceHandle = new Map<string, string>();
  for (const relation of model.relations) {
    if (relation.type !== RELATION_TYPE.SystemRef) {
      continue;
    }
    if (systemByServiceHandle.has(relation.source_entity_id)) {
      continue;
    }
    const source = entityById.get(relation.source_entity_id);
    if (source && source.type !== ENTITY_TYPE.Service) {
      continue;
    }
    const target = entityById.get(relation.target_entity_id);
    if (!target) {
      continue;
    }
    systemByServiceHandle.set(relation.source_entity_id, declaredIdOf(target));
  }

  const services: ServiceRecord[] = [];
  const resources: ResourceRecord[] = [];
  const byDeclaredId = new Map<string, ServiceRecord[]>();

  for (const entity of model.entities) {
    const data = (entity.data ?? {}) as Record<string, unknown>;
    if (entity.type === ENTITY_TYPE.Service) {
      const id = declaredIdOf(entity);
      const hasRunsIn = Object.hasOwn(data, 'runs_in') && data.runs_in !== undefined;
      const hasServers = Object.hasOwn(data, 'servers') && data.servers !== undefined;
      const hasStandaloneRuntime = Object.hasOwn(data, 'standalone_runtime') && data.standalone_runtime !== undefined;
      const hasServesContextRefs = Object.hasOwn(data, 'serves_context_refs') && data.serves_context_refs !== undefined;
      const kind = typeof data.kind === 'string' && data.kind.length > 0 ? data.kind : null;
      const record: ServiceRecord = {
        entity,
        id,
        kind,
        hasRunsIn,
        runsIn: data.runs_in,
        hasServers,
        hasStandaloneRuntime,
        standaloneRuntime: data.standalone_runtime,
        hasServesContextRefs,
        servesContextRefs: data.serves_context_refs,
        effectiveSystem: effectiveSystemOf(entity, systemByServiceHandle, partyIdByFileAndName),
      };
      services.push(record);
      const list = byDeclaredId.get(id) ?? [];
      list.push(record);
      byDeclaredId.set(id, list);
    } else if (entity.type === ENTITY_TYPE.InfraResource) {
      const id = declaredIdOf(entity);
      const kind = typeof data.kind === 'string' && data.kind.length > 0 ? data.kind : null;
      const hasSystemRef = Object.hasOwn(data, 'system_ref') && data.system_ref !== undefined;
      const hasServesContextRefs = Object.hasOwn(data, 'serves_context_refs') && data.serves_context_refs !== undefined;
      resources.push({
        entity,
        id,
        kind,
        hasSystemRef,
        systemRef: data.system_ref,
        hasServesContextRefs,
        servesContextRefs: data.serves_context_refs,
      });
    }
  }

  const parsedRunsInByService = new Map<ServiceRecord, ParsedRunsIn>();
  const edges = new Map<string, string[]>();
  for (const service of services) {
    if (!service.hasRunsIn) {
      continue;
    }
    const parsed = parseRunsIn(service.runsIn);
    parsedRunsInByService.set(service, parsed);
    const nextTargets: string[] = [];
    for (const targetId of parsed.targets) {
      if (targetId === service.id) {
        continue;
      }
      const targets = byDeclaredId.get(targetId) ?? [];
      if (targets.length === 1) {
        nextTargets.push(targetId);
      }
    }
    if (nextTargets.length > 0) {
      edges.set(service.id, nextTargets);
    }
  }

  const { cycles, cycleEdges } = findCycles(edges);
  const diagnostics: Diagnostic[] = [];
  for (const cycle of cycles) {
    diagnostics.push({
      path: `${migrationId}/runs_in`,
      message: `Service runs_in cycle: ${[...cycle, cycle[0]].join(' -> ')}`,
    });
  }

  const validHostedBy = new Set<string>();

  for (const service of services) {
    const standalonePath = `${migrationId}/service/${service.id}/standalone_runtime`;
    if (service.hasStandaloneRuntime) {
      if (service.standaloneRuntime !== true) {
        diagnostics.push({
          path: standalonePath,
          message: `Service '${service.id}' has invalid standalone_runtime value ${JSON.stringify(service.standaloneRuntime)}; expected true or unset`,
        });
      }
      if (service.hasRunsIn) {
        diagnostics.push({
          path: standalonePath,
          message: `Service '${service.id}' declares both standalone_runtime and runs_in; a service cannot be both standalone and hosted`,
        });
      }
      if (service.kind === 'library') {
        diagnostics.push({
          path: standalonePath,
          message: `Service '${service.id}' has kind 'library' and may not declare standalone_runtime`,
        });
      }
    }

    if (!service.hasRunsIn) {
      continue;
    }
    const path = `${migrationId}/service/${service.id}/runs_in`;
    if (service.hasServers) {
      diagnostics.push({
        path,
        message: `Service '${service.id}' declares both runs_in and servers; hosted services may not declare own servers`,
      });
    }

    const parsed = parsedRunsInByService.get(service) ?? parseRunsIn(service.runsIn);
    if (service.kind === 'library' && parsed.shape === 'array') {
      diagnostics.push({
        path,
        message: `Service '${service.id}' has kind 'library' and may not declare an array runs_in`,
      });
    }
    if (parsed.shape === 'other') {
      diagnostics.push({
        path,
        message: `Service '${service.id}' has invalid runs_in value ${JSON.stringify(service.runsIn)}; expected a service reference (SVC###) or nonempty array of service references`,
      });
      continue;
    }
    if (parsed.shape === 'array' && parsed.empty) {
      diagnostics.push({
        path,
        message: `Service '${service.id}' declares an empty runs_in list; expected at least one service reference (SVC###)`,
      });
      continue;
    }
    for (const bad of parsed.invalidItems) {
      diagnostics.push({
        path,
        message: `Service '${service.id}' has invalid runs_in value ${JSON.stringify(bad)}; expected a service reference (SVC###)`,
      });
    }
    for (const dup of parsed.duplicates) {
      diagnostics.push({
        path,
        message: `Service '${service.id}' lists duplicate host '${dup}' in runs_in`,
      });
    }

    for (const targetId of parsed.targets) {
      if (targetId === service.id) {
        diagnostics.push({
          path,
          message: `Service '${service.id}' declares runs_in targeting itself`,
        });
        continue;
      }
      const targets = byDeclaredId.get(targetId) ?? [];
      if (targets.length === 0) {
        diagnostics.push({
          path,
          message: `Service '${service.id}' declares runs_in '${targetId}', which does not exist in this model state`,
        });
        continue;
      }
      if (targets.length > 1) {
        diagnostics.push({
          path,
          message: `Service '${service.id}' declares runs_in '${targetId}', which matches ${targets.length} services`,
        });
        continue;
      }
      const host = targets[0]!;
      let targetValid = true;
      if (host.kind === 'library') {
        targetValid = false;
        diagnostics.push({
          path,
          message: `Service '${service.id}' runs_in '${targetId}', whose kind is 'library'; a library may not be a host (host kind must be one of webapp, api, service, worker, or another non-library service with standalone_runtime: true)`,
        });
      } else if (!isEligibleHost(host)) {
        targetValid = false;
        if (host.kind === null) {
          diagnostics.push({
            path,
            message: `Service '${service.id}' runs_in '${targetId}', which declares no kind and no standalone_runtime: true; host kind must be one of webapp, api, service, worker`,
          });
        } else {
          diagnostics.push({
            path,
            message: `Service '${service.id}' runs_in '${targetId}', whose kind is '${host.kind}'; host kind must be one of webapp, api, service, worker (or declare standalone_runtime: true)`,
          });
        }
      }

      const hostParsed = host.hasRunsIn ? (parsedRunsInByService.get(host) ?? parseRunsIn(host.runsIn)) : null;
      const hostHasTargets = hostParsed !== null && hostParsed.targets.length > 0;
      if (hostHasTargets) {
        targetValid = false;
        if (!cycleEdges.has(`${service.id}->${targetId}`)) {
          diagnostics.push({
            path,
            message: `Service '${service.id}' runs_in '${targetId}', which itself runs_in ${formatHostTargets(hostParsed.targets)}; only direct hosting is allowed`,
          });
        }
      }

      if (service.effectiveSystem !== null && host.effectiveSystem !== null && service.effectiveSystem !== host.effectiveSystem) {
        targetValid = false;
        diagnostics.push({
          path,
          message: `Service '${service.id}' (system '${service.effectiveSystem}') runs_in '${targetId}' (system '${host.effectiveSystem}'); hosted service and host must belong to the same system`,
        });
      }

      if (targetValid && service.kind !== 'library') {
        validHostedBy.add(host.id);
      }
    }
  }

  for (const service of services) {
    if (!service.hasServesContextRefs) {
      continue;
    }
    const path = `${migrationId}/service/${service.id}/serves_context_refs`;
    const isEffectiveStandalone = service.standaloneRuntime === true && !service.hasRunsIn && service.kind !== 'library';
    if (!isEffectiveStandalone && !validHostedBy.has(service.id)) {
      diagnostics.push({
        path,
        message: `Service '${service.id}' declares serves_context_refs but neither declares standalone_runtime: true nor hosts another service via a valid runs_in link`,
      });
    }
    const parsed = parseServesContextRefs(service.servesContextRefs);
    if (!parsed.isArray) {
      diagnostics.push({
        path,
        message: `Service '${service.id}' has invalid serves_context_refs value ${JSON.stringify(service.servesContextRefs)}; expected a nonempty array of bounded context references (BC###)`,
      });
      continue;
    }
    if (parsed.empty) {
      diagnostics.push({
        path,
        message: `Service '${service.id}' declares an empty serves_context_refs list; expected at least one bounded context reference (BC###)`,
      });
      continue;
    }
    for (const bad of parsed.invalidItems) {
      diagnostics.push({
        path,
        message: `Service '${service.id}' has invalid serves_context_refs entry ${JSON.stringify(bad)}; expected a bounded context reference (BC###)`,
      });
    }
    for (const dup of parsed.duplicates) {
      diagnostics.push({
        path,
        message: `Service '${service.id}' lists duplicate bounded context '${dup}' in serves_context_refs`,
      });
    }
    for (const ref of parsed.targets) {
      const count = contextCountById.get(ref) ?? 0;
      if (count === 0) {
        diagnostics.push({
          path,
          message: `Service '${service.id}' declares serves_context_refs '${ref}', which does not exist in this model state`,
        });
      } else if (count > 1) {
        diagnostics.push({
          path,
          message: `Service '${service.id}' declares serves_context_refs '${ref}', which matches ${count} bounded contexts`,
        });
      }
    }
  }

  for (const resource of resources) {
    if (!resource.hasSystemRef && !resource.hasServesContextRefs) {
      continue;
    }
    const basePath = `${migrationId}/resource/${resource.id}`;
    if (resource.kind === null || !ALLOWED_CONTAINER_RESOURCE_KINDS.has(resource.kind)) {
      diagnostics.push({
        path: basePath,
        message: `Resource '${resource.id}' has kind '${resource.kind ?? '(none)'}'; system_ref and serves_context_refs are allowed only on resources of kind database or broker`,
      });
    }
    if (resource.hasSystemRef) {
      const sysPath = `${basePath}/system_ref`;
      if (typeof resource.systemRef !== 'string' || !PARTY_REF_RE.test(resource.systemRef)) {
        diagnostics.push({
          path: sysPath,
          message: `Resource '${resource.id}' has invalid system_ref value ${JSON.stringify(resource.systemRef)}; expected a party reference (PRT###)`,
        });
      } else if (!partyKindById.has(resource.systemRef)) {
        diagnostics.push({
          path: sysPath,
          message: `Resource '${resource.id}' declares system_ref '${resource.systemRef}', which does not exist in this model state`,
        });
      } else {
        const kind = partyKindById.get(resource.systemRef);
        if (kind !== 'system') {
          if (kind === null) {
            diagnostics.push({
              path: sysPath,
              message: `Resource '${resource.id}' declares system_ref '${resource.systemRef}', which declares no party kind; resource system_ref must target a party of kind 'system'`,
            });
          } else {
            diagnostics.push({
              path: sysPath,
              message: `Resource '${resource.id}' declares system_ref '${resource.systemRef}', whose party kind is '${kind}'; resource system_ref must target a party of kind 'system'`,
            });
          }
        }
      }
    }
    if (resource.hasServesContextRefs) {
      const ctxPath = `${basePath}/serves_context_refs`;
      if (!resource.hasSystemRef) {
        diagnostics.push({
          path: ctxPath,
          message: `Resource '${resource.id}' declares serves_context_refs without system_ref; a resource declaring served contexts must also declare system_ref`,
        });
      }
      const parsed = parseServesContextRefs(resource.servesContextRefs);
      if (!parsed.isArray) {
        diagnostics.push({
          path: ctxPath,
          message: `Resource '${resource.id}' has invalid serves_context_refs value ${JSON.stringify(resource.servesContextRefs)}; expected a nonempty array of bounded context references (BC###)`,
        });
        continue;
      }
      if (parsed.empty) {
        diagnostics.push({
          path: ctxPath,
          message: `Resource '${resource.id}' declares an empty serves_context_refs list; expected at least one bounded context reference (BC###)`,
        });
        continue;
      }
      for (const bad of parsed.invalidItems) {
        diagnostics.push({
          path: ctxPath,
          message: `Resource '${resource.id}' has invalid serves_context_refs entry ${JSON.stringify(bad)}; expected a bounded context reference (BC###)`,
        });
      }
      for (const dup of parsed.duplicates) {
        diagnostics.push({
          path: ctxPath,
          message: `Resource '${resource.id}' lists duplicate bounded context '${dup}' in serves_context_refs`,
        });
      }
      for (const ref of parsed.targets) {
        const count = contextCountById.get(ref) ?? 0;
        if (count === 0) {
          diagnostics.push({
            path: ctxPath,
            message: `Resource '${resource.id}' declares serves_context_refs '${ref}', which does not exist in this model state`,
          });
        } else if (count > 1) {
          diagnostics.push({
            path: ctxPath,
            message: `Resource '${resource.id}' declares serves_context_refs '${ref}', which matches ${count} bounded contexts`,
          });
        }
      }
    }
  }

  return diagnostics;
}
