// @ts-check
/**
 * Cross-file validation of runtime containers, hosted modules, and served contexts:
 * - `service.runs_in` (scalar or nonempty unique array of `service_ref`)
 * - `service.standalone_runtime` (`const: true`, forbidden with `runs_in` or `kind: library`)
 * - `service.serves_context_refs` (nonempty unique `bounded_context_ref` BC### list on standalone or hosting services)
 * - `resource.system_ref` (`party_ref` targeting a `kind: system` party, on `kind: database | broker`)
 * - `resource.serves_context_refs` (nonempty unique `bounded_context_ref` BC### list, requiring `system_ref`, on `kind: database | broker`)
 *
 * One evaluator serves both static document validation (`bp validate` and MCP `get_validation`)
 * and built/replayed model semantic checking (`bp check`).
 */

import { archContextsOf, servicesOf } from "./arch-shape.mjs";
import { collectIds } from "./references.mjs";
import { detectSchemaType } from "./schema-types.mjs";

export const SERVICE_REF_RE = /^([a-z][a-z0-9-]*\.)?SVC\d{3,}$/;
export const BC_REF_RE = /^([a-z][a-z0-9-]*\.)?BC\d{3,}$/;
export const PARTY_REF_RE = /^([a-z][a-z0-9-]*\.)?PRT\d{3}$/;
export const ALLOWED_HOST_KINDS = new Set(["webapp", "api", "service", "worker"]);
export const ALLOWED_CONTAINER_RESOURCE_KINDS = new Set(["database", "broker"]);

/**
 * @typedef {object} EvaluatedService
 * @property {string} handle unique entity or declaration handle
 * @property {string} id declared service id
 * @property {string | null} kind declared service kind, or null when absent
 * @property {boolean} hasRunsIn whether `runs_in` key is present and defined
 * @property {unknown} runsIn authored `runs_in` value
 * @property {boolean} hasServers whether `servers` key is present and defined
 * @property {boolean} [hasStandaloneRuntime] whether `standalone_runtime` key is present and defined
 * @property {unknown} [standaloneRuntime] authored `standalone_runtime` value
 * @property {boolean} [hasServesContextRefs] whether `serves_context_refs` key is present and defined
 * @property {unknown} [servesContextRefs] authored `serves_context_refs` value
 * @property {string | null} effectiveSystem known effective system party id, or null when unstated
 * @property {string} file source file label
 * @property {string} loc display location
 */

/**
 * @typedef {object} EvaluatedResource
 * @property {string} handle unique entity or declaration handle
 * @property {string} id declared resource id
 * @property {string | null} kind declared resource kind, or null when absent
 * @property {boolean} hasSystemRef whether `system_ref` key is present and defined
 * @property {unknown} systemRef authored `system_ref` value
 * @property {boolean} hasServesContextRefs whether `serves_context_refs` key is present and defined
 * @property {unknown} servesContextRefs authored `serves_context_refs` value
 * @property {string} file source file label
 * @property {string} loc display location
 */

/**
 * @typedef {object} EvaluationExtras
 * @property {Array<{ id: string }>} [contexts]
 * @property {Map<string, string | null>} [partyKinds] declared party id -> folded kind (`system`, `organization`, or `null`)
 * @property {EvaluatedResource[]} [resources]
 */

/**
 * @typedef {{ file: string, handle: string, serviceId: string, message: string }} Finding
 */

/**
 * Parse an authored `runs_in` value into its shape, valid unique targets, duplicates, and invalid entries.
 *
 * @param {unknown} value
 */
