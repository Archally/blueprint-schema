// @ts-check
import { archContextsOf, servicesOf } from "./arch-shape.mjs";
import { sourceWarning } from "./declaration-integrity.mjs";
import { detectSchemaType } from "./schema-types.mjs";

/** @param {import("./cross-references.mjs").ModelDocument[]} documents */
export function needBindingWarnings(documents) {
  const archDocuments = documents.filter(({ relFile }) => detectSchemaType(relFile) === "arch");
  const needsById = new Map();
  for (const { data } of archDocuments) {
    for (const context of archContextsOf(data)) {
      for (const [service] of servicesOf(context)) {
        if (!Array.isArray(service.needs)) continue;
        for (const need of service.needs) {
          if (typeof need?.id !== "string" || !need.id || typeof need.type_ref !== "string") continue;
          const matches = needsById.get(need.id) ?? [];
          matches.push({ service, type: need.type_ref });
          needsById.set(need.id, matches);
        }
      }
    }
  }

  const warnings = [];
  for (const { relFile, data } of documents) {
    if (detectSchemaType(relFile) !== "infrastructure") continue;
    const bindings = /** @type {{ bindings?: unknown } | undefined} */ (data)?.bindings;
    if (!Array.isArray(bindings)) continue;
    bindings.forEach((binding, index) => {
      if (!binding || typeof binding !== "object") return;
      const path = ["bindings", index, "need_ref"];
      const type = typeof binding.type_ref === "string" && binding.type_ref ? binding.type_ref : null;
      const need = typeof binding.need_ref === "string" && binding.need_ref ? binding.need_ref : null;
      if (!need && !type) {
        warnings.push(sourceWarning(relFile, "binding-selector-unresolved", ["bindings", index],
          "A binding needs a need_ref or type_ref selector"));
      }
      if (!need || archDocuments.length === 0) return;

      // Needs describe platform-neutral intent. The environment selects a binding, so a service
      // need does not have to repeat each environment in which that need can be realized.
      const candidates = needsById.get(need) ?? [];
      const compatible = type ? candidates.filter((candidate) => candidate.type === type) : candidates;
      if (compatible.length === 0) {
        const scope = type ? ` for resource type '${type}'` : "";
        warnings.push(sourceWarning(relFile, "binding-need-unknown", path,
          `No service declares need '${need}'${scope}`));
        return;
      }
      const services = new Set(compatible.map((candidate) => candidate.service));
      const types = new Set(compatible.map((candidate) => candidate.type));
      // One occurrence of the same id and type per service describes intentional sharing.
      if (services.size < compatible.length || types.size > 1) {
        warnings.push(sourceWarning(relFile, "binding-need-ambiguous", path,
          `Need '${need}' has repeated declarations in a service or matches several resource types`));
      }
    });
  }
  return warnings;
}
