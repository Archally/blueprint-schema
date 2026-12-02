export const SCHEMA_TARGET_RULE = "schema-target-newer-than-installed";

/** Read the authored value from a parsed YAML mapping. */
export function declaredSchemaTarget(data) {
  return typeof data?.schemaVersion === "string" ? data.schemaVersion : undefined;
}

export function rootSchemaTarget(documents) {
  const root = documents.find(({ relFile }) => relFile === "blueprint.yaml")
    ?? documents.find(({ relFile }) => relFile === "blueprint.yml");
  return declaredSchemaTarget(root?.data);
}

export function canonicalSchemaLine(value) {
  if (typeof value !== "string") return undefined;
  return /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.exec(value)?.slice(1, 3).join(".");
}

/** The release stamp on a v2.8 metamodel identifies the loaded bytes. */
export function installedSchemaRelease(metamodel, supportsLine = line => line === "2.8") {
  const release = metamodel?.["x-gdsm"]?.schema_release;
  const line = canonicalSchemaLine(release);
  return line !== undefined && supportsLine(line) ? release : undefined;
}

/** Compare arrays of decimal components with omitted components treated as zero. */
export function compareVersionParts(left, right) {
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const leftPart = BigInt(left[index] ?? "0");
    const rightPart = BigInt(right[index] ?? "0");
    if (leftPart < rightPart) return -1;
    if (leftPart > rightPart) return 1;
  }
  return 0;
}

export function schemaTargetAdvisory(target, release, {
  supportsLine = line => line === "2.8",
  root = "blueprint.yaml",
  suite = "Blueprint",
} = {}) {
  const targetLine = canonicalSchemaLine(target);
  const releaseLine = canonicalSchemaLine(release);
  if (!targetLine || !releaseLine || !supportsLine(targetLine) || !supportsLine(releaseLine)) return undefined;
  if (compareVersionParts(target.split("."), release.split(".")) <= 0) return undefined;
  return `${root} declares ${suite} schema "${target}". Validation used installed schema "${release}". Upgrade the schema to verify the declared target.`;
}

/** Preserve the root metadata independently of any legacy reader defaults. */
export function schemaVersionReport(data, release, options) {
  const declaredSchemaVersion = declaredSchemaTarget(data);
  const message = schemaTargetAdvisory(declaredSchemaVersion, release, options);
  return {
    declaredSchemaVersion: declaredSchemaVersion ?? null,
    installedSchemaRelease: release ?? null,
    modelRevision: typeof data?.version === "string" ? data.version : null,
    schemaTargetAdvisories: message ? [{ rule: SCHEMA_TARGET_RULE, message }] : [],
  };
}
