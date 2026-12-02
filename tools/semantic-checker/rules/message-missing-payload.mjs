/**
 * Whether a message the AsyncAPI contract emits needs a payload the model does not describe.
 *
 * Not expressible in the rule DSL: the evidence is the correlation ID the emitted message carries
 * once its traits are applied, and those traits come from four places - the operation's bounded
 * context, the channel its async exchange names, a contract's queue subscription on the receiving
 * side, and the operation itself - each a reference to a trait model elsewhere in the graph.
 *
 * The rule restates how the AsyncAPI generator selects what it emits, because a portable rule cannot
 * import the generator: a contract's `send`/`receive` reference names an operation by its id or by
 * the `domain:key` form derived from its name (`operationKeyOf`, the generator's derivation), the
 * operation's selected asynchronous exchange must resolve a channel address, and a background job
 * (`x-hangfire`) reads no receive-side queue subscription. A parity test generates and checks one
 * fixture to prove the two agree.
 *
 * The subject is the operation, reported once however many documents, sides or transports show its
 * message. The rule reads only operations with no `payload.schema`, emitted as a message, whose
 * effective correlation ID points into the payload (the shared `message-body-evidence` predicate,
 * which the AsyncAPI page renderer also calls). Where `exchange-missing-payload` would report the
 * operation under its own default trigger, that rule owns the subject and this one stays silent, so
 * a project's override of either rule never moves a finding to the other.
 */
import { effectiveCorrelation, messageBodyState } from './message-body-evidence.mjs';

const ASYNCAPI_CONTRACT = 'asyncapi';
const RESPONSE_MODEL = 'response_model';
const OPERATION_KINDS = new Set(['command', 'event', 'query', 'document']);
const CHANNEL_KINDS = new Set(['topic', 'queue']);
const TRAIT_CATEGORIES = new Set(['messageTrait', 'messageTraits']);
const HTTP_PROTOCOLS = new Set(['http', 'http-sse']);
const ASYNC_PROTOCOLS = new Set(['amqp', 'amqp091', 'amqp1', 'mqtt', 'kafka']);
const RPC_PROTOCOLS = new Set(['tcp', 'tds/tcp', 'grpc', 'trpc', 'orpc', 'json-rpc', 'x-ws', 'stdio']);
const NON_ASYNC_PROTOCOLS = new Set(['http', 'http-sse', 'grpc', 'trpc', 'orpc', 'stdio']);
const BACKGROUND_JOB_PROTOCOL = 'x-hangfire';

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const nonEmpty = (value) => {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (Array.isArray(value)) return value.length > 0;
  if (isRecord(value)) return Object.keys(value).length > 0;
  return true;
};

const stringList = (value) => (Array.isArray(value) ? value.filter((entry) => typeof entry === 'string' && entry !== '') : []);

const text = (value) => (typeof value === 'string' ? value : '');

/**
 * The `domain:key` key the AsyncAPI generator derives from an operation name: words split at a
 * lowercase-to-uppercase boundary and at spaces, hyphens and underscores, then camel-cased.
 * @param {string} name
 */
