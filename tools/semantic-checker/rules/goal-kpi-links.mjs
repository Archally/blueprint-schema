const cache = new WeakMap();
const linkTypes = new Set(['goal.kpi', 'kpi_goal', 'value_stream_goal', 'value_stream_kpi']);

function links(model) {
  const cached = cache.get(model);
  if (cached) return cached;

  const entities = new Map(model.entities.map(entity => [entity.id, entity]));
  const outgoing = new Map();
  for (const { type, source, target } of model.relations) {
    if (!linkTypes.has(type)) continue;
    const byType = outgoing.get(source) ?? new Map();
    const targets = byType.get(type) ?? new Set();
    targets.add(target);
    byType.set(type, targets);
    outgoing.set(source, byType);
  }
  const lookup = (source, relation) =>
    [...(outgoing.get(source)?.get(relation) ?? [])].map(id => entities.get(id));
  cache.set(model, lookup);
  return lookup;
}

function onlyTarget(targets, type) {
  if (targets.length !== 1 || targets[0]?.type !== type) return undefined;
  return targets[0];
}

function label(entity) {
  const id = entity.displayId ?? entity.id;
  const name = entity.data?.name ?? entity.term ?? entity.data?.summary;
  return name && name !== id ? `${id} (${name})` : id;
}

export function goalKpiBacklinkDisagrees(model, subject) {
  const lookup = links(model);
  const kpi = onlyTarget(lookup(subject.id, 'goal.kpi'), 'KPI');
  if (!kpi) return { ok: true };

  const measured = onlyTarget(lookup(kpi.id, 'kpi_goal'), 'Goal');
  if (!measured || measured.id === subject.id) return { ok: true };
  return {
    ok: false,
    context: { path: '/kpi', goal: label(subject), kpi: label(kpi), measured: label(measured) },
  };
}

export function streamKpiGoalDisjoint(model, subject) {
  const lookup = links(model);
  const goals = lookup(subject.id, 'value_stream_goal');
  if (goals.length === 0 || goals.some(goal => goal?.type !== 'Goal')) return { ok: true };

  const goalIds = new Set(goals.map(goal => goal.id));
  const disjoint = [];
  for (const kpi of lookup(subject.id, 'value_stream_kpi')) {
    if (kpi?.type !== 'KPI') continue;
    const measured = onlyTarget(lookup(kpi.id, 'kpi_goal'), 'Goal');
    if (!measured || goalIds.has(measured.id)) continue;
    disjoint.push(`${label(kpi)} → ${label(measured)}`);
  }
  if (disjoint.length === 0) return { ok: true };
  return {
    ok: false,
    context: {
      path: '/metrics',
      stream: label(subject),
      metrics: disjoint.sort().join(', '),
      goals: goals.map(label).sort().join(', '),
    },
  };
}
