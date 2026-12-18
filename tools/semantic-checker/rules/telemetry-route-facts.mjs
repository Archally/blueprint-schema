/** Compare the signals of two resolved telemetry records. */
export function telemetrySignalsDisagree(/** @type {unknown} */ first, /** @type {unknown} */ second) {
  return first !== second;
}

/** Whether a resolved input ends away from the endpoint forwarding it. */
export function telemetryInputEndsAwayFromSource(/** @type {unknown} */ inputTarget, /** @type {unknown} */ outputSource) {
  return inputTarget !== outputSource;
}

/** Whether both hops declare environments and their declared sets are disjoint. */
export function telemetryEnvironmentsDisjoint(/** @type {readonly string[]} */ output, /** @type {readonly string[]} */ input) {
  return output.length > 0 && input.length > 0 && !input.some(environment => output.includes(environment));
}

const ENVIRONMENT_ID = /^([a-z][a-z0-9-]*\.)?ENV\d{3,}$/;

/**
 * An endpoint with typed per-environment configuration excludes unlisted environments.
 * @param {unknown} environments
 * @param {string} environment
 * @param {ReadonlySet<string>} [catalog]
 */
export function telemetryEndpointExcludesEnvironment(environments, environment, catalog) {
  if (!environments || typeof environments !== 'object' || Array.isArray(environments)) return false;
  const keys = Object.keys(environments);
  if (keys.includes('ALL')) return false;
  const typed = keys.filter(key => catalog ? catalog.has(key) : ENVIRONMENT_ID.test(key));
  return typed.length > 0 && !typed.includes(environment);
}

/** Whether a resolved stream is outside the store named as target of a flow or query. */
export function telemetryStreamOutsideStore(/** @type {unknown} */ owner, /** @type {string} */ store) {
  return owner !== store;
}
