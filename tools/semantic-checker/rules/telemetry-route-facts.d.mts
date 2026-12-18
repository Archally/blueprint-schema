export function telemetrySignalsDisagree(first: unknown, second: unknown): boolean;
export function telemetryInputEndsAwayFromSource(inputTarget: unknown, outputSource: unknown): boolean;
export function telemetryEnvironmentsDisjoint(output: readonly string[], input: readonly string[]): boolean;
export function telemetryEndpointExcludesEnvironment(
  environments: unknown,
  environment: string,
  catalog?: ReadonlySet<string>,
): boolean;
export function telemetryStreamOutsideStore(owner: unknown, store: string): boolean;