export function operationKeyOf(name) {
  const words = name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[\s_-]+/)
    .filter(Boolean);
  return words
    .map((word, index) => {
      if (index === 0) {
        return word.toLowerCase();
      }
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join('');
}

/** The generator's bounded context of an operation: the first folder of its file. */
const fileContextOf = (entity) => text(entity?.fileOrigin).split('/')[0];

/** The generator's name of an operation: its declared name, else its term. */
const generatorNameOf = (entity) => text(entity?.data?.name) || text(entity?.term);

/** The bounded context of an entity: its declared scope, else the first folder of its file. */
function contextOf(entity) {
  const scope = entity?.data?._scope;
  if (typeof scope === 'string' && scope.trim() !== '') return scope.trim();
  const file = entity?.fileOrigin;
  if (typeof file === 'string' && file.includes('/')) return file.slice(0, file.indexOf('/'));
  return '';
}

/** Per model: contracts, channels, traits and response edges, indexed once. */
const cache = new WeakMap();

function indexOf(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const channels = new Map();
  const traits = new Map();
  // The generator's lookup of a contract reference: the declared id, then the derived `domain:key`
  // form, later operations replacing earlier ones under the same reference.
  const operationByRef = new Map();
  const contracts = [];
  for (const entity of model.entities ?? []) {
    if (entity.type === 'Operation') {
      if (!OPERATION_KINDS.has(entity.data?.kind)) continue;
      const id = text(entity.data?.id);
      if (id !== '') operationByRef.set(id, entity);
      const context = fileContextOf(entity);
      const name = generatorNameOf(entity);
      if (context === '') continue;
      if (name === '') continue;
      operationByRef.set(`${context}:${operationKeyOf(name)}`, entity);
      continue;
    }
    if (entity.type === 'Contract') {
      if (entity.data?._contractType === ASYNCAPI_CONTRACT) contracts.push(entity);
      continue;
    }
    if (entity.type === 'MessageChannel') {
      const data = entity.data ?? {};
      // The generator reads a declared channel only with an id, a name and a known kind, the last declaration winning.
      const id = typeof data.id === 'string' ? data.id : entity.displayId;
      const name = text(data.name);
      if (!id) continue;
      if (name === '') continue;
      if (!CHANNEL_KINDS.has(data.kind)) continue;
      channels.set(id, { ...data, address: text(data.address) || name });
      continue;
    }
    if (entity.type !== 'Models') continue;
    const data = entity.data ?? {};
    if (!TRAIT_CATEGORIES.has(data._modelCategory)) continue;
    // The generator emits a trait only with a model id and a headers model, first declaration wins.
    const modelId = typeof data['x-model-id'] === 'string' ? data['x-model-id'].trim() : '';
    const headers = typeof data.headers === 'string' ? data.headers.trim() : '';
    if (modelId === '') continue;
    if (headers === '') continue;
    if (traits.has(modelId)) continue;
    traits.set(modelId, data);
  }
  const contractsByOperation = new Map();
  for (const contract of contracts) {
    const sideLists = [['send', stringList(contract.data?.send)], ['receive', stringList(contract.data?.receive)]];
    for (const [side, references] of sideLists) {
      for (const reference of references) {
        const operation = operationByRef.get(reference);
        if (!operation) continue;
        const list = contractsByOperation.get(operation.id) ?? new Map();
        const sides = list.get(contract) ?? { send: false, receive: false };
        sides[side] = true;
        list.set(contract, sides);
        contractsByOperation.set(operation.id, list);
      }
    }
  }
  const responding = new Set();
  for (const relation of model.relations ?? []) {
    if (relation.type === RESPONSE_MODEL) responding.add(relation.source);
  }
  const metadataTraits = isRecord(model.metadata?.domain_message_traits) ? model.metadata.domain_message_traits : {};
  const index = { channels, traits, contractsByOperation, responding, metadataTraits };
  cache.set(model, index);
  return index;
}

function exchangesOf(operation) {
  const exchange = operation?.data?.exchange;
  const list = Array.isArray(exchange) ? exchange : [exchange];
  return list.filter(isRecord);
}

const protocolOf = (exchange) => (typeof exchange?.protocol === 'string' ? exchange.protocol : '');

/** Whether an exchange declares a topic or a queue binding, present in any shape, as the generator tests it. */
const hasBinding = (exchange) => Boolean(exchange?.topic) || Boolean(exchange?.queue);

/** Whether a contract generator files this exchange as asynchronous (by protocol, else by binding). */
function isAsyncKind(exchange) {
  const protocol = protocolOf(exchange);
  if (HTTP_PROTOCOLS.has(protocol)) return false;
  if (RPC_PROTOCOLS.has(protocol)) return false;
  if (ASYNC_PROTOCOLS.has(protocol)) return true;
  if (exchange.method) return false;
  return hasBinding(exchange);
}

/** The exchange whose channel supplies channel traits: the first naming a topic or queue, else the first asynchronous protocol. */
function traitExchange(exchanges) {
  const explicit = exchanges.find(hasBinding);
  if (explicit) return explicit;
  return exchanges.find((exchange) => {
    const protocol = protocolOf(exchange);
    if (protocol === '') return false;
    return !NON_ASYNC_PROTOCOLS.has(protocol);
  });
}

/** The exchange the AsyncAPI document places the message on. */
function placedExchange(exchanges) {
  const placed = exchanges.find((exchange) => {
    const protocol = protocolOf(exchange);
    if (protocol === BACKGROUND_JOB_PROTOCOL) return true;
    if (hasBinding(exchange)) return true;
    if (ASYNC_PROTOCOLS.has(protocol)) return true;
    if (protocol === 'amqps') return true;
    if (!protocol.startsWith('x-')) return false;
    if (protocol === 'x-ws') return false;
    if (exchange.endpoint) return false;
    return !exchange.method;
  });
  return placed ?? exchanges[0];
}

const channelRefOf = (exchange) => exchange?.topic?.channel_ref ?? exchange?.queue?.channel_ref;

/**
 * The queue a receiving document reads the operation from: the contract's subscription, when it names
 * a declared queue and the operation is not a background job, whose subscription the generator ignores.
 */
function subscriptionQueueOf(contract, placed, receiving, index) {
  if (!receiving) return undefined;
  if (protocolOf(placed) === BACKGROUND_JOB_PROTOCOL) return undefined;
  const subscriptionRef = contract.data?.subscription?.channel_ref;
  if (typeof subscriptionRef !== 'string') return undefined;
  const subscribed = index.channels.get(subscriptionRef);
  if (subscribed?.kind !== 'queue') return undefined;
  return { ref: subscriptionRef, channel: subscribed };
}

/**
 * The channel address the generator places the message on in one document: the subscription queue a
 * receiving document reads, else the selected exchange's topic name, its queue name, or the address
 * of the channel it names. Empty when none resolves, and the generator then emits no message.
 */
function addressOf(placed, subscription, index) {
  if (subscription) return subscription.channel.address;
  const topicName = text(placed?.topic?.name);
  if (topicName !== '') return topicName;
  const queueName = text(placed?.queue?.name);
  if (queueName !== '') return queueName;
  const named = index.channels.get(text(channelRefOf(placed)));
  return text(named?.address);
}

/**
 * Whether `exchange-missing-payload` reports the operation under its default trigger: an exchange,
 * no `payload.schema`, no single queue binding, and no success response model.
 */
function exchangeRuleReports(operation, index) {
  const data = operation.data ?? {};
  if (!nonEmpty(data.exchange)) return false;
  if (nonEmpty(data.payload?.schema)) return false;
  if (isRecord(data.exchange) && nonEmpty(data.exchange.queue)) return false;
  return !index.responding.has(operation.id);
}

/** Each applied trait's correlation ID, in the order the generator applies the traits to one projection. */
function appliedCorrelations(operation, exchanges, subscription, index) {
  const data = operation.data ?? {};
  const contextTraits = stringList(index.metadataTraits[contextOf(operation)]);
  const context = contextTraits.length > 0 ? contextTraits : stringList(data._context_message_traits);
  const channelRef = channelRefOf(traitExchange(exchanges));
  const channel = typeof channelRef === 'string' ? stringList(index.channels.get(channelRef)?.message_traits) : [];
  let subscriptionTraits = [];
  const placed = placedExchange(exchanges);
  if (subscription && subscription.ref !== channelRefOf(placed)) {
    subscriptionTraits = stringList(subscription.channel.message_traits);
  }
  const ordered = [...context, ...channel, ...subscriptionTraits, ...stringList(data.message_traits)];
  return ordered
    .map((reference) => index.traits.get(reference))
    .filter((trait) => trait !== undefined)
    .map((trait) => trait.correlationId);
}

/**
 * An operation the AsyncAPI contract emits as a message with no payload, whose effective correlation
 * ID on at least one projection points into the payload, and which `exchange-missing-payload` does not
 * already report.
 */
export const messageMissingPayload = (model, subject) => {
  const data = subject?.data ?? {};
  if (nonEmpty(data.payload?.schema)) return { ok: true };
  const index = indexOf(model);
  const contracts = index.contractsByOperation.get(subject.id);
  if (!contracts) return { ok: true };
  const exchanges = exchangesOf(subject);
  if (!exchanges.some(isAsyncKind)) return { ok: true };
  if (exchangeRuleReports(subject, index)) return { ok: true };
  const placed = placedExchange(exchanges);
  // One message per contract document; a document that also receives the operation reads it from its
  // subscription queue and applies that queue's traits to the message.
  for (const [contract, sides] of contracts) {
    const subscription = subscriptionQueueOf(contract, placed, sides.receive, index);
    if (addressOf(placed, subscription, index) === '') continue;
    const correlation = effectiveCorrelation(undefined, appliedCorrelations(subject, exchanges, subscription, index));
    if (messageBodyState({ hasPayload: false, correlationLocation: correlation?.location }) === 'expected') {
      return { ok: false, context: { location: correlation.location.trim() } };
    }
  }
  return { ok: true };
};
