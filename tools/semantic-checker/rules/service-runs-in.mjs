import { evaluateContainerModel } from '../validator/core/service-runs-in.mjs';

const cache = new WeakMap();

function evaluatedFor(model) {
  const cached = cache.get(model);
  if (cached) {
    return cached;
  }
  const computed = evaluateContainerModel(model);
  cache.set(model, computed);
  return computed;
}

/**
 * Validate runtime containment, standalone_runtime and serves_context_refs invariants on Services.
 */
export function serviceRunsInInvalid(model, subject) {
  if (!subject) {
    return { ok: true };
  }
  const problems = evaluatedFor(model).errors.get(subject.id) ?? [];
  if (problems.length === 0) {
    return { ok: true };
  }
  return { ok: false, context: { findings: problems.join('; ') } };
}

/**
 * Advisory for legacy scalar `runs_in` declared on a `kind: library` service.
 */
export function serviceLibraryRunsIn(model, subject) {
  if (!subject) {
    return { ok: true };
  }
  const warnings = evaluatedFor(model).warnings.get(subject.id) ?? [];
  if (warnings.length === 0) {
    return { ok: true };
  }
  return { ok: false, context: { findings: warnings.join('; ') } };
}

/**
 * Validate `system_ref` and `serves_context_refs` invariants on InfraResources.
 */
export function resourceContainerInvalid(model, subject) {
  if (!subject) {
    return { ok: true };
  }
  const problems = evaluatedFor(model).errors.get(subject.id) ?? [];
  if (problems.length === 0) {
    return { ok: true };
  }
  return { ok: false, context: { findings: problems.join('; ') } };
}
