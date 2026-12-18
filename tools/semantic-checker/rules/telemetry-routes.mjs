/**
 * Telemetry routes: what the typed references of the infrastructure `telemetry` section and of
 * `telemetry_roles` leave open, and the schema and the cross-reference walk cannot see.
 *
 * Each reference resolves on its own; these rules read two or more of them against each other: a
 * flow's stream against its target, an input named in `fed_by` against the flow that names it, a
 * flow's environments against its inputs' and its endpoints' configuration, a hop's implementation
 * state against its parts, a legacy sink quote against the list it quotes. A reference that does not
 * resolve is silent here, because it is already a cross-reference error with a file and a location.
 *
 * Every id is matched as the exact string it was declared with, the scope prefix included.
 */

import {
  telemetryEndpointExcludesEnvironment, telemetryEnvironmentsDisjoint,
  telemetryInputEndsAwayFromSource, telemetrySignalsDisagree, telemetryStreamOutsideStore,
} from './telemetry-route-facts.mjs';

/** @param {unknown} value @returns {Record<string, any> | null} */
function asRecord(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? /** @type {Record<string, any>} */ (value) : null;
}

/** @param {unknown} value @returns {string[]} */
function strings(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string' && item !== '') : [];
}

/** Model -> lookups by declared id, computed once per model. */
const cache = new WeakMap();

/** @param {any} model */
function indexOf(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const index = {
    /** @type {Map<string, Record<string, any> | undefined>} */ resources: new Map(),
    /** @type {Map<string, Record<string, any> | undefined>} */ services: new Map(),
    /** @type {Map<string, Record<string, any> | undefined>} */ streams: new Map(),
    /** @type {Map<string, Record<string, any> | undefined>} */ flows: new Map(),
    /** @type {Set<string>} */ packages: new Set(),
  };
  const add = (/** @type {Map<string, any>} */ map, /** @type {unknown} */ id, /** @type {Record<string, any>} */ data) => {
    if (typeof id !== 'string') return;
    map.set(id, map.has(id) ? undefined : data);
  };
  for (const entity of model?.entities ?? []) {
    const data = asRecord(entity?.data) ?? {};
    if (entity.type === 'InfraResource') add(index.resources, entity.displayId, data);
    if (entity.type === 'Service') add(index.services, data.id ?? entity.displayId, data);
    if (entity.type === 'TelemetryStream') add(index.streams, entity.displayId, data);
    if (entity.type === 'TelemetryFlow') add(index.flows, entity.displayId, data);
    if (entity.type === 'Package' && typeof entity.displayId === 'string') index.packages.add(entity.displayId);
  }
  cache.set(model, index);
  return index;
}

/** @param {Record<string, any> | undefined} resource @param {'collector' | 'store' | 'viewer'} role */
function roleOf(resource, role) {
  return asRecord(asRecord(resource?.telemetry_roles)?.[role]);
}

/** @param {any} subject */
function flowOf(subject) {
  return subject?.type === 'TelemetryFlow' ? asRecord(subject.data) : null;
}

/** @param {any} subject */
function idOf(subject) {
  return subject?.data?.id ?? subject?.displayId ?? subject?.id ?? '?';
}

/** @param {string[]} items */
const listed = (items) => items.join(', ');

/** The inputs a flow names in `fed_by` that resolve to a declared flow, with their ids. */
function inputsOf(/** @type {any} */ model, /** @type {Record<string, any>} */ flow) {
  const { flows } = indexOf(model);
  return strings(flow.fed_by).flatMap(id => {
    const input = flows.get(id);
    return input ? [{ id, input }] : [];
  });
}

/** A flow whose target is a resource with neither a collector nor a store role. */
export const telemetryTargetWithoutRole = (/** @type {any} */ model, /** @type {any} */ subject) => {
  const flow = flowOf(subject);
  if (!flow || typeof flow.target !== 'string') return { ok: true };
  const target = indexOf(model).resources.get(flow.target);
  if (!target || roleOf(target, 'collector') || roleOf(target, 'store')) return { ok: true };
  return { ok: false, context: { flow: idOf(subject), target: flow.target } };
};

