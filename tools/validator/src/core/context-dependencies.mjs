// @ts-check
import { archContextsOf } from "./arch-shape.mjs";
import { isRecord } from "./record.mjs";
import { indexContextTargets, resolveContextTarget, resolveReference } from "./ref-resolve.mjs";
import { detectSchemaType } from "./schema-types.mjs";

const TYPED_CONTEXT_ID = /^([a-z][a-z0-9-]*\.)?BC\d{3,}$/;

/**
 * @param {import("./cross-references.mjs").ModelDocument[]} documents
 * @param {ReturnType<typeof import("./ref-resolve.mjs").indexDeclarations>} allDeclarations
 * @returns {import("./declaration-integrity.mjs").DeclarationWarning[]}
 */
export function contextDependencyFindings(documents, allDeclarations) {
  const sources = documents.filter(({ relFile }) => detectSchemaType(relFile) === "arch")
    .flatMap(({ relFile, data }) => archContextsOf(data).map(({ context, path }) => ({ relFile, context, path })));
  const targets = indexContextTargets(sources.map(({ relFile, context, path }) => ({
    handle: `${relFile}#/${path.join("/")}`,
    ids: [context.id],
    name: context.name,
  })));

  const warnings = [];
  for (const { relFile, context, path } of sources) {
    if (!Array.isArray(context.dependencies)) continue;
    context.dependencies.forEach((dependency, index) => {
      if (!isRecord(dependency)) return;
      const reference = dependency.bounded_context_ref;
      const result = resolveContextTarget(targets, reference, dependency.name);
      if (result.status === "resolved") return;
      if (result.status === "unresolved") {
        // Name-only external dependencies are allowed. A missing typed ID is already an error
        // in the reference walk, unless a declaration outside the context catalog hid the miss.
        if (typeof reference !== "string") return;
        if (TYPED_CONTEXT_ID.test(reference) && resolveReference(allDeclarations, reference).status === "unresolved") return;
      }
      const field = reference === undefined ? "name" : "bounded_context_ref";
      const location = [...path, "dependencies", `[${index}]`, field];
      const rule = `context-dependency-target-${result.status}`;
      warnings.push({
        file: relFile, rule,
        source: { relFile, target: "value", path: location.map((segment) => /^\[\d+\]$/.test(segment) ? Number(segment.slice(1, -1)) : segment) },
        message: `[${rule}] '${dependency[field]}' at ${relFile}.${location.join(".")} needs one bounded context declaration`,
      });
    });
  }
  return warnings;
}
