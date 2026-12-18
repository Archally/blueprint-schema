interface CapabilityDeclaration {
  id: string;
  type: string;
  displayId?: string | undefined;
  fileOrigin?: string | undefined;
  term?: string | undefined;
  data?: Readonly<Record<string, unknown>> | undefined;
}

export interface CapabilityModelInput {
  entities: readonly CapabilityDeclaration[];
  relations?: readonly {
    type: string;
    source?: string;
    target?: string;
    source_entity_id?: string;
    target_entity_id?: string;
  }[];
}

export function capabilityDeclaredId(entity: CapabilityDeclaration): string;
export function capabilityName(entity: CapabilityDeclaration): string;

export function capabilityParentIndex<T extends CapabilityDeclaration>(model: CapabilityModelInput & {
  entities: readonly T[];
}): {
  byHandle: ReadonlyMap<string, T>;
  identities: ReadonlyMap<string, { declarations: readonly T[]; parents: ReadonlySet<string>; placements: number }>;
  parents: ReadonlyMap<string, ReadonlySet<string>>;
  children: ReadonlyMap<string, ReadonlySet<string>>;
  conflicts: ReadonlyMap<string, { parents: readonly T[]; count: number; repeated: boolean }>;
  uncertain: ReadonlySet<string>;
  unresolved: ReadonlyMap<string, readonly { path: string; reference: string; status: 'ambiguous' | 'unresolved' }[]>;
  cycles: ReadonlyMap<string, readonly string[]>;
};
