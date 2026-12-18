const documentCouplings = new Set(['shareddata', 'scheduledtransfer']);
const cache = new WeakMap();

function index(model) {
  const cached = cache.get(model);
  if (cached) return cached;

  const entities = new Map((model.entities ?? []).map(entity => [entity.id, entity]));
  const servicesByContract = new Map();
  for (const { type, source, target } of model.relations ?? []) {
    if (type !== 'provides') continue;
    if (entities.get(source)?.type !== 'Service') continue;
    if (entities.get(target)?.type !== 'Contract') continue;
    const services = servicesByContract.get(target) ?? new Set();
    services.add(source);
    servicesByContract.set(target, services);
  }

  const reads = new Map();
  const writes = new Map();
  for (const { type, source, target } of model.relations ?? []) {
    if (type !== 'contract_reads' && type !== 'contract_writes') continue;
    if (entities.get(target)?.type !== 'Operation') continue;
    const services = servicesByContract.get(source);
    if (services?.size !== 1) continue;
    const contract = entities.get(source);
    const coupling = contract.data?._contractType;
    if (!documentCouplings.has(coupling)) continue;

    const endsByOperation = type === 'contract_reads' ? reads : writes;
    const ends = endsByOperation.get(target) ?? new Map();
    const [service] = services;
    ends.set(source, { contract, service, coupling });
    endsByOperation.set(target, ends);
  }

  const result = { reads, writes };
  cache.set(model, result);
  return result;
}

export function areDocumentCounterparts(first, second) {
  return first.coupling === second.coupling && first.service !== second.service;
}

export function documentEnds(model, operationId) {
  const { reads, writes } = index(model);
  return {
    readers: [...(reads.get(operationId)?.values() ?? [])],
    writers: [...(writes.get(operationId)?.values() ?? [])],
  };
}

function checkCounterpart(ends, counterparts) {
  const unmatched = ends.filter(end => !counterparts.some(other => areDocumentCounterparts(end, other)));
  if (unmatched.length === 0) return { ok: true };

  return {
    ok: false,
    context: {
      contracts: unmatched
        .map(({ contract, coupling }) => `"${contract.displayId ?? contract.id}" (${coupling})`)
        .sort()
        .join(', '),
    },
  };
}

export function documentReadWithoutWriter(model, subject) {
  const { readers, writers } = documentEnds(model, subject.id);
  return checkCounterpart(readers, writers);
}

export function documentWriteWithoutReader(model, subject) {
  const { readers, writers } = documentEnds(model, subject.id);
  return checkCounterpart(writers, readers);
}
