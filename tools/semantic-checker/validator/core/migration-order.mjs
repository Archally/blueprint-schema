// @ts-check

/**
 * Order resolved migration edges. Among ready entries, take the earliest in source order.
 * Unknown prerequisites may already be materialized (builder) or may block replay (history).
 * Return the independent replayable portion and closed walks for any cycles.
 *
 * @template {{ id: string, dependsOn: readonly string[] }} T
 * @param {readonly T[]} entries Unique ids in source order
 * @param {{ allowExternal?: boolean }} [options]
 */
export function orderMigrations(entries, { allowExternal = false } = {}) {
  const byId = new Map(entries.map((entry, index) => [entry.id, { entry, index }]));
  const remaining = new Map();
  const dependents = new Map(entries.map(({ id }) => [id, /** @type {string[]} */ ([])]));

  for (const { id, dependsOn } of entries) {
    let count = 0;
    for (const predecessor of new Set(dependsOn)) {
      const waiting = dependents.get(predecessor);
      if (waiting) waiting.push(id);
      if (waiting || !allowExternal) count++;
    }
    remaining.set(id, count);
  }

  const ready = [...byId.values()].filter(({ entry }) => remaining.get(entry.id) === 0);
  const ordered = [];
  for (let cursor = 0; cursor < ready.length; cursor++) {
    const { entry } = ready[cursor];
    ordered.push(entry);
    remaining.delete(entry.id);
    for (const id of dependents.get(entry.id) ?? []) {
      const count = remaining.get(id) - 1;
      remaining.set(id, count);
      if (count !== 0) continue;
      const next = /** @type {NonNullable<ReturnType<typeof byId.get>>} */ (byId.get(id));
      let low = cursor + 1;
      let high = ready.length;
      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        if (ready[middle].index < next.index) low = middle + 1;
        else high = middle;
      }
      ready.splice(low, 0, next);
    }
  }

  const blocked = entries.filter(({ id }) => remaining.has(id));
  const cycles = [];
  const visited = new Set();
  const active = new Map();
  for (const entry of blocked) {
    if (visited.has(entry.id)) continue;
    const stack = [{ entry, next: 0 }];
    active.set(entry.id, 0);
    visited.add(entry.id);
    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      if (frame.next === frame.entry.dependsOn.length) {
        active.delete(frame.entry.id);
        stack.pop();
        continue;
      }
      const predecessor = frame.entry.dependsOn[frame.next++];
      if (!remaining.has(predecessor)) continue;
      const start = active.get(predecessor);
      if (start !== undefined) {
        cycles.push([...stack.slice(start).map(({ entry }) => entry.id), predecessor]);
        continue;
      }
      if (visited.has(predecessor)) continue;
      const next = byId.get(predecessor);
      if (!next) continue;
      active.set(predecessor, stack.length);
      visited.add(predecessor);
      stack.push({ entry: next.entry, next: 0 });
    }
  }
  return { ordered, blocked, cycles };
}
