interface FeatureStoryEntity {
  id: string;
  type: string;
  data?: Readonly<Record<string, unknown>> | undefined;
}

interface FeatureStoryRelation {
  type: string;
  source_entity_id: string;
  target_entity_id: string;
}

export function featureStoryMismatches(
  entities: readonly FeatureStoryEntity[],
  relations: readonly FeatureStoryRelation[],
  compared: {
    statedByFeature: ReadonlyMap<string, ReadonlySet<string>>;
    candidatesByStory: ReadonlyMap<string, ReadonlySet<string>>;
  },
): ReadonlyMap<string, { statedOnly: string[]; derivedOnly: string[] }>;
