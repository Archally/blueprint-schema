const record = (value) => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const items = (value) => Array.isArray(value) ? value : [];
const idOf = (value) => typeof value === 'string' && value.trim() ? value : undefined;

// Keep an occurrence for a malformed field as well as for each item of a well-formed list.
function occurrences(value, path, read) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) return [read(undefined, path)];
  return Array.from(value, (item, index) => read(item, `${path}[${index}]`));
}

function startOccurrences(data, resolve) {
  if (data.triggers !== undefined) {
    return occurrences(data.triggers, 'triggers', (trigger, path) => ({
      ...resolve(record(trigger).to), trigger, origin: 'stated', path: `${path}.to`,
    })).map((entry, index) => ({ ...entry, id: `start-${index + 1}` }));
  }
  if (Array.isArray(data._starts)) {
    return data._starts.map((start, index) => ({
      ...resolve(record(start).to), trigger: record(start).trigger, origin: record(start).origin,
      id: record(start).id ?? `start-${index + 1}`, path: `_starts[${index}].to`,
    }));
  }
  if (data._start === undefined) return [];
  return [{
    ...resolve(record(data._start).to), trigger: data.trigger,
    origin: record(data._start).origin, id: 'start-1', path: '_start.to',
  }];
}

function successorOccurrences(activity, plural, resolve) {
  const { data, path } = activity;
  const branch = (reference, condition, origin, path) => ({ ...resolve(reference), condition, origin, path });
  const stated = data.next !== undefined
    ? occurrences(data.next, `${path}.next`, (item, field) =>
        branch(record(item).to, record(item).condition, 'stated', `${field}.to`))
    : occurrences(data.next_activities, `${path}.next_activities`, (item, field) =>
        branch(item, undefined, 'stated', field));

  // The builder already determines whether list order applies. Preserve that decision while
  // reading stated occurrences from the raw arrays, where incomplete items retain their positions.
  const hasAuthoredField = data.next !== undefined || data.next_activities !== undefined;
  const derived = items(data._next).flatMap((item, index) => {
    const { to, condition, origin } = record(item);
    const listed = origin === 'declared-order';
    if (listed ? plural : hasAuthoredField) return [];
    return [branch(to, condition, listed ? 'declared-order' : 'stated', `${path}._next[${index}].to`)];
  });
  return [...stated, ...derived];
}

function endOccurrences(data, resolve) {
  const authored = items(data.end_states);
  const hasStatedEnds = authored.some((end) => record(end).from !== undefined);
  const derived = items(data._ends);
  const hasAuthoredEnds = Array.isArray(data.end_states);
  const ends = hasAuthoredEnds ? authored : derived;
  let derivedIndex = 0;
  return Array.from(ends, (item, index) => {
    const end = record(item);
    const path = `end_states[${index}]`;
    // The builder omits nameless end rows. Advance the derived index only for rows it kept.
    const normalized = typeof end.name === 'string' ? record(derived[derivedIndex++]) : {};
    const route = hasStatedEnds || !hasAuthoredEnds ? end : normalized;
    const origin = hasStatedEnds ? 'stated' : route.origin;
    const attachments = occurrences(route.from, `${path}.from`, (reference, field) => {
      const { target: source, ...resolution } = resolve(reference);
      return { ...resolution, source, origin, path: field };
    });
    return { data: end, path, attachments };
  });
}

/** Normalize one process entity's data while retaining the path of every authored occurrence. */
export function processRouteInput(data) {
  const activities = Array.from(items(data.activities), (item, index) => {
    const data = record(item);
    return { id: idOf(data.id), role: data.path_type || 'happy', data, path: `activities[${index}]` };
  });
  const byId = new Map();
  for (const activity of activities) {
    if (activity.id === undefined) continue;
    // A null entry marks ambiguity, regardless of how many times the id appears.
    byId.set(activity.id, byId.has(activity.id) ? null : activity);
  }

  function resolve(reference) {
    const id = idOf(reference);
    if (id === undefined) return { reference, status: 'malformed' };
    const target = byId.get(id);
    if (target === null) return { reference, status: 'ambiguous' };
    if (target === undefined) return { reference, status: 'unresolved' };
    return { reference, target, status: 'resolved' };
  }

  return {
    starts: startOccurrences(data, resolve),
    activities: activities.map((activity) => ({
      ...activity, status: resolve(activity.id).status,
      successors: successorOccurrences(activity, data.triggers !== undefined, resolve),
    })),
    ends: endOccurrences(data, resolve),
  };
}

/** One resolved route for each destination and authored condition. */
export function distinctSuccessorRoutes(successors) {
  const routes = new Map();
  for (const route of successors) {
    if (!route.target) continue;
    const condition = typeof route.condition === 'string' ? route.condition.trim() : '';
    const key = JSON.stringify([route.target.id, condition]);
    if (!routes.has(key)) routes.set(key, { ...route, condition });
  }
  return [...routes.values()];
}

/** A terminal alternative counts once per end declaration and source activity. */
export function endsBySource(ends, { statedOnly = false } = {}) {
  const bySource = new Map();
  for (const end of ends) {
    if (typeof end.data.name !== 'string' || !end.data.name) continue;
    const sourceIds = new Set(end.attachments.filter(({ origin }) => !statedOnly || origin === 'stated')
      .map(({ source }) => source?.id));
    for (const id of sourceIds) {
      if (id === undefined) continue;
      const entries = bySource.get(id) ?? [];
      entries.push(end);
      bySource.set(id, entries);
    }
  }
  return bySource;
}
