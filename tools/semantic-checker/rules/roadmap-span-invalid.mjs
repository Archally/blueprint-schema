import { isAfter, roadmapEndpoints, roadmapField } from './roadmap-endpoints.mjs';

export function roadmapSpanInvalid(_model, subject) {
  const { start, end } = roadmapEndpoints(subject);
  if (!isAfter(start, end)) return { ok: true };
  return { ok: false, context: { path: roadmapField(subject, end.field), start: start.field } };
}