/** A flow whose `stream_ref` names a stream another store declares. */
export const telemetryStreamNotInTarget = (/** @type {any} */ model, /** @type {any} */ subject) => {
  const flow = flowOf(subject);
  if (!flow || typeof flow.stream_ref !== 'string') return { ok: true };
  const { resources, streams } = indexOf(model);
  const stream = streams.get(flow.stream_ref);
  if (!stream || !resources.get(flow.target) || !telemetryStreamOutsideStore(stream._store, flow.target)) return { ok: true };
  return { ok: false, context: { flow: idOf(subject), stream: flow.stream_ref, store: String(stream._store), target: String(flow.target) } };
};

/** A flow that lands in a stream of its target holding another signal. */
export const telemetryStreamSignalMismatch = (/** @type {any} */ model, /** @type {any} */ subject) => {
  const flow = flowOf(subject);
  if (!flow || typeof flow.stream_ref !== 'string') return { ok: true };
  const { resources, streams } = indexOf(model);
  const stream = streams.get(flow.stream_ref);
  if (!stream || !resources.get(flow.target) || telemetryStreamOutsideStore(stream._store, flow.target) || !telemetrySignalsDisagree(stream.signal, flow.signal)) return { ok: true };
  return { ok: false, context: { flow: idOf(subject), stream: flow.stream_ref, held: String(stream.signal), signal: String(flow.signal) } };
};

/** A flow leaving a collector that names no input, so the route into the collector stops there. */
export const telemetryCollectorOutputWithoutInputs = (/** @type {any} */ model, /** @type {any} */ subject) => {
  const flow = flowOf(subject);
  if (!flow || typeof flow.source !== 'string') return { ok: true };
  const source = indexOf(model).resources.get(flow.source);
  if (!roleOf(source, 'collector') || strings(flow.fed_by).length > 0) return { ok: true };
  return { ok: false, context: { flow: idOf(subject), collector: flow.source } };
};

/** Invalid relay inputs: wrong endpoint, missing collector role, or a transform outside `fed_by`. */
export const telemetryFedByNotIncoming = (/** @type {any} */ model, /** @type {any} */ subject) => {
  const flow = flowOf(subject);
  if (!flow) return { ok: true };
  const { flows, resources, services } = indexOf(model);
  const fedBy = new Set(strings(flow.fed_by));
  const source = resources.get(flow.source);
  const wrong = inputsOf(model, flow)
    .filter(({ input }) => telemetryInputEndsAwayFromSource(input.target, flow.source))
    .map(({ id, input }) => `${id} (ends at ${input.target})`);
  if (fedBy.size > 0 && (source || services.get(flow.source)) && !roleOf(source, 'collector')) {
    wrong.push(`${listed([...fedBy])} (${flow.source} has no collector role)`);
  }
  for (const step of Array.isArray(flow.transforms) ? flow.transforms : []) {
    const transform = asRecord(step);
    for (const id of strings(transform?.applies_to)) {
      if (flows.get(id) && !fedBy.has(id)) {
        wrong.push(`${id} (${transform.kind} applies outside fed_by)`);
      }
    }
  }
  if (wrong.length === 0) return { ok: true };
  return { ok: false, context: { flow: idOf(subject), source: String(flow.source), inputs: listed(wrong) } };
};

/** An input named in `fed_by` that carries another signal. */
export const telemetryFedBySignalMismatch = (/** @type {any} */ model, /** @type {any} */ subject) => {
  const flow = flowOf(subject);
  if (!flow) return { ok: true };
  const wrong = inputsOf(model, flow).filter(({ input }) => telemetrySignalsDisagree(input.signal, flow.signal));
  if (wrong.length === 0) return { ok: true };
  return { ok: false, context: { flow: idOf(subject), signal: String(flow.signal), inputs: listed(wrong.map(({ id, input }) => `${id} (${input.signal})`)) } };
};

