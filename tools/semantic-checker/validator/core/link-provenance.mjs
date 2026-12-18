/** Only declaration carriers are traversed here, never arbitrary properties or evidence payloads. */
const nestedCarriers = ['dependencies', 'relations', 'needs', 'servers', 'exchange', 'topic', 'queue', 'subscription'];
const operationFields = {
  openapi: ['expose'], httpClient: ['call'], http_client: ['call'],
  asyncapi: ['send', 'receive', 'broker_ref'], channel: ['send', 'receive', 'broker_ref'],
  openrpc: ['expose', 'call'], rpc: ['expose', 'call'], protobuf: ['expose', 'call'],
  mcp: ['expose', 'call'], cli: ['expose', 'call'], inprocess: ['provide', 'consume'],
  shareddata: ['write', 'read', 'store_ref'], scheduledtransfer: ['write', 'read'],
  graphql: ['queries', 'mutations', 'subscriptions'], arazzo: [], cncfsw: [],
};

const recordOf = value => value && typeof value === 'object' && !Array.isArray(value);

const uiFields = ['screens', 'actions', 'navigation'];
/** Traceability owners and the reference fields whose links their maps may describe. */
const traceabilityFields = {
  UserStory: ['operations'],
  'UseCase.step': ['operation'],
  'UseCase.alternative_flow': ['operation'],
  'TestCase.validates': ['rules', 'transitions', 'operations', 'concepts', 'models', 'processes', 'use_cases', 'questions', 'ownership', 'infrastructure'],
  'TestCase.validates.ui': [...uiFields, 'components'],
  Capability: ['operations', 'realized_in'],
  StructuralRule: ['concepts'],
  ClassificationRule: ['concepts'],
  DerivationRule: ['concepts'],
  EquivalenceRule: ['concepts'],
  ValidationRule: ['concepts'],
  'Decision.direct': ['concepts', 'rules', 'operations', 'tests', 'models', 'processes', 'bounded_contexts', 'services', 'packages', 'infrastructure', 'environments'],
  'Decision.direct.ui': uiFields,
};
/** Records nested in a traceability owner that carry a map of their own, by the kind of the record holding them. */
const traceabilityChildren = {
  UseCase: { main_scenario: 'UseCase.step', alternative_flows: 'UseCase.alternative_flow', extensions: 'UseCase.alternative_flow' },
  TestCase: { validates: 'TestCase.validates' },
  'TestCase.validates': { ui: 'TestCase.validates.ui' },
  Decision: { declared_impact: 'Decision.declared_impact' },
  'Decision.declared_impact': { direct: 'Decision.direct' },
  'Decision.direct': { ui: 'Decision.direct.ui' },
};
/** Document-root lists of traceability owners. Read at the root only, so a nested key of the same name is not taken for one. */
const documentOwners = {
  user_stories: 'UserStory', use_cases: 'UseCase',
  happy_path: 'TestCase', edge_cases: 'TestCase', error_cases: 'TestCase',
  capabilities: 'Capability', decisions: 'Decision',
  structural: 'StructuralRule', classification: 'ClassificationRule', derivation: 'DerivationRule',
  equivalence: 'EquivalenceRule', validation: 'ValidationRule',
};
const ownKey = (table, key) => (Object.hasOwn(table, key) ? table[key] : undefined);

/** Visit an extracted entity's carriers once. Child entities are checked on their own turn. */
export function visitLinkCarriers(data, visit, path = '', kind = '') {
  if (!recordOf(data)) return;
  const ownKind = kind || data._contractType || '';
  visit(data, path, ownKind);
  const children = ownKey(traceabilityChildren, ownKind) ?? {};
  for (const key of [...nestedCarriers, ...Object.keys(children)]) {
    const value = data[key];
    const childPath = path ? `${path}.${key}` : key;
    const childKind = ownKey(children, key) ?? key;
    if (Array.isArray(value)) {
      value.forEach((child, index) => visitLinkCarriers(child, visit, `${childPath}[${index}]`, childKind));
    } else {
      visitLinkCarriers(value, visit, childPath, childKind);
    }
  }
}

function fieldsOf(kind) {
  if (kind === 'Service') return ['imports', 'uses', 'routes_to', 'resource_refs'];
  if (kind === 'MessageChannel') return ['broker_ref'];
  if (['topic', 'queue', 'subscription'].includes(kind)) return ['channel_ref'];
  return ownKey(traceabilityFields, kind) ?? ownKey(operationFields, kind) ?? [];
}

/** Metadata does not create a link. Even another valid declaration ID is an orphan here. */
export function companionProblems(data, kind, path = '') {
  const problems = [];
  if (!recordOf(data?.link_provenance)) return problems;
  const prefix = path ? `${path}.link_provenance` : 'link_provenance';
  const fields = fieldsOf(kind);
  for (const [field, entries] of Object.entries(data.link_provenance)) {
    const location = `${prefix}.${field}`;
    if (!fields.includes(field)) {
      problems.push(`${location}: field is not a link on this owner`);
      continue;
    }
    if (!recordOf(entries)) continue;
    const declared = Array.isArray(data[field]) ? data[field] : [data[field]];
    for (const target of Object.keys(entries)) {
      if (!declared.includes(target)) problems.push(`${location}[${JSON.stringify(target)}]: target is not declared in this field`);
    }
  }
  return problems;
}

/** Raw documents include child entities; the validator supplies their full source paths. */
export function documentCompanionProblems(data) {
  const problems = [];
  const walk = (value, path = '', kind = '') => {
    if (Array.isArray(value)) {
      value.forEach((child, index) => walk(child, `${path}[${index}]`, kind));
      return;
    }
    if (!recordOf(value)) return;
    problems.push(...companionProblems(value, kind, path));
    for (const [key, child] of Object.entries(value)) {
      if (['link_provenance', 'provenance', 'evidence', 'properties'].includes(key)) continue;
      const childPath = path ? `${path}.${key}` : key;
      let childKind = key;
      if (key === 'services') childKind = 'Service';
      if (key === 'channels') childKind = 'MessageChannel';
      if (kind === 'contracts') childKind = key;
      if (path === '' && ownKey(documentOwners, key)) childKind = documentOwners[key];
      if (kind === 'Capability' && key === 'children') childKind = 'Capability';
      const nested = ownKey(ownKey(traceabilityChildren, kind) ?? {}, key);
      if (nested) childKind = nested;
      walk(child, childPath, childKind);
    }
  };
  walk(data);
  return problems;
}
