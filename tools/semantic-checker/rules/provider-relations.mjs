import { PROVIDER_VERBS } from '../validator/core/arch-shape.mjs';

export { PROVIDER_VERBS };

const providerRelationTypes = new Set(PROVIDER_VERBS.map(verb => `contract_${verb}s`));

/** @param {string} type */
export function isProviderRelation(type) {
  return providerRelationTypes.has(type);
}