/** An input that shares no environment with this flow, where both state their environments. */
export const telemetryRouteCrossesEnvironments = (/** @type {any} */ model, /** @type {any} */ subject) => {
  const flow = flowOf(subject);
  if (!flow) return { ok: true };
  const own = strings(flow.environment_refs);
  if (own.length === 0) return { ok: true };
  const wrong = inputsOf(model, flow)
    .filter(({ input }) => telemetryEnvironmentsDisjoint(own, strings(input.environment_refs)));
  if (wrong.length === 0) return { ok: true };
  return { ok: false, context: { flow: idOf(subject), environments: listed(own), inputs: listed(wrong.map(({ id, input }) => `${id} (${listed(strings(input.environment_refs))})`)) } };
};

/** An as-is hop whose input flow or endpoint states another implementation state. */
export const telemetryAsIsRouteOverPlannedParts = (/** @type {any} */ model, /** @type {any} */ subject) => {
  const flow = flowOf(subject);
  if (!flow || flow.implementation !== 'as-is') return { ok: true };
  const { resources, services } = indexOf(model);
  const parts = [];
  for (const { id, input } of inputsOf(model, flow)) {
    if (typeof input.implementation === 'string' && input.implementation !== 'as-is') parts.push(`${id} (${input.implementation})`);
  }
  for (const endpoint of [flow.source, flow.target]) {
    if (typeof endpoint !== 'string') continue;
    const state = (resources.get(endpoint) ?? services.get(endpoint))?.implementation;
    if (typeof state === 'string' && state !== 'as-is') parts.push(`${endpoint} (${state})`);
  }
  if (parts.length === 0) return { ok: true };
  return { ok: false, context: { flow: idOf(subject), parts: listed(parts) } };
};

/** An input whose log convention differs from this flow's, with no parse or map step for it. */
export const telemetryConventionChangeWithoutTransform = (/** @type {any} */ model, /** @type {any} */ subject) => {
  const flow = flowOf(subject);
  if (!flow || typeof flow.convention_ref !== 'string') return { ok: true };
  const transforms = Array.isArray(flow.transforms) ? flow.transforms.map(asRecord).filter(Boolean) : [];
  const shaped = (/** @type {string} */ input) => transforms.some((transform) => (transform?.kind === 'parse' || transform?.kind === 'map')
    && (!Array.isArray(transform.applies_to) || strings(transform.applies_to).includes(input)));
  const wrong = inputsOf(model, flow).filter(({ id, input }) => typeof input.convention_ref === 'string'
    && input.convention_ref !== flow.convention_ref && !shaped(id));
  if (wrong.length === 0) return { ok: true };
  return { ok: false, context: { flow: idOf(subject), convention: flow.convention_ref, inputs: listed(wrong.map(({ id, input }) => `${id} (${input.convention_ref})`)) } };
};

/** An endpoint whose per-environment configuration names typed environments and not this flow's. */
export const telemetryEndpointNotInEnvironment = (/** @type {any} */ model, /** @type {any} */ subject) => {
  const flow = flowOf(subject);
  if (!flow) return { ok: true };
  const own = strings(flow.environment_refs);
  const { resources } = indexOf(model);
  const missing = [];
  for (const endpoint of [flow.source, flow.target]) {
    if (typeof endpoint !== 'string') continue;
    const configured = resources.get(endpoint)?.environments;
    for (const environment of own) {
      if (telemetryEndpointExcludesEnvironment(configured, environment)) missing.push(`${endpoint} in ${environment}`);
    }
  }
  if (missing.length === 0) return { ok: true };
  return { ok: false, context: { flow: idOf(subject), missing: listed(missing) } };
};

/** A tail flow into a gateway, which runs apart from the files and output it would read. */
export const telemetryTailIntoGateway = (/** @type {any} */ model, /** @type {any} */ subject) => {
  const flow = flowOf(subject);
  if (!flow || flow.acquisition !== 'tail' || typeof flow.target !== 'string') return { ok: true };
  const collector = roleOf(indexOf(model).resources.get(flow.target), 'collector');
  if (collector?.placement !== 'gateway') return { ok: true };
  return { ok: false, context: { flow: idOf(subject), target: flow.target } };
};

