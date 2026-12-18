const DAY = 86_400_000;
const CALENDAR = Symbol('calendar');

const workItemFields = {
  start: ['start_date', 'start_sprint'],
  end: ['end_date', 'end_sprint'],
  buffer: ['buffer_end', 'buffer_end_sprint'],
};

function datePosition(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) return null;
  return time;
}

function readCadence(cadence) {
  const anchor = datePosition(cadence?.anchor_start);
  if (anchor === null || !Number.isInteger(cadence?.anchor_sprint)) return null;
  if (!Number.isInteger(cadence.sprint_length_days) || cadence.sprint_length_days < 1) return null;
  return { anchor, sprint: cadence.anchor_sprint, length: cadence.sprint_length_days };
}

export function roadmapEndpoints(subject) {
  const data = subject.data ?? {};
  if (subject.type === 'Milestone') {
    const target = { field: 'target_date', axis: CALENDAR, position: datePosition(data.target_date) };
    return { start: target, end: target };
  }

  const cadence = readCadence(data._roadmap?.cadence);
  return Object.fromEntries(Object.entries(workItemFields).map(([edge, [dateField, sprintField]]) => {
    if (data[dateField] != null) {
      return [edge, { field: dateField, axis: CALENDAR, position: datePosition(data[dateField]) }];
    }
    const sprint = data[sprintField];
    if (!Number.isFinite(sprint)) return [edge, { field: sprintField, position: null }];
    const lastEdge = edge !== 'start' && Number.isInteger(sprint) ? sprint + 1 : sprint;
    // Sprint order within one authored roadmap is known even before it can be placed on a calendar.
    const axis = cadence ? CALENDAR : (subject.fileOrigin?.trim() ? subject.fileOrigin : subject);
    const position = cadence
      ? cadence.anchor + Math.round((lastEdge - cadence.sprint) * cadence.length * DAY)
      : lastEdge;
    return [edge, { field: sprintField, axis, position: Number.isFinite(position) ? position : null }];
  }));
}

export function isAfter(first, second) {
  return first.axis === second.axis && first.position !== null &&
    second.position !== null && first.position > second.position;
}

export function roadmapField(subject, field) {
  return subject.data?._roadmap?.path ? `${subject.data._roadmap.path}/${field}` : field;
}
