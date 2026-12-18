import { roadmapEndpoints, roadmapField } from './roadmap-endpoints.mjs';

export function roadmapSprintWithoutCadence(_model, subject) {
  const roadmap = subject.data?._roadmap;
  // Older snapshots omitted document-level cadence, so its absence there is unknown.
  if (!roadmap || roadmap.cadence != null) return { ok: true };

  const paths = Object.values(roadmapEndpoints(subject))
    .filter(endpoint => endpoint.field.endsWith('_sprint') && endpoint.position !== null)
    .map(endpoint => roadmapField(subject, endpoint.field));
  if (paths.length === 0) return { ok: true };
  return { ok: false, context: { paths: paths.join(', ') } };
}
