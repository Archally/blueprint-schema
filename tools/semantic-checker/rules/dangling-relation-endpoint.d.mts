interface Relation {
  id: string;
  type: string;
  source_entity_id: string;
  target_entity_id: string;
}

export function danglingEndpoints(model: {
  entities: readonly { id: string }[];
  relations: readonly Relation[];
}): Array<{ relation: Relation; source: string; target: string; sourceMissing: boolean; targetMissing: boolean }>;
