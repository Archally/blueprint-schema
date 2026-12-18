type BindingParams = Readonly<Record<string, string | number | boolean>>;

interface BindingModule {
  ref: string;
  version_pin?: string;
  system?: string;
}

export interface BindingDeclaration {
  id: string;
  need_ref?: string;
  type_ref?: string;
  environment_ref?: string;
  resource_ref?: string;
  module?: BindingModule;
  profile?: string;
  params?: BindingParams;
}

/** Call once per service need and resolved environment. The need ID may be shared across services. */
export interface BindingNeed {
  id?: string;
  type_ref?: string;
  params?: BindingParams;
}

export interface BindingEnvironment {
  id?: string;
  name?: string;
  param_overlay?: BindingParams;
}

export interface EffectiveBindingValue {
  type_ref?: string;
  resource_ref?: string;
  module?: BindingModule;
  profile?: string;
  params: BindingParams;
}

export type EffectiveBindingSelection<T extends BindingDeclaration> =
  | { status: 'none'; winners: [] }
  | { status: 'selected'; winners: T[]; value: EffectiveBindingValue }
  | { status: 'ambiguous'; winners: T[]; differences: Array<keyof EffectiveBindingValue> };

function rank(binding: BindingDeclaration, need: BindingNeed, environment: BindingEnvironment): number {
  if (binding.environment_ref && binding.environment_ref !== environment.id
      && binding.environment_ref.toLowerCase() !== environment.name?.toLowerCase()) {
    return 0;
  }
  const exactEnvironment = binding.environment_ref ? 1 : 0;
  if (binding.need_ref) {
    if (binding.need_ref !== need.id) return 0;
    if (binding.type_ref && need.type_ref && binding.type_ref !== need.type_ref) return 0;
    return 3 + exactEnvironment;
  }
  if (binding.type_ref && binding.type_ref === need.type_ref) return 1 + exactEnvironment;
  return 0;
}

function effectiveValue(
  binding: BindingDeclaration,
  need: BindingNeed,
  environment: BindingEnvironment,
): EffectiveBindingValue {
  return {
    type_ref: binding.type_ref ?? need.type_ref,
    resource_ref: binding.resource_ref,
    module: binding.module,
    profile: binding.profile,
    params: { ...need.params, ...environment.param_overlay, ...binding.params },
  };
}

const sameParams = (first: BindingParams, second: BindingParams): boolean =>
  Object.keys(first).length === Object.keys(second).length
  && Object.entries(first).every(([key, value]) => Object.hasOwn(second, key) && second[key] === value);

/**
 * Collect the highest-ranked bindings. Equal effective values can share a selection. Conflicting
 * values carry their candidate declarations and differing fields so a caller can report a tie
 * without promoting an arbitrary binding into a winner. This does not resolve references.
 */
export function selectEffectiveBindings<T extends BindingDeclaration>(
  need: BindingNeed,
  environment: BindingEnvironment,
  bindings: readonly T[],
): EffectiveBindingSelection<T> {
  let bestRank = 0;
  let winners: T[] = [];
  for (const binding of bindings) {
    const priority = rank(binding, need, environment);
    if (priority === 0 || priority < bestRank) continue;
    if (priority > bestRank) {
      winners = [];
      bestRank = priority;
    }
    winners.push(binding);
  }

  winners.sort((first, second) => first.id.localeCompare(second.id));
  const first = winners[0];
  if (!first) return { status: 'none', winners: [] };
  const value = effectiveValue(first, need, environment);
  const alternatives = winners.slice(1).map((binding) => effectiveValue(binding, need, environment));
  const differences: Array<keyof EffectiveBindingValue> = [];
  if (alternatives.some((other) => other.type_ref !== value.type_ref)) differences.push('type_ref');
  if (alternatives.some((other) => other.resource_ref !== value.resource_ref)) differences.push('resource_ref');
  if (alternatives.some(({ module }) => module?.ref !== value.module?.ref
      || module?.version_pin !== value.module?.version_pin || module?.system !== value.module?.system)) {
    differences.push('module');
  }
  if (alternatives.some((other) => other.profile !== value.profile)) differences.push('profile');
  if (alternatives.some((other) => !sameParams(other.params, value.params))) differences.push('params');
  if (differences.length > 0) return { status: 'ambiguous', winners, differences };
  return { status: 'selected', winners, value };
}