/** A `legacy_sink` that is not, character for character, an entry of the source's sink list. */
export const telemetryLegacySinkUnmatched = (/** @type {any} */ model, /** @type {any} */ subject) => {
  const flow = flowOf(subject);
  if (!flow || typeof flow.legacy_sink !== 'string') return { ok: true };
  const list = flow.signal === 'logs' ? 'logs_to' : flow.signal === 'metrics' ? 'metrics_to' : null;
  const source = typeof flow.source === 'string' ? indexOf(model).resources.get(flow.source) : undefined;
  const entries = list ? strings(asRecord(source?.observability)?.[list]) : [];
  if (entries.includes(flow.legacy_sink)) return { ok: true };
  return {
    ok: false,
    context: {
      flow: idOf(subject),
      sink: flow.legacy_sink,
      list: list ? `${flow.source}.observability.${list}` : `a list for ${flow.signal}, which the source has none of`,
    },
  };
};

/** A package named as a flow's instrumentation that the source service does not import. */
export const telemetryInstrumentationNotImported = (/** @type {any} */ model, /** @type {any} */ subject) => {
  const flow = flowOf(subject);
  if (!flow || typeof flow.source !== 'string') return { ok: true };
  const { services, packages } = indexOf(model);
  const service = services.get(flow.source);
  if (!service) return { ok: true };
  const imports = strings(service.imports);
  const missing = strings(flow.instrumentation_refs).filter((ref) => packages.has(ref) && !imports.includes(ref));
  if (missing.length === 0) return { ok: true };
  return { ok: false, context: { flow: idOf(subject), service: flow.source, packages: listed(missing) } };
};

/** @param {any} subject */
function queriesOf(subject) {
  if (subject?.type !== 'InfraResource') return [];
  const viewer = roleOf(asRecord(subject.data) ?? undefined, 'viewer');
  return Array.isArray(viewer?.queries) ? viewer.queries.map(asRecord).filter(Boolean) : [];
}

/** A viewer that queries a resource without a store role. */
export const telemetryViewerQueriesNonStore = (/** @type {any} */ model, /** @type {any} */ subject) => {
  const { resources } = indexOf(model);
  const wrong = queriesOf(subject)
    .map((query) => query?.store_ref)
    .filter((ref) => typeof ref === 'string' && resources.get(ref) && !roleOf(resources.get(ref), 'store'));
  if (wrong.length === 0) return { ok: true };
  return { ok: false, context: { viewer: idOf(subject), stores: listed(wrong) } };
};

/** A viewer query that names a stream another store declares. */
export const telemetryViewerStreamNotInStore = (/** @type {any} */ model, /** @type {any} */ subject) => {
  const { resources, streams } = indexOf(model);
  const wrong = [];
  for (const query of queriesOf(subject)) {
    const store = query?.store_ref;
    if (!resources.get(store)) continue;
    for (const ref of strings(query?.stream_refs)) {
      const stream = streams.get(ref);
      if (stream && telemetryStreamOutsideStore(stream._store, store)) wrong.push(`${ref} (of ${stream._store}, queried as ${store})`);
    }
  }
  if (wrong.length === 0) return { ok: true };
  return { ok: false, context: { viewer: idOf(subject), streams: listed(wrong) } };
};

/** A viewpoint displayed in a resource without a viewer role. */
export const telemetryViewpointViewerWithoutRole = (/** @type {any} */ model, /** @type {any} */ subject) => {
  if (subject?.type !== 'TelemetryViewpoint') return { ok: true };
  const { resources } = indexOf(model);
  const wrong = strings(subject?.data?.viewer_refs).filter((ref) => resources.get(ref) && !roleOf(resources.get(ref), 'viewer'));
  if (wrong.length === 0) return { ok: true };
  return { ok: false, context: { viewpoint: idOf(subject), viewers: listed(wrong) } };
};
