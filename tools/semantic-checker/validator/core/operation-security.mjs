// @ts-check
import { archContextsOf, PROVIDER_VERBS, servicesOf } from "./arch-shape.mjs";
import { sourceWarning } from "./declaration-integrity.mjs";
import { indexDeclarations, resolveReference } from "./ref-resolve.mjs";
import { detectSchemaType } from "./schema-types.mjs";
import { isRecord } from "./record.mjs";

const handleOf = (file, key) => JSON.stringify([file, key]);

function hasScope(scheme, scope) {
  if (isRecord(scheme.scopes) && Object.hasOwn(scheme.scopes, scope)) return true;
  if (!isRecord(scheme.flows)) return false;
  return Object.values(scheme.flows).some((flow) => isRecord(flow?.scopes) && Object.hasOwn(flow.scopes, scope));
}

/**
 * @param {import("./cross-references.mjs").ModelDocument[]} documents
 * @param {ReturnType<typeof import("./declaration-integrity.mjs").indexKeyedDeclarations>} keyedIndex
 */
export function operationSecurityWarnings(documents, keyedIndex) {
  const operationIds = [];
  const secured = [];
  for (const { relFile, data } of documents) {
    if (detectSchemaType(relFile) !== "domain" || !isRecord(data) || !isRecord(data.operations)) continue;
    for (const [key, operation] of Object.entries(data.operations)) {
      if (typeof operation?.id !== "string") continue;
      const handle = handleOf(relFile, key);
      operationIds.push({ id: operation.id, handle });
      if (Array.isArray(operation.security) && operation.security.length > 0) {
        secured.push({ relFile, key, handle, security: operation.security });
      }
    }
  }
  if (secured.length === 0) return [];

  for (const [alias, declarations] of keyedIndex.operations.effective) {
    for (const { source } of declarations) {
      operationIds.push({ id: alias, handle: handleOf(source.relFile, source.path[1]) });
    }
  }
  const index = indexDeclarations(operationIds);
  const providersByOperation = new Map(secured.map(({ handle }) => [handle, new Set()]));
  for (const { relFile, data } of documents) {
    if (detectSchemaType(relFile) !== "arch") continue;
    for (const context of archContextsOf(data)) {
      for (const [service, sourcePath] of servicesOf(context)) {
        if (!isRecord(service.contracts)) continue;
        const provider = {
          label: `${service.id ?? service.name ?? "unnamed service"} at ${relFile}:${sourcePath.join(".")}`,
          schemes: service.contracts.security_schemes,
        };
        for (const [kind, contract] of Object.entries(service.contracts)) {
          if (kind === "security_schemes" || !isRecord(contract)) continue;
          for (const verb of PROVIDER_VERBS) {
            if (!Array.isArray(contract[verb])) continue;
            for (const ref of contract[verb]) {
              const resolved = resolveReference(index, ref);
              if (resolved.status === "resolved") providersByOperation.get(resolved.handle)?.add(provider);
            }
          }
        }
      }
    }
  }

  const warnings = [];
  for (const { relFile, key, handle, security } of secured) {
    const providers = providersByOperation.get(handle);
    if (!providers?.size) continue;
    security.forEach((requirement, requirementIndex) => {
      if (!isRecord(requirement)) return;
      for (const [name, scopes] of Object.entries(requirement)) {
        const path = ["operations", key, "security", requirementIndex, name];
        for (const { label, schemes } of providers) {
          const scheme = isRecord(schemes) && Object.hasOwn(schemes, name) ? schemes[name] : null;
          if (!isRecord(scheme)) {
            warnings.push(sourceWarning(relFile, "operation-scheme-undeclared", path,
              `Scheme '${name}' is absent from the contracts of ${label}`, "key"));
            continue;
          }
          if (!Array.isArray(scopes)) continue;
          scopes.forEach((scope, scopeIndex) => {
            if (typeof scope !== "string" || hasScope(scheme, scope)) return;
            warnings.push(sourceWarning(relFile, "operation-scheme-unknown-scope", [...path, scopeIndex],
              `Scope '${scope}' is absent from scheme '${name}' on ${label}`));
          });
        }
      }
    });
  }
  return warnings;
}
