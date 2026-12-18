const cache = new WeakMap();

export function roadmapRelations(model) {
  const cached = cache.get(model);
  if (cached) return cached;

  const entities = new Map(model.entities
    .filter(entity => entity.type === 'Milestone' || entity.type === 'WorkItem')
    .map(entity => [entity.id, entity]));
  const prerequisites = new Map();
  const releases = new Map();

  for (const { type, source, target } of model.relations) {
    const sourceType = entities.get(source)?.type;
    const targetType = entities.get(target)?.type;
    if (!sourceType || !targetType) continue;
    if (type === 'work_item_milestone' && sourceType === 'WorkItem' && targetType === 'Milestone') {
      addTarget(releases, source, target);
    }
    if ((type === 'milestone_dependency' && sourceType === 'Milestone' && targetType === 'Milestone') ||
        (type === 'work_item_dependency' && sourceType === 'WorkItem')) {
      addTarget(prerequisites, source, target);
    }
  }

  const result = { entities, prerequisites, releases };
  cache.set(model, result);
  return result;
}

function addTarget(index, source, target) {
  const targets = index.get(source) ?? new Set();
  targets.add(target);
  index.set(source, targets);
}

export function prerequisiteField(subject) {
  return subject.type === 'Milestone' ? 'dependencies' : 'depends_on';
}

export function roadmapLabel(entity) {
  return entity.displayId ?? entity.id;
}
