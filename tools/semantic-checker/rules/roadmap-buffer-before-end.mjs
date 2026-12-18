import { isAfter, roadmapEndpoints, roadmapField } from './roadmap-endpoints.mjs';

export function roadmapBufferBeforeEnd(_model, subject) {
  const { end, buffer } = roadmapEndpoints(subject);
  if (!isAfter(end, buffer)) return { ok: true };
  return { ok: false, context: { path: roadmapField(subject, buffer.field), end: end.field } };
}
