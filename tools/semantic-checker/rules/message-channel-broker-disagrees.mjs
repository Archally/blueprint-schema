const cache = new WeakMap();

function indexOf(model) {
  const cached = cache.get(model);
  if (cached) return cached;
  const byId = new Map((model.entities ?? []).map(entity => [entity.id, entity]));
  const contractBrokers = new Map();
  const channelBrokers = new Map();
  const subscriptions = new Map();
  for (const { type, source, target } of model.relations ?? []) {
    if (type === 'contract_broker') contractBrokers.set(source, target);
    if (type === 'channel_broker') channelBrokers.set(source, target);
    if (type === 'contract_subscription') subscriptions.set(source, target);
  }
  const state = { byId, contractBrokers, channelBrokers, subscriptions };
  cache.set(model, state);
  return state;
}

export function messageChannelBrokerDisagrees(model, subject) {
  const { byId, contractBrokers, channelBrokers, subscriptions } = indexOf(model);
  const channel = byId.get(subscriptions.get(subject.id));
  if (channel?.type !== 'MessageChannel') return { ok: true };

  const contractBroker = byId.get(contractBrokers.get(subject.id));
  const channelBroker = byId.get(channelBrokers.get(channel.id));
  if (!contractBroker || !channelBroker || contractBroker.id === channelBroker.id) return { ok: true };
  // The broker-kind rule reports a resource that is unsuitable before this comparison.
  if (contractBroker.data?.kind !== 'broker' || channelBroker.data?.kind !== 'broker') return { ok: true };

  return {
    ok: false,
    context: {
      contract_broker: contractBroker.displayId ?? contractBroker.id,
      channel: channel.displayId ?? channel.id,
      channel_broker: channelBroker.displayId ?? channelBroker.id,
    },
  };
}