function parseRunsIn(value) {
  if (typeof value === "string") {
    if (SERVICE_REF_RE.test(value)) {
      return { shape: "scalar", empty: false, targets: [value], duplicates: [], invalidItems: [] };
    }
    return { shape: "scalar", empty: false, targets: [], duplicates: [], invalidItems: [value] };
  }
  if (Array.isArray(value)) {
    /** @type {string[]} */
    const targets = [];
    const seen = new Set();
    /** @type {string[]} */
    const duplicates = [];
    const reportedDuplicates = new Set();
    /** @type {unknown[]} */
    const invalidItems = [];

    for (const item of value) {
      if (typeof item !== "string" || !SERVICE_REF_RE.test(item)) {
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
      shape: "array",
      empty: value.length === 0,
      targets,
      duplicates,
      invalidItems,
    };
  }
  return { shape: "other", empty: false, targets: [], duplicates: [], invalidItems: [value] };
}

/**
 * Parse an authored `serves_context_refs` value into unique valid BC refs, duplicates, and invalid entries.
 *
 * @param {unknown} value
 */
function parseServesContextRefs(value) {
  if (!Array.isArray(value)) {
    return { isArray: false, empty: false, targets: [], duplicates: [], invalidItems: [value] };
  }
  /** @type {string[]} */
  const targets = [];
  const seen = new Set();
  /** @type {string[]} */
  const duplicates = [];
  const reportedDuplicates = new Set();
  /** @type {unknown[]} */
  const invalidItems = [];

  for (const item of value) {
    if (typeof item !== "string" || !BC_REF_RE.test(item)) {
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

/**
 * Find every elementary directed cycle of length >= 2 in a multi-target directed graph,
 * each rotated to its lexicographically lowest node and emitted once.
 *
 * @param {Map<string, string[]>} edges
 * @returns {{ cycles: string[][], cycleEdges: Set<string> }}
 */
function findRunsInCycles(edges) {
  /** @type {string[][]} */
  const cycles = [];
  const emitted = new Set();
  const cycleEdges = new Set();
  const starts = [...edges.keys()].sort();

  for (const start of starts) {
    /** @type {string[]} */
    const path = [start];
    const onPath = new Set([start]);

    /** @param {string} current */
    const walk = (current) => {
      const nextList = edges.get(current) ?? [];
      for (const next of nextList) {
        if (next < start) {
          continue;
        }
        if (next === start) {
          if (path.length >= 2) {
            const key = path.join("->");
            if (!emitted.has(key)) {
              emitted.add(key);
              cycles.push([...path]);
              for (let i = 0; i < path.length; i += 1) {
                const from = path[i];
                const to = path[(i + 1) % path.length];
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
 * Whether a target service has an eligible runtime host classification.
 *
 * @param {EvaluatedService} host
 * @returns {boolean}
 */
function isEligibleHost(host) {
  if (host.kind === "library") {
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

/**
 * Format a host's `runs_in` targets for chain diagnostics.
 *
 * @param {string[]} targets
 * @returns {string}
 */
function formatHostTargets(targets) {
  if (targets.length === 1) {
    return `'${targets[0]}'`;
  }
  return `[${targets.map((target) => `'${target}'`).join(", ")}]`;
}

/**
 * Evaluate `service.runs_in`, `service.standalone_runtime`, `service.serves_context_refs`,
 * `resource.system_ref`, and `resource.serves_context_refs` constraints in one model state.
 *
 * @param {EvaluatedService[]} services
 * @param {Set<string>} allDeclaredIds all declared ids across the model (for distinguishing non-matching targets)
 * @param {{ reportMissing: boolean, reportSchemaErrors: boolean }} options
 * @param {EvaluationExtras} [extras]
 * @returns {{ errors: Finding[], warnings: Finding[] }}
 */
export function evaluateServiceRunsIn(services, allDeclaredIds, options, extras = {}) {
  /** @type {Map<string, EvaluatedService[]>} */
  const byId = new Map();
  for (const service of services) {
    if (!service.id) {
      continue;
    }
    const list = byId.get(service.id) ?? [];
    list.push(service);
    byId.set(service.id, list);
  }

  /** @type {Map<string, number>} */
  const contextCountById = new Map();
  for (const context of extras.contexts ?? []) {
    if (!context.id) {
      continue;
    }
    contextCountById.set(context.id, (contextCountById.get(context.id) ?? 0) + 1);
  }

  const partyKinds = extras.partyKinds ?? new Map();
  const parsedRunsInByService = new Map();
  /** @type {Map<string, string[]>} */
  const edges = new Map();

  for (const service of services) {
    if (!service.hasRunsIn) {
      continue;
    }
    const parsed = parseRunsIn(service.runsIn);
    parsedRunsInByService.set(service, parsed);
    /** @type {string[]} */
    const nextTargets = [];
    for (const targetId of parsed.targets) {
      if (targetId === service.id) {
        continue;
      }
      const targets = byId.get(targetId) ?? [];
      if (targets.length === 1) {
        nextTargets.push(targetId);
      }
    }
    if (nextTargets.length > 0) {
      edges.set(service.id, nextTargets);
    }
  }

  const { cycles, cycleEdges } = findRunsInCycles(edges);
  /** @type {Finding[]} */
  const errors = [];
  /** @type {Finding[]} */
  const warnings = [];

  for (const cycle of cycles) {
    const first = (byId.get(cycle[0]) ?? [])[0];
    const file = first?.file ?? "(model)";
    const handle = first?.handle ?? cycle[0];
    errors.push({
      file,
      handle,
      serviceId: cycle[0],
      message: `Service runs_in cycle: ${[...cycle, cycle[0]].join(" -> ")}`,
    });
  }

  /** Host service ids receiving at least one valid incoming non-library `runs_in` edge. */
  const validHostedBy = new Set();

  for (const service of services) {
    const suffix = service.loc ? ` at ${service.loc}` : "";
    const prefix = service.file ? `[${service.file}] ` : "";
    const hasStandalone = service.hasStandaloneRuntime === true;

    if (options.reportSchemaErrors && hasStandalone) {
      if (service.standaloneRuntime !== true) {
        errors.push({
          file: service.file,
          handle: service.handle,
          serviceId: service.id,
          message: `${prefix}Service '${service.id}' has invalid standalone_runtime value ${JSON.stringify(service.standaloneRuntime)}; expected true or unset${suffix}`,
        });
      }
      if (service.hasRunsIn) {
        errors.push({
          file: service.file,
          handle: service.handle,
          serviceId: service.id,
          message: `${prefix}Service '${service.id}' declares both standalone_runtime and runs_in; a service cannot be both standalone and hosted${suffix}`,
        });
      }
      if (service.kind === "library") {
        errors.push({
          file: service.file,
          handle: service.handle,
          serviceId: service.id,
          message: `${prefix}Service '${service.id}' has kind 'library' and may not declare standalone_runtime${suffix}`,
        });
      }
    }

    if (!service.hasRunsIn) {
      continue;
    }

    if (options.reportSchemaErrors && service.hasServers) {
      errors.push({
        file: service.file,
        handle: service.handle,
        serviceId: service.id,
        message: `${prefix}Service '${service.id}' declares both runs_in and servers; hosted services may not declare own servers${suffix}`,
      });
    }

    const parsed = parsedRunsInByService.get(service) ?? parseRunsIn(service.runsIn);

    if (service.kind === "library") {
      if (parsed.shape === "array") {
        if (options.reportSchemaErrors) {
          errors.push({
            file: service.file,
            handle: service.handle,
            serviceId: service.id,
            message: `${prefix}Service '${service.id}' has kind 'library' and may not declare an array runs_in${suffix}`,
          });
        }
      } else if (parsed.shape === "scalar" && parsed.targets.length === 1) {
        warnings.push({
          file: service.file,
          handle: service.handle,
          serviceId: service.id,
          message: `${prefix}Service '${service.id}' has kind 'library' and declares scalar runs_in '${parsed.targets[0]}'; libraries are build dependencies (use imports) and produce no C4 runtime occurrence${suffix}`,
        });
      }
    }

    if (options.reportSchemaErrors) {
      if (parsed.shape === "other") {
        errors.push({
          file: service.file,
          handle: service.handle,
          serviceId: service.id,
          message: `${prefix}Service '${service.id}' has invalid runs_in value ${JSON.stringify(service.runsIn)}; expected a service reference (SVC###) or nonempty array of service references${suffix}`,
        });
        continue;
      }
      if (parsed.shape === "array" && parsed.empty) {
        errors.push({
          file: service.file,
          handle: service.handle,
          serviceId: service.id,
          message: `${prefix}Service '${service.id}' declares an empty runs_in list; expected at least one service reference (SVC###)${suffix}`,
        });
        continue;
      }
      for (const bad of parsed.invalidItems) {
        errors.push({
          file: service.file,
          handle: service.handle,
          serviceId: service.id,
          message: `${prefix}Service '${service.id}' has invalid runs_in value ${JSON.stringify(bad)}; expected a service reference (SVC###)${suffix}`,
        });
      }
      for (const dup of parsed.duplicates) {
        errors.push({
          file: service.file,
          handle: service.handle,
          serviceId: service.id,
          message: `${prefix}Service '${service.id}' lists duplicate host '${dup}' in runs_in${suffix}`,
        });
      }
    }

    for (const targetId of parsed.targets) {
      if (targetId === service.id) {
        errors.push({
          file: service.file,
          handle: service.handle,
          serviceId: service.id,
          message: `${prefix}Service '${service.id}' declares runs_in targeting itself${suffix}`,
        });
        continue;
      }

      const targets = byId.get(targetId) ?? [];
      if (targets.length === 0) {
        if (options.reportMissing) {
          errors.push({
            file: service.file,
            handle: service.handle,
            serviceId: service.id,
            message: `${prefix}Service '${service.id}' declares runs_in '${targetId}', which does not exist in this model state${suffix}`,
          });
        } else if (allDeclaredIds.has(targetId)) {
          errors.push({
            file: service.file,
            handle: service.handle,
            serviceId: service.id,
            message: `${prefix}Service '${service.id}' declares runs_in '${targetId}', which is not a declared service in this model state${suffix}`,
          });
        }
        continue;
      }

      if (targets.length > 1) {
        if (options.reportMissing) {
          errors.push({
            file: service.file,
            handle: service.handle,
            serviceId: service.id,
            message: `${prefix}Service '${service.id}' declares runs_in '${targetId}', which matches ${targets.length} services${suffix}`,
          });
        }
        continue;
      }

      const host = targets[0];
      let targetValid = true;

      if (host.kind === "library") {
        targetValid = false;
        errors.push({
          file: service.file,
          handle: service.handle,
          serviceId: service.id,
          message: `${prefix}Service '${service.id}' runs_in '${targetId}', whose kind is 'library'; a library may not be a host (host kind must be one of webapp, api, service, worker, or another non-library service with standalone_runtime: true)${suffix}`,
        });
      } else if (!isEligibleHost(host)) {
        targetValid = false;
        if (host.kind === null) {
          errors.push({
            file: service.file,
            handle: service.handle,
            serviceId: service.id,
            message: `${prefix}Service '${service.id}' runs_in '${targetId}', which declares no kind and no standalone_runtime: true; host kind must be one of webapp, api, service, worker${suffix}`,
          });
        } else {
          errors.push({
            file: service.file,
            handle: service.handle,
            serviceId: service.id,
            message: `${prefix}Service '${service.id}' runs_in '${targetId}', whose kind is '${host.kind}'; host kind must be one of webapp, api, service, worker (or declare standalone_runtime: true)${suffix}`,
          });
        }
      }

      const hostParsed = host.hasRunsIn ? (parsedRunsInByService.get(host) ?? parseRunsIn(host.runsIn)) : null;
      const hostHasTargets = hostParsed !== null && hostParsed.targets.length > 0;
      if (hostHasTargets) {
        targetValid = false;
        if (!cycleEdges.has(`${service.id}->${targetId}`)) {
          errors.push({
            file: service.file,
            handle: service.handle,
            serviceId: service.id,
            message: `${prefix}Service '${service.id}' runs_in '${targetId}', which itself runs_in ${formatHostTargets(hostParsed.targets)}; only direct hosting is allowed${suffix}`,
          });
        }
      }

      if (service.effectiveSystem !== null && host.effectiveSystem !== null && service.effectiveSystem !== host.effectiveSystem) {
        targetValid = false;
        errors.push({
          file: service.file,
          handle: service.handle,
          serviceId: service.id,
          message: `${prefix}Service '${service.id}' (system '${service.effectiveSystem}') runs_in '${targetId}' (system '${host.effectiveSystem}'); hosted service and host must belong to the same system${suffix}`,
        });
      }

      if (targetValid && service.kind !== "library") {
        validHostedBy.add(host.id);
      }
    }
  }

  for (const service of services) {
    if (service.hasServesContextRefs !== true) {
      continue;
    }
    const suffix = service.loc ? ` at ${service.loc.replace(/\.runs_in$/, ".serves_context_refs")}` : "";
    const prefix = service.file ? `[${service.file}] ` : "";
    const parsed = parseServesContextRefs(service.servesContextRefs);

    const isEffectiveStandalone = service.standaloneRuntime === true && !service.hasRunsIn && service.kind !== "library";
    if (!isEffectiveStandalone && !validHostedBy.has(service.id)) {
      errors.push({
        file: service.file,
        handle: service.handle,
        serviceId: service.id,
        message: `${prefix}Service '${service.id}' declares serves_context_refs but neither declares standalone_runtime: true nor hosts another service via a valid runs_in link${suffix}`,
      });
    }

    if (options.reportSchemaErrors) {
      if (!parsed.isArray) {
        errors.push({
          file: service.file,
          handle: service.handle,
          serviceId: service.id,
          message: `${prefix}Service '${service.id}' has invalid serves_context_refs value ${JSON.stringify(service.servesContextRefs)}; expected a nonempty array of bounded context references (BC###)${suffix}`,
        });
        continue;
      }
      if (parsed.empty) {
        errors.push({
          file: service.file,
          handle: service.handle,
          serviceId: service.id,
          message: `${prefix}Service '${service.id}' declares an empty serves_context_refs list; expected at least one bounded context reference (BC###)${suffix}`,
        });
        continue;
      }
      for (const bad of parsed.invalidItems) {
        errors.push({
          file: service.file,
          handle: service.handle,
          serviceId: service.id,
          message: `${prefix}Service '${service.id}' has invalid serves_context_refs entry ${JSON.stringify(bad)}; expected a bounded context reference (BC###)${suffix}`,
        });
      }
      for (const dup of parsed.duplicates) {
        errors.push({
          file: service.file,
          handle: service.handle,
          serviceId: service.id,
          message: `${prefix}Service '${service.id}' lists duplicate bounded context '${dup}' in serves_context_refs${suffix}`,
        });
      }
    }

    for (const ref of parsed.targets) {
      const count = contextCountById.get(ref) ?? 0;
      if (count === 0) {
        if (options.reportMissing) {
          errors.push({
            file: service.file,
            handle: service.handle,
            serviceId: service.id,
            message: `${prefix}Service '${service.id}' declares serves_context_refs '${ref}', which does not exist in this model state${suffix}`,
          });
        } else if (allDeclaredIds.has(ref)) {
          errors.push({
            file: service.file,
            handle: service.handle,
            serviceId: service.id,
            message: `${prefix}Service '${service.id}' declares serves_context_refs '${ref}', which is not a declared bounded context in this model state${suffix}`,
          });
        }
      } else if (count > 1 && options.reportMissing) {
        errors.push({
          file: service.file,
          handle: service.handle,
          serviceId: service.id,
          message: `${prefix}Service '${service.id}' declares serves_context_refs '${ref}', which matches ${count} bounded contexts${suffix}`,
        });
      }
    }
  }

  for (const resource of extras.resources ?? []) {
    if (!resource.hasSystemRef && !resource.hasServesContextRefs) {
      continue;
    }
    const prefix = resource.file ? `[${resource.file}] ` : "";
    const baseSuffix = resource.loc ? ` at ${resource.loc}` : "";

    if (options.reportSchemaErrors) {
      if (resource.kind === null || !ALLOWED_CONTAINER_RESOURCE_KINDS.has(resource.kind)) {
        errors.push({
          file: resource.file,
          handle: resource.handle,
          serviceId: resource.id,
          message: `${prefix}Resource '${resource.id}' has kind '${resource.kind ?? "(none)"}'; system_ref and serves_context_refs are allowed only on resources of kind database or broker${baseSuffix}`,
        });
      }
    }

    if (resource.hasSystemRef) {
      const suffix = resource.loc ? ` at ${resource.loc}.system_ref` : "";
      if (typeof resource.systemRef !== "string" || !PARTY_REF_RE.test(resource.systemRef)) {
        if (options.reportSchemaErrors) {
          errors.push({
            file: resource.file,
            handle: resource.handle,
            serviceId: resource.id,
            message: `${prefix}Resource '${resource.id}' has invalid system_ref value ${JSON.stringify(resource.systemRef)}; expected a party reference (PRT###)${suffix}`,
          });
        }
      } else {
        const ref = resource.systemRef;
        if (!partyKinds.has(ref)) {
          if (options.reportMissing) {
            errors.push({
              file: resource.file,
              handle: resource.handle,
              serviceId: resource.id,
              message: `${prefix}Resource '${resource.id}' declares system_ref '${ref}', which does not exist in this model state${suffix}`,
            });
          } else if (allDeclaredIds.has(ref)) {
            errors.push({
              file: resource.file,
              handle: resource.handle,
              serviceId: resource.id,
              message: `${prefix}Resource '${resource.id}' declares system_ref '${ref}', which is not a declared party in this model state${suffix}`,
            });
          }
        } else {
          const kind = partyKinds.get(ref);
          if (kind !== "system") {
            if (kind === null) {
              errors.push({
                file: resource.file,
                handle: resource.handle,
                serviceId: resource.id,
                message: `${prefix}Resource '${resource.id}' declares system_ref '${ref}', which declares no party kind; resource system_ref must target a party of kind 'system'${suffix}`,
              });
            } else {
              errors.push({
                file: resource.file,
                handle: resource.handle,
                serviceId: resource.id,
                message: `${prefix}Resource '${resource.id}' declares system_ref '${ref}', whose party kind is '${kind}'; resource system_ref must target a party of kind 'system'${suffix}`,
              });
            }
          }
        }
      }
    }

    if (resource.hasServesContextRefs) {
      const suffix = resource.loc ? ` at ${resource.loc}.serves_context_refs` : "";
      if (options.reportSchemaErrors && !resource.hasSystemRef) {
        errors.push({
          file: resource.file,
          handle: resource.handle,
          serviceId: resource.id,
          message: `${prefix}Resource '${resource.id}' declares serves_context_refs without system_ref; a resource declaring served contexts must also declare system_ref${suffix}`,
        });
      }

      const parsed = parseServesContextRefs(resource.servesContextRefs);
      if (options.reportSchemaErrors) {
        if (!parsed.isArray) {
          errors.push({
            file: resource.file,
            handle: resource.handle,
            serviceId: resource.id,
            message: `${prefix}Resource '${resource.id}' has invalid serves_context_refs value ${JSON.stringify(resource.servesContextRefs)}; expected a nonempty array of bounded context references (BC###)${suffix}`,
          });
          continue;
        }
        if (parsed.empty) {
          errors.push({
            file: resource.file,
            handle: resource.handle,
            serviceId: resource.id,
            message: `${prefix}Resource '${resource.id}' declares an empty serves_context_refs list; expected at least one bounded context reference (BC###)${suffix}`,
          });
          continue;
        }
        for (const bad of parsed.invalidItems) {
          errors.push({
            file: resource.file,
            handle: resource.handle,
            serviceId: resource.id,
            message: `${prefix}Resource '${resource.id}' has invalid serves_context_refs entry ${JSON.stringify(bad)}; expected a bounded context reference (BC###)${suffix}`,
          });
        }
        for (const dup of parsed.duplicates) {
          errors.push({
            file: resource.file,
            handle: resource.handle,
            serviceId: resource.id,
            message: `${prefix}Resource '${resource.id}' lists duplicate bounded context '${dup}' in serves_context_refs${suffix}`,
          });
        }
      }

      for (const ref of parsed.targets) {
        const count = contextCountById.get(ref) ?? 0;
        if (count === 0) {
          if (options.reportMissing) {
            errors.push({
              file: resource.file,
              handle: resource.handle,
              serviceId: resource.id,
              message: `${prefix}Resource '${resource.id}' declares serves_context_refs '${ref}', which does not exist in this model state${suffix}`,
            });
          } else if (allDeclaredIds.has(ref)) {
            errors.push({
              file: resource.file,
              handle: resource.handle,
              serviceId: resource.id,
              message: `${prefix}Resource '${resource.id}' declares serves_context_refs '${ref}', which is not a declared bounded context in this model state${suffix}`,
            });
          }
        } else if (count > 1 && options.reportMissing) {
          errors.push({
            file: resource.file,
            handle: resource.handle,
            serviceId: resource.id,
            message: `${prefix}Resource '${resource.id}' declares serves_context_refs '${ref}', which matches ${count} bounded contexts${suffix}`,
          });
        }
      }
    }
  }

  return { errors, warnings };
}

/**
 * Cross-file runtime container and served-context findings over parsed YAML model documents
 * (for `bp validate` and MCP `get_validation`).
 *
 * @param {Array<{ relFile: string, data: unknown }>} documents
 * @returns {{ errors: Array<{ file: string, message: string }>, warnings: Array<{ file: string, message: string }> }}
 */
export function serviceRunsInFindings(documents) {
  /** @type {Set<string>} */
  const allDeclaredIds = new Set();
  /** @type {EvaluatedService[]} */
  const services = [];
  /** @type {Array<{ id: string }>} */
  const contexts = [];
  /** @type {Map<string, string | null>} */
  const partyKinds = new Map();
  /** @type {EvaluatedResource[]} */
  const resources = [];

  for (const { relFile, data } of documents) {
    if (!data || typeof data !== "object") {
      continue;
    }
    const declaredHere = new Map();
    collectIds(data, declaredHere, new Map(), [relFile]);
    for (const id of declaredHere.keys()) {
      allDeclaredIds.add(id);
    }

    const schemaType = detectSchemaType(relFile);
    const docRecord = /** @type {Record<string, unknown>} */ (data);

    if (schemaType === "arch" || schemaType === "organization") {
      const parties = docRecord.parties;
      if (Array.isArray(parties)) {
        for (const party of parties) {
          if (!party || typeof party !== "object") {
            continue;
          }
          const partyRecord = /** @type {Record<string, unknown>} */ (party);
          const partyId = typeof partyRecord.id === "string" && partyRecord.id.length > 0 ? partyRecord.id : null;
          if (partyId === null) {
            continue;
          }
          const partyKind = typeof partyRecord.kind === "string" && partyRecord.kind.length > 0 ? partyRecord.kind : null;
          if (!partyKinds.has(partyId)) {
            partyKinds.set(partyId, partyKind);
          } else if (partyKinds.get(partyId) === null && partyKind !== null) {
            partyKinds.set(partyId, partyKind);
          }
        }
      }
    }

    if (schemaType === "infrastructure") {
      const docResources = docRecord.resources;
      if (Array.isArray(docResources)) {
        docResources.forEach((resource, index) => {
          if (!resource || typeof resource !== "object") {
            return;
          }
          const record = /** @type {Record<string, unknown>} */ (resource);
          const id = typeof record.id === "string" ? record.id : "";
          const kind = typeof record.kind === "string" && record.kind.length > 0 ? record.kind : null;
          const hasSystemRef = Object.hasOwn(record, "system_ref") && record.system_ref !== undefined;
          const hasServesContextRefs = Object.hasOwn(record, "serves_context_refs") && record.serves_context_refs !== undefined;
          const loc = [relFile, "resources", `[${index}]`].join(".");
          resources.push({
            handle: loc,
            id,
            kind,
            hasSystemRef,
            systemRef: record.system_ref,
            hasServesContextRefs,
            servesContextRefs: record.serves_context_refs,
            file: relFile,
            loc,
          });
        });
      }
      continue;
    }

    if (schemaType !== "arch") {
      continue;
    }

    const docSystemDefault =
      typeof docRecord.system_ref === "string" && docRecord.system_ref.length > 0
        ? docRecord.system_ref
        : null;

    for (const declared of archContextsOf(data)) {
      const contextId = typeof declared.context.id === "string" && declared.context.id.length > 0 ? declared.context.id : null;
      if (contextId !== null) {
        contexts.push({ id: contextId });
      }
      const partyId =
        declared.party && typeof declared.party.id === "string" && declared.party.id.length > 0
          ? declared.party.id
          : null;
      for (const [service, pathStack] of servicesOf(declared)) {
        const record = /** @type {Record<string, unknown>} */ (service);
        const id = typeof record.id === "string" ? record.id : "";
        const kind = typeof record.kind === "string" && record.kind.length > 0 ? record.kind : null;
        const hasRunsIn = Object.hasOwn(record, "runs_in") && record.runs_in !== undefined;
        const hasServers = Object.hasOwn(record, "servers") && record.servers !== undefined;
        const hasStandaloneRuntime = Object.hasOwn(record, "standalone_runtime") && record.standalone_runtime !== undefined;
        const hasServesContextRefs = Object.hasOwn(record, "serves_context_refs") && record.serves_context_refs !== undefined;
        let effectiveSystem = null;
        if (declared.party !== null) {
          effectiveSystem = partyId;
        } else if (typeof record.system_ref === "string" && record.system_ref.length > 0) {
          effectiveSystem = record.system_ref;
        } else {
          effectiveSystem = docSystemDefault;
        }
        const loc = [relFile, ...pathStack, "runs_in"].join(".");
        services.push({
          handle: loc,
          id,
          kind,
          hasRunsIn,
          runsIn: record.runs_in,
          hasServers,
          hasStandaloneRuntime,
          standaloneRuntime: record.standalone_runtime,
          hasServesContextRefs,
          servesContextRefs: record.serves_context_refs,
          effectiveSystem,
          file: relFile,
          loc,
        });
      }
    }
  }

  const result = evaluateServiceRunsIn(
    services,
    allDeclaredIds,
    {
      reportMissing: false,
      reportSchemaErrors: false,
    },
    {
      contexts,
      partyKinds,
      resources,
    },
  );

  return {
    errors: result.errors.map(({ file, message }) => ({ file, message })),
    warnings: result.warnings.map(({ file, message }) => ({ file, message })),
  };
}

/**
 * Evaluate built/replayed model entities and relations, returning both errors and warnings keyed by entity handle.
 *
 * @param {{ entities?: Array<any>, relations?: Array<any> }} model
 * @returns {{ errors: Map<string, string[]>, warnings: Map<string, string[]> }}
 */
export function evaluateContainerModel(model) {
  const entities = model?.entities ?? [];
  const relations = model?.relations ?? [];

  /** @type {Map<string, any>} */
  const entityById = new Map();
  /** @type {Map<string, string>} */
  const partyIdByFileAndName = new Map();
  /** @type {Set<string>} */
  const allDeclaredIds = new Set();
  /** @type {Array<{ id: string }>} */
  const contexts = [];
  /** @type {Map<string, string | null>} */
  const partyKinds = new Map();

  for (const entity of entities) {
    entityById.set(entity.id, entity);
    const data = entity.data ?? {};
    const declaredId = typeof data.id === "string" && data.id.length > 0 ? data.id : entity.displayId;
    if (typeof declaredId === "string" && declaredId.length > 0) {
      allDeclaredIds.add(declaredId);
    }
    if (entity.type === "Context") {
      if (typeof data.id === "string" && data.id.length > 0) {
        contexts.push({ id: data.id });
      }
      continue;
    }
    if (entity.type !== "Party") {
      continue;
    }
    const partyName = typeof data.name === "string" ? data.name : entity.displayId ?? "";
    if (typeof declaredId === "string" && declaredId.length > 0) {
      partyIdByFileAndName.set(`${entity.fileOrigin ?? ""}|${partyName}`, declaredId);
      const kind = typeof data.kind === "string" && data.kind.length > 0 ? data.kind : null;
      if (!partyKinds.has(declaredId)) {
        partyKinds.set(declaredId, kind);
      } else if (partyKinds.get(declaredId) === null && kind !== null) {
        partyKinds.set(declaredId, kind);
      }
    }
  }

  /** @type {Map<string, string>} */
  const systemByServiceHandle = new Map();
  for (const relation of relations) {
    if (relation.type !== "system_ref") {
      continue;
    }
    const sourceId = relation.source_entity_id ?? relation.source;
    const targetId = relation.target_entity_id ?? relation.target;
    if (typeof sourceId !== "string" || typeof targetId !== "string") {
      continue;
    }
    if (systemByServiceHandle.has(sourceId)) {
      continue;
    }
    const sourceEntity = entityById.get(sourceId);
    if (sourceEntity && sourceEntity.type !== "Service") {
      continue;
    }
    const target = entityById.get(targetId);
    if (!target) {
      continue;
    }
    const targetDeclared =
      typeof target.data?.id === "string" && target.data.id.length > 0
        ? target.data.id
        : target.displayId;
    if (typeof targetDeclared === "string" && targetDeclared.length > 0) {
      systemByServiceHandle.set(sourceId, targetDeclared);
    }
  }

  /** @type {EvaluatedService[]} */
  const services = [];
  /** @type {EvaluatedResource[]} */
  const resources = [];

  for (const entity of entities) {
    const data = entity.data ?? {};
    if (entity.type === "Service") {
      const id = typeof data.id === "string" && data.id.length > 0 ? data.id : (entity.displayId ?? entity.id);
      const kind = typeof data.kind === "string" && data.kind.length > 0 ? data.kind : null;
      const hasRunsIn = Object.hasOwn(data, "runs_in") && data.runs_in !== undefined;
      const hasServers = Object.hasOwn(data, "servers") && data.servers !== undefined;
      const hasStandaloneRuntime = Object.hasOwn(data, "standalone_runtime") && data.standalone_runtime !== undefined;
      const hasServesContextRefs = Object.hasOwn(data, "serves_context_refs") && data.serves_context_refs !== undefined;

      let effectiveSystem = systemByServiceHandle.get(entity.id) ?? null;
      if (effectiveSystem === null && typeof data._party === "string" && data._party.length > 0) {
        effectiveSystem = partyIdByFileAndName.get(`${entity.fileOrigin ?? ""}|${data._party}`) ?? null;
      }
      if (effectiveSystem === null && typeof data.system_ref === "string" && data.system_ref.length > 0) {
        effectiveSystem = data.system_ref;
      }
      if (effectiveSystem === null && typeof data._system_ref_default === "string" && data._system_ref_default.length > 0) {
        effectiveSystem = data._system_ref_default;
      }

      services.push({
        handle: entity.id,
        id,
        kind,
        hasRunsIn,
        runsIn: data.runs_in,
        hasServers,
        hasStandaloneRuntime,
        standaloneRuntime: data.standalone_runtime,
        hasServesContextRefs,
        servesContextRefs: data.serves_context_refs,
        effectiveSystem,
        file: entity.fileOrigin ?? "",
        loc: "",
      });
    } else if (entity.type === "InfraResource") {
      const id = typeof data.id === "string" && data.id.length > 0 ? data.id : (entity.displayId ?? entity.id);
      const kind = typeof data.kind === "string" && data.kind.length > 0 ? data.kind : null;
      const hasSystemRef = Object.hasOwn(data, "system_ref") && data.system_ref !== undefined;
      const hasServesContextRefs = Object.hasOwn(data, "serves_context_refs") && data.serves_context_refs !== undefined;
      resources.push({
        handle: entity.id,
        id,
        kind,
        hasSystemRef,
        systemRef: data.system_ref,
        hasServesContextRefs,
        servesContextRefs: data.serves_context_refs,
        file: entity.fileOrigin ?? "",
        loc: "",
      });
    }
  }

  const result = evaluateServiceRunsIn(
    services,
    allDeclaredIds,
    {
      reportMissing: true,
      reportSchemaErrors: true,
    },
    {
      contexts,
      partyKinds,
      resources,
    },
  );

  /** @type {Map<string, string[]>} */
  const errorsByHandle = new Map();
  for (const error of result.errors) {
    const list = errorsByHandle.get(error.handle) ?? [];
    list.push(error.message);
    errorsByHandle.set(error.handle, list);
  }

  /** @type {Map<string, string[]>} */
  const warningsByHandle = new Map();
  for (const warning of result.warnings) {
    const list = warningsByHandle.get(warning.handle) ?? [];
    list.push(warning.message);
    warningsByHandle.set(warning.handle, list);
  }

  return { errors: errorsByHandle, warnings: warningsByHandle };
}

/**
 * Semantic error findings over a built or checkable model (`entities`, `relations`),
 * keyed by entity handle (`entity.id`).
 *
 * @param {{ entities?: Array<any>, relations?: Array<any> }} model
 * @returns {Map<string, string[]>}
 */
export function serviceRunsInModelFindings(model) {
  return evaluateContainerModel(model).errors;
}

/**
 * Semantic warning findings over a built or checkable model (`entities`, `relations`),
 * keyed by entity handle (`entity.id`).
 *
 * @param {{ entities?: Array<any>, relations?: Array<any> }} model
 * @returns {Map<string, string[]>}
 */
export function serviceRunsInModelWarnings(model) {
  return evaluateContainerModel(model).warnings;
}
