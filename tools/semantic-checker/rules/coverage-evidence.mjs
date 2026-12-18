const indexes = new WeakMap();
const testPairIndexes = new WeakMap();

/** Resolved test-owned validates links, indexed in both directions by internal entity ID. */
export function testOwnedCoverage(model) {
  const cached = testPairIndexes.get(model);
  if (cached) return cached;

  const entities = new Map((model.entities ?? []).map((entity) => [entity.id, entity]));
  const testsByTarget = new Map();
  const targetsByTest = new Map();
  for (const relation of model.relations ?? []) {
    if (relation.type !== 'validates' && relation.type !== 'validated-by') continue;
    const source = relation.source ?? relation.source_entity_id;
    const target = relation.target ?? relation.target_entity_id;
    if (entities.get(source)?.type !== 'TestCase') continue;
    const declaration = entities.get(target);
    if (!declaration || declaration.type === 'Missing') continue;

    addPair(testsByTarget, target, source);
    addPair(targetsByTest, source, target);
  }
  const pairs = { testsByTarget, targetsByTest };
  testPairIndexes.set(model, pairs);
  return pairs;
}

function addPair(index, key, value) {
  const matches = index.get(key) ?? new Set();
  matches.add(value);
  index.set(key, matches);
}

function index(model) {
  let built = indexes.get(model);
  if (built) return built;

  const entities = new Map((model.entities ?? []).map((entity) => [entity.id, entity]));
  const contexts = new Map();
  const payloads = new Set();
  const responses = new Set();
  for (const relation of model.relations ?? []) {
    const source = relation.source ?? relation.source_entity_id;
    const target = relation.target ?? relation.target_entity_id;
    const sourceKind = entities.get(source)?.type;
    const targetKind = entities.get(target)?.type;
    if (relation.type === 'handled_by' && sourceKind === 'Operation'
      && (targetKind === 'Context' || targetKind === 'BoundedContext')) {
      const current = contexts.get(source) ?? new Set();
      current.add(target);
      contexts.set(source, current);
    }
    if (sourceKind === 'Operation' && targetKind === 'Models') {
      if (relation.type === 'payload_model') payloads.add(target);
      if (relation.type === 'response_model') responses.add(target);
    }
  }
  built = { contexts, payloads, responses };
  indexes.set(model, built);
  return built;
}

export function operationContextIds(model, operationId) {
  return [...(index(model).contexts.get(operationId) ?? [])];
}

export function operationIsBound(model, subject) {
  return { ok: index(model).contexts.has(subject.id) };
}

export function payloadModelIsBound(model, subject) {
  const { payloads, responses } = index(model);
  const readModel = subject.data?.purpose === 'read-model';
  return { ok: payloads.has(subject.id) || (readModel && responses.has(subject.id)) };
}

export function ruleIsValidated(model, subject) {
  return { ok: testOwnedCoverage(model).testsByTarget.has(subject.id) };
}

export function testValidatesDeclaration(model, subject) {
  return { ok: testOwnedCoverage(model).targetsByTest.has(subject.id) };
}
