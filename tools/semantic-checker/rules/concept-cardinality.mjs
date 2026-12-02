import { conceptCardinalityModelFindings } from '../validator/core/concept-cardinality.mjs';

const byModel = new WeakMap();

export function conceptCardinality(model, subject) {
  let byOwner = byModel.get(model);
  if (byOwner === undefined) {
    byOwner = new Map();
    for (const finding of conceptCardinalityModelFindings(model)) {
      const messages = byOwner.get(finding.owner) ?? [];
      messages.push(finding.message);
      byOwner.set(finding.owner, messages);
    }
    byModel.set(model, byOwner);
  }
  const messages = byOwner.get(subject?.id);
  return messages === undefined
    ? { ok: true }
    : { ok: false, context: { findings: messages.join('\n') } };
}
