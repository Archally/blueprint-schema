import assert from 'node:assert/strict';

// Restore the frozen annotations while retaining every current group constraint.
export function restoreGroupDescriptions(current, frozen) {
  for (const kind of ['entity_change', 'property_change', 'relationship_change', 'meta_change']) {
    current[kind].properties.group.description = frozen[kind].properties.group.description;
  }
}

// Remove the `visual-component` kind that 2.8.128 adds to the envelope enum, and nothing else.
export function withoutVisualComponentKind(migrationSchema) {
  const entityType = migrationSchema.$defs.entity_change.properties.entity_type;
  entityType.enum = entityType.enum.filter((type) => type !== 'visual-component');
}

// Restore the frozen tracked move description that 2.8.128 rewords for visual component promotion.
export function restoreMoveDescription(current, frozen) {
  current.$defs.patch_op_move.description = frozen.$defs.patch_op_move.description;
}

// Assert the calendar-date check before removing it from the historical comparison copy.
export function restoreMigrationDateFormat(currentDate) {
  assert.equal(currentDate.format, 'date');
  delete currentDate.format;
}

// Assert the executable migration contract before restoring the historical comparison copy.
export function restoreExecutableChangeConstraints(current, frozen) {
  const changes = current.properties.changes;
  assert.deepEqual(changes.anyOf, ['entities', 'properties', 'relationships', 'meta'].map(collection => ({
    required: [collection],
    properties: { [collection]: { type: 'array', minItems: 1 } },
  })));
  delete changes.anyOf;

  const change = current.$defs.entity_change;
  assert.deepEqual(change.allOf.slice(-3), [
    { if: { properties: { kind: { enum: ['modify', 'remove', 'merge'] } }, required: ['kind'] },
      then: { required: ['before'] } },
    { if: { properties: { kind: { enum: ['add', 'modify', 'split'] } }, required: ['kind'] },
      then: { required: ['after'] } },
    { if: { properties: { kind: { const: 'split' } }, required: ['kind'] },
      then: { properties: { after: { type: 'array', minItems: 2 } } } },
  ]);
  change.allOf.splice(-3);
  assert.equal(change.properties.after.description,
    'Entity state after the change. Required for add, modify and split; for split, an array of at least two entities. ' +
    'It is validated against the definition its `entity_type` names, and each typed reference in it, read by the field that holds it, ' +
    'resolves to an entity a model file or a migration declares; a reference that resolves to nothing is a cross-reference error. ' +
    'A reference to the resource-type catalog (RT###) is not checked against the model.');
  change.properties.after.description = frozen.$defs.entity_change.properties.after.description;
}

// Reverse only the tracked-register constraints before the historical schema comparison.
export function restoreTrackedRegisterConstraints(current, frozen) {
  const { tracked_entry: entry, json_patch_op: patch } = current.$defs;
  const inactive = ['draft', 'pending', 'rejected', 'discarded'];
  assert.deepEqual(entry.allOf, [
    {
      if: { properties: { status: { enum: [...inactive, 'rolled-back'] } }, required: ['status'] },
      then: { properties: { inverse_change_set: false, edit_sites: false } },
    },
    {
      if: { properties: { status: { enum: inactive } }, required: ['status'] },
      then: { properties: { inverse_unavailable: false } },
    },
    {
      if: { properties: { status: { const: 'applied' } }, required: ['status', 'inverse_unavailable'] },
      then: { required: ['inverse_change_set'], properties: { inverse_change_set: { maxItems: 0 } } },
    },
  ]);
  delete entry.allOf;

  restoreMigrationDateFormat(entry.properties.date);
  assert.equal(entry.properties.date.description, 'Calendar date when the migration was created (YYYY-MM-DD).');
  entry.properties.date.description = frozen.$defs.tracked_entry.properties.date.description;

  assert.deepEqual(patch.allOf, [
    {
      if: { properties: { op: { enum: ['move', 'copy'] } }, required: ['op'] },
      then: {
        required: ['from'],
        properties: { from: { $ref: '#/$defs/json_patch_op/properties/path' } },
      },
    },
    {
      if: { properties: { op: { enum: ['add', 'replace', 'test'] } }, required: ['op'] },
      then: { required: ['value'] },
    },
  ]);
  delete patch.allOf;
  assert.equal(patch.properties.value.description,
    'The value to add, replace or test. Required for those operations and may be null.');
  assert.equal(patch.properties.from.description,
    'JSON Pointer to the source field, relative to the entity. Required for move and copy.');
  for (const field of ['value', 'from']) {
    patch.properties[field].description = frozen.$defs.json_patch_op.properties[field].description;
  }
}
