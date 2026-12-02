import { SCHEMA_BASE_URI } from './schema-registry.mjs';
import { MIGRATION_KINDS, appliedBodies, heldKindReason, isFieldMap } from './migration-kinds.mjs';

// Explicit document keys read by placeAsWritten.ts; other underscore fields remain schema-checked.
const REPLAY_PLACEMENT_FIELDS = [
  '_written_in', '_context', '_party', '_root', '_scope', '_context_name',
  '_owned_by_default', '_domain_ref_default', '_system_ref_default',
];

/**
 * The schema document and definition a kind's bodies validate against, on the schema line being
 * read: the definition a model file declares that kind with, from the kind registry. Earlier schema
 * lines name three layer files differently. Null for a value that is not a kind.
 *
 * @param {unknown} entityType
 * @param {(file: string) => boolean} hasFile whether the line's tree holds a schema document
 * @returns {{ file: string, definition: string } | null}
 */
export function kindDefinition(entityType, hasFile) {
  // The envelope already reports invalid vocabulary. Never coerce an authored object into a key.
  if (typeof entityType !== 'string' || !Object.hasOwn(MIGRATION_KINDS, entityType)) return null;
  let [file, definition] = MIGRATION_KINDS[entityType].definition;
  if (!hasFile(`${file}.schema.yaml`)) {
    file = file.replace('/organization', '/org').replace('/interactions', '/ui').replace('/infrastructure', '/rg');
  }
  return { file: `${file}.schema.yaml`, definition };
}

/** Check bodies independently of the migration envelope. Historical partial snapshots warn first. */
export function migrationEntityBodyFindings(data, registry, ajv) {
  const findings = [];
  const changes = data?.changes?.entities;
  if (!Array.isArray(changes)) return findings;
  changes.forEach((change, changeIndex) => {
    const route = kindDefinition(change?.entity_type, (file) => registry.has(file));
    if (!route) return;
    const { definition } = route;
    const file = route.file.replace(/\.schema\.yaml$/, '');
    const schema = registry.get(route.file);
    if (!schema?.$defs?.[definition]) return;
    let validate;
    if (change.entity_type === 'contract') {
      const variants = Object.keys(schema.$defs.contracts.properties ?? {})
        .filter(kind => kind !== 'security_schemes')
        .map(kind => ({ $ref: `${SCHEMA_BASE_URI}${file}.schema.yaml#/$defs/contracts/properties/${kind}` }));
      validate = ajv.compile({ anyOf: variants });
    } else {
      validate = ajv.getSchema(`${SCHEMA_BASE_URI}${file}.schema.yaml#/$defs/${definition}`);
    }
    if (!validate) return;
    for (const block of ['before', 'after']) {
      if (change[block] === undefined) continue;
      const bodies = block === 'after' && change.kind === 'split' && Array.isArray(change.after)
        ? change.after : [change[block]];
      bodies.forEach((body, bodyIndex) => {
        // Replay reads these placement fields to put the entity in its file and context; they are not entity fields.
        const checked = body && typeof body === 'object' && !Array.isArray(body) ? { ...body } : body;
        if (checked && typeof checked === 'object') {
          for (const placementField of REPLAY_PLACEMENT_FIELDS) {
            delete checked[placementField];
          }
        }
        if (validate(checked)) return;
        const at = `/changes/entities/${changeIndex}/${block}${bodies === change.after ? `/${bodyIndex}` : ''}`;
        for (const error of validate.errors ?? []) {
          const property = error.params?.additionalProperty ?? error.params?.missingProperty;
          findings.push(`${at}${error.instancePath} -> ${error.message}${property ? `: ${property}` : ''}`);
        }
      });
    }
  });
  return findings;
}

/**
 * Entity changes no replay can apply, as errors: one naming a kind another entity holds (a process
 * activity), whose parent a change cannot name, and one whose applied body (`after`, or a part of a
 * split) is not a map of fields, such as an environment written as its plain name. A body that is a
 * map but misses fields stays a body warning, since historical documents carry partial snapshots.
 *
 * @param {any} data a parsed migration document
 * @returns {string[]}
 */
export function migrationEntityChangeErrors(data) {
  const errors = [];
  const changes = data?.changes?.entities;
  if (!Array.isArray(changes)) return errors;
  changes.forEach((change, changeIndex) => {
    if (!isFieldMap(change)) return;
    const kind = String(change.kind ?? '');
    const at = `changes.entities[${changeIndex}] (${kind} ${String(change.target ?? '')})`;
    const held = typeof change.entity_type === 'string' ? heldKindReason(change.entity_type) : null;
    if (held) {
      errors.push(`${at} ${held}`);
      return;
    }
    for (const { label, body } of appliedBodies(kind, change.after)) {
      if (isFieldMap(body)) continue;
      errors.push(`${at} '${label}' is not a map of the entity's fields, so the change cannot be applied`);
    }
  });
  return errors;
}
