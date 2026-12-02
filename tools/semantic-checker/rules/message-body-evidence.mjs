// @ts-check
/**
 * Whether a message without a payload is known to need one.
 *
 * A message can omit its payload for two reasons the model keeps apart: the author has not described
 * the body yet, or the message has no body. Only explicit evidence separates them. The evidence read
 * here is the message's effective correlation ID: when its `location` is a runtime expression into
 * the payload (`$message.payload` or `$message.payload#/...`), the message depends on a body that the
 * model does not describe. A location in the headers, a header model, a content type, a channel kind
 * or a success response says nothing about the body, so such an omission stays unspecified.
 *
 * Two readers ask this question about the same message: the semantic rule `message-missing-payload`,
 * which reads the Blueprint model, and the AsyncAPI page renderer, which reads the generated
 * document. Each adapts its own input to the two facts below and calls `messageBodyState`.
 */

/** The runtime expression prefix that addresses a message's payload. */
export const PAYLOAD_LOCATION_PREFIX = '$message.payload';

/**
 * Whether a correlation ID location addresses the message payload.
 * @param {unknown} location
 * @returns {boolean}
 */
export function locatesPayload(location) {
  if (typeof location !== 'string') {
    return false;
  }
  const trimmed = location.trim();
  if (trimmed === PAYLOAD_LOCATION_PREFIX) {
    return true;
  }
  return trimmed.startsWith(`${PAYLOAD_LOCATION_PREFIX}#`);
}

/**
 * @typedef {{ location: string, description?: string }} Correlation
 */

/**
 * @param {unknown} value
 * @returns {value is Correlation}
 */
function isCorrelation(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  return typeof (/** @type {Record<string, unknown>} */ (value)).location === 'string';
}

/**
 * The correlation ID a message carries once its traits are applied: its own when it declares one,
 * otherwise the last trait in application order that declares one.
 * @param {unknown} ownCorrelation the message's own `correlationId`, if any
 * @param {ReadonlyArray<unknown>} traitCorrelations each applied trait's `correlationId`, in order
 * @returns {Correlation | null}
 */
export function effectiveCorrelation(ownCorrelation, traitCorrelations) {
  if (isCorrelation(ownCorrelation)) {
    return ownCorrelation;
  }
  /** @type {Correlation | null} */
  let effective = null;
  for (const candidate of traitCorrelations) {
    if (isCorrelation(candidate)) {
      effective = candidate;
    }
  }
  return effective;
}

/**
 * @typedef {'modeled' | 'expected' | 'unspecified'} MessageBodyState
 * - `modeled`: the message has a payload (resolved or not; other rules judge the reference).
 * - `expected`: no payload, and the effective correlation ID points into the payload.
 * - `unspecified`: no payload, and nothing says whether the message has a body.
 */

/**
 * @param {{ hasPayload: boolean, correlationLocation?: unknown }} facts
 * @returns {MessageBodyState}
 */
export function messageBodyState(facts) {
  if (facts.hasPayload) {
    return 'modeled';
  }
  if (locatesPayload(facts.correlationLocation)) {
    return 'expected';
  }
  return 'unspecified';
}
