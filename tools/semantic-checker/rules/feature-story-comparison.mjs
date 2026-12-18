/**
 * Compare resolved explicit and materialized membership with every operation candidate.
 * @param {readonly {id: string, type: string, data?: Record<string, unknown>}[]} entities
 * @param {readonly {type: string, source_entity_id: string, target_entity_id: string}[]} relations
 * @param {{statedByFeature: Map<string, Set<string>>, candidatesByStory: Map<string, Set<string>>}} compared
 */
export function featureStoryMismatches(entities, relations, compared) {
  const byHandle = new Map(entities.map(entity => [entity.id, entity]));
  const evidence = new Map([...compared.statedByFeature].map(([id, stories]) => [id, new Set(stories)]));
  for (const relation of relations) {
    if (relation.type !== 'feature_user_story') continue;
    const feature = byHandle.get(relation.source_entity_id);
    if (feature?.type !== 'Capability' || feature.data?.kind !== 'feature') continue;
    if (byHandle.get(relation.target_entity_id)?.type !== 'UserStory') continue;
    const stories = evidence.get(feature.id) ?? new Set();
    stories.add(relation.target_entity_id);
    evidence.set(feature.id, stories);
  }

  const derived = new Map([...evidence.keys()].map(id => [id, new Set()]));
  for (const [story, candidates] of compared.candidatesByStory) {
    for (const feature of candidates) derived.get(feature)?.add(story);
  }
  /** @type {Map<string, {statedOnly: string[], derivedOnly: string[]}>} */
  const mismatches = new Map();
  for (const [feature, stories] of evidence) {
    const inferred = derived.get(feature);
    const statedOnly = [...stories].filter(story => !inferred.has(story)).sort();
    const derivedOnly = [...inferred].filter(story => !stories.has(story)).sort();
    if (statedOnly.length || derivedOnly.length) mismatches.set(feature, { statedOnly, derivedOnly });
  }
  return mismatches;
}
