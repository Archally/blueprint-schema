/**
 * Whether a message's payload model gives an example value.
 *
 * Not expressible in the rule DSL: the subject is the operation, the evidence is the model its
 * `payload_model` edge reaches and every model that model references through `$ref`, searched for an
 * `example` or a non-empty `examples` list. The DSL tests a field's presence on the subject, not a
 * walk through another entity's schema tree.
 *
 * The walk follows the schema positions an AsyncAPI generator composes a message example from:
 * `example`, `examples`, `$ref`, `properties`, `items`, `allOf`, `oneOf` and `anyOf`. A property
 * named `example` is a property, not an example value, because properties are read as schemas.
 */

const PAYLOAD_MODEL = 'payload_model';
const MESSAGE_EDGES = new Set(['contract_sends', 'contract_receives']);
const SECTION_TO_CATEGORY = { schemas: 'schema', 'x-field': 'x-field', 'x-parameter': 'x-parameter' };
const LIST_KEYWORDS = ['allOf', 'oneOf', 'anyOf'];

/** Per model: the edges and models this module reads, indexed once. */
const cache = new WeakMap();

function indexOf(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const byHandle = new Map();
  const modelsByName = new Map();
  for (const entity of model.entities ?? []) {
    byHandle.set(entity.id, entity);
    if (entity.type !== 'Models') continue;
    const name = typeof entity.data?._schemaName === 'string' ? entity.data._schemaName : entity.displayId;
    const list = modelsByName.get(name) ?? [];
    list.push(entity);
    modelsByName.set(name, list);
  }
  const messages = new Set();
  const payloads = new Map();
  for (const relation of model.relations ?? []) {
    if (MESSAGE_EDGES.has(relation.type)) messages.add(relation.target);
    else if (relation.type === PAYLOAD_MODEL) {
      const list = payloads.get(relation.source) ?? [];
      list.push(relation.target);
      payloads.set(relation.source, list);
    }
  }
  const index = { byHandle, modelsByName, messages, payloads };
  cache.set(model, index);
  return index;
}

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const nonEmpty = (value) => {
  if (typeof value === 'string') return value.trim() !== '';
  if (isRecord(value)) return Object.keys(value).length > 0;
  return false;
};

/** Whether an operation's exchange, one binding or a list of them, names a topic or a queue. */
function namesChannel(exchange) {
  const bindings = Array.isArray(exchange) ? exchange : [exchange];
  return bindings.some((binding) => isRecord(binding) && (nonEmpty(binding.topic) || nonEmpty(binding.queue)));
}

const sliceOf = (entity) => (typeof entity?.fileOrigin === 'string' ? entity.fileOrigin.split('/')[0] : '');

/**
 * The models a `$ref` inside a schema addresses: a JSON Pointer (`#/components/<section>/<Name>`,
 * optionally behind a file part) or a bare component name. Candidates in the referring model's
 * file come first, then its slice, then the whole model.
 */
function referencedModels(index, ref, from) {
  let name = ref;
  let category = '';
  const hash = ref.indexOf('#');
  if (hash >= 0) {
    const segments = ref.slice(hash + 1).split('/').filter((segment) => segment !== '');
    if (segments.length !== 3 || segments[0] !== 'components') return [];
    category = SECTION_TO_CATEGORY[segments[1]] ?? '';
    if (category === '') return [];
    name = segments[2];
  }
  const named = (index.modelsByName.get(name) ?? []).filter((entity) => {
    if (category === '') return true;
    return (entity.data?._modelCategory ?? '') === category;
  });
  const sameFile = named.filter((entity) => entity.fileOrigin === from?.fileOrigin);
  if (sameFile.length > 0) return sameFile;
  const sameSlice = named.filter((entity) => sliceOf(entity) === sliceOf(from));
  if (sameSlice.length > 0) return sameSlice;
  return named;
}

/** Whether a schema, or a schema it reaches, gives an example value. */
function schemaHasExample(index, schema, owner, seenModels, seenObjects) {
  if (!isRecord(schema)) return false;
  if (seenObjects.has(schema)) return false;
  seenObjects.add(schema);
  if (schema.example !== undefined) return true;
  if (Array.isArray(schema.examples) && schema.examples.some((entry) => entry !== undefined)) return true;
  if (typeof schema.$ref === 'string') {
    for (const target of referencedModels(index, schema.$ref, owner)) {
      if (modelHasExample(index, target, seenModels, seenObjects)) return true;
    }
  }
  if (isRecord(schema.properties)) {
    for (const property of Object.values(schema.properties)) {
      if (schemaHasExample(index, property, owner, seenModels, seenObjects)) return true;
    }
  }
  if (schemaHasExample(index, schema.items, owner, seenModels, seenObjects)) return true;
  for (const keyword of LIST_KEYWORDS) {
    if (!Array.isArray(schema[keyword])) continue;
    for (const branch of schema[keyword]) {
      if (schemaHasExample(index, branch, owner, seenModels, seenObjects)) return true;
    }
  }
  return false;
}

function modelHasExample(index, entity, seenModels, seenObjects) {
  if (seenModels.has(entity.id)) return false;
  seenModels.add(entity.id);
  return schemaHasExample(index, entity.data, entity, seenModels, seenObjects);
}

/**
 * A message - an operation whose exchange names a topic or a queue, or one a contract sends or
 * receives - whose payload model, and every model it references, gives no example value. An
 * operation without a payload, or whose payload reference resolves to no model, is left to the
 * rules that report those.
 */
export const messagePayloadWithoutExample = (model, subject) => {
  const index = indexOf(model);
  const isMessage = index.messages.has(subject?.id) || namesChannel(subject?.data?.exchange);
  if (!isMessage) return { ok: true };
  const payloadModels = (index.payloads.get(subject.id) ?? [])
    .map((handle) => index.byHandle.get(handle))
    .filter((entity) => entity?.type === 'Models');
  if (payloadModels.length === 0) return { ok: true };
  for (const entity of payloadModels) {
    if (modelHasExample(index, entity, new Set(), new WeakSet())) return { ok: true };
  }
  const payload = payloadModels.map((entity) => entity.displayId).sort().join('", "');
  return { ok: false, context: { payload } };
};
