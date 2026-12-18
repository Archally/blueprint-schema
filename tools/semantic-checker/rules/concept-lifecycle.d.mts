interface LifecycleEntity {
  id: string;
  type: string;
  displayId?: string | undefined;
  data?: Readonly<Record<string, unknown>> | undefined;
}

interface LifecycleModel {
  entities: readonly LifecycleEntity[];
}

interface ConceptLifecycle {
  states: ReadonlyMap<string, number>;
  statePath: string;
  initial: unknown;
  terminals: ReadonlySet<string>;
  edges: readonly { id: string; from: string; to: string }[];
  enumerationId?: string;
}

export function lifecycleFacts<T extends LifecycleEntity>(model: { entities: readonly T[] }): {
  lifecycles: ReadonlyMap<string, ConceptLifecycle>;
  owners: ReadonlyMap<string, T>;
  validEdges: ReadonlySet<string>;
  resolveTransition(reference: unknown): T | undefined;
};

type LifecycleRule = (model: LifecycleModel, subject: LifecycleEntity) =>
  { ok: true } | { ok: false; context: { problems: string } };

export const lifecycleUnknownInitialState: LifecycleRule;
export const lifecycleUnknownTerminalState: LifecycleRule;
export const lifecycleUnknownTransitionFrom: LifecycleRule;
export const lifecycleUnknownTransitionTo: LifecycleRule;
export const lifecycleUnreachableState: LifecycleRule;
export const lifecycleIsolatedState: LifecycleRule;
export const lifecycleOutgoingTerminal: LifecycleRule;
export const lifecycleTransitionWrongOwner: LifecycleRule;
