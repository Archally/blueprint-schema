import { isProviderRelation } from './provider-relations.mjs';

const cache = new WeakMap();

function index(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const contracts = new Map((model.entities ?? [])
    .filter(entity => entity.type === 'Contract')
    .map(entity => [entity.id, entity.displayId ?? entity.id]));
  const callers = new Map();
  const providers = new Map();
  for (const { type, source, target, data } of model.relations ?? []) {
    const contract = contracts.get(source);
    if (!contract || typeof data?.transport !== 'string') continue;
    const sides = type === 'contract_calls' ? callers : isProviderRelation(type) ? providers : null;
    if (!sides) continue;
    const ends = sides.get(target) ?? [];
    ends.push({ contract, transport: data.transport });
    sides.set(target, ends);
  }
  const state = { callers, providers };
  cache.set(model, state);
  return state;
}

const describe = matches => [...new Set(matches.map(({ contract, transport }) => `"${contract}" via ${transport}`))]
  .sort().join(', ');

export function contractCounterpartTransportMismatch(model, subject) {
  if (subject.data?.task_type === 'external') return { ok: true };
  const { callers, providers } = index(model);
  const supplied = providers.get(subject.id);
  if (!supplied?.length) return { ok: true };

  const transports = new Set(supplied.map(provider => provider.transport));
  const unsupported = (callers.get(subject.id) ?? []).filter(caller => !transports.has(caller.transport));
  if (unsupported.length === 0) return { ok: true };
  return { ok: false, context: { callers: describe(unsupported), providers: describe(supplied) } };
}
