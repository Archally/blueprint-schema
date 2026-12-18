import { ENTITY_TYPE } from '../../model/entityTypes.js';
import type { Entity } from '../../model/types.js';
import {
  selectEffectiveBindings,
  type BindingDeclaration,
  type BindingEnvironment,
  type BindingNeed,
} from '../relations/effectiveBindings.js';

/** Record competing effective values on the service whose need they would satisfy. */
export function annotateBindingAmbiguities(entities: Entity[]): void {
  const services = entities.filter(entity => entity.type === ENTITY_TYPE.Service);
  for (const service of services) {
    if (!service.data || !Object.hasOwn(service.data, '_bindingAmbiguities')) continue;
    const { _bindingAmbiguities, ...authored } = service.data;
    service.data = authored;
  }

  const environments = entities
    .filter(entity => entity.type === ENTITY_TYPE.Environment)
    .map(entity => ({ ...entity.data, id: entity.displayId }) as BindingEnvironment);

  const environmentIds = new Set(environments.map(environment => environment.id));
  const assignments = entities
    .filter(entity => entity.type === ENTITY_TYPE.Binding)
    .map(entity => ({ ...entity.data, id: entity.displayId }) as BindingDeclaration);
  if (assignments.length < 2) return;

  // Resolve a scoped declaration once. Exact IDs win over the legacy case-insensitive name.
  const bindings = assignments.flatMap(binding => {
    const ref = binding.environment_ref;
    if (!ref || environmentIds.has(ref)) return [binding];
    if (typeof ref !== 'string') return [];
    const name = ref.toLowerCase();
    const matches = environments.filter(environment =>
      typeof environment.name === 'string' && environment.name.toLowerCase() === name);
    if (matches.length !== 1) return [];
    return [{ ...binding, environment_ref: matches[0].id }];
  });

  // Canonicalized declarations match by ID only. The empty scope also supports default-only models.
  const scopes = environments.length > 0 ? environments : [{}];
  for (const service of services) {
    if (!Array.isArray(service.data?.needs)) continue;
    const needs = service.data.needs as BindingNeed[];
    const ambiguities = needs.flatMap(need => {
      if (!need || (!need.id && !need.type_ref)) return [];
      return scopes.flatMap(environment => {
        const selection = selectEffectiveBindings(need, { ...environment, name: undefined }, bindings);
        if (selection.status !== 'ambiguous') return [];
        return [{
          need: need.id ?? need.type_ref,
          environment: environment.id ?? 'default',
          bindings: selection.winners.map(binding => binding.id),
          differences: selection.differences,
        }];
      });
    });
    if (ambiguities.length > 0) service.data = { ...service.data, _bindingAmbiguities: ambiguities };
  }
}
