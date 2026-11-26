import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractModels } from './models.js';
import { extractAllEntities } from './index.js';
import { parseYAML } from '../../parseYaml.js';
import type { DocumentsBySchemaType, ParsedBlueprintDocument } from '../../model/types.js';
import { ENTITY_TYPE } from '../../model/entityTypes.js';

const CURRENT_DIRECTORY = dirname(fileURLToPath(import.meta.url));
const VALIDATOR_DIRECTORY = resolve(CURRENT_DIRECTORY, '../../../../validator');
const FIXTURE_PATH = 'fixtures/message-traits/layers';
const CANONICAL_FIXTURE_DIRECTORY = resolve(VALIDATOR_DIRECTORY, 'core', FIXTURE_PATH);
const MESSAGE_TRAITS_FIXTURE_DIRECTORY = existsSync(CANONICAL_FIXTURE_DIRECTORY)
  ? CANONICAL_FIXTURE_DIRECTORY
  : resolve(VALIDATOR_DIRECTORY, 'src/core', FIXTURE_PATH);

function makeDoc(data: Record<string, unknown>): ParsedBlueprintDocument {
  return { data, filePath: 'models.yaml', scope: 'orders' };
}

describe('extractModels', () => {
  it('extracts model schemas with x-model-id as displayId', () => {
    const doc = makeDoc({
      components: {
        schemas: {
          Order: {
            'x-model-id': 'MDL001',
            purpose: 'read-model',
            description: 'Order aggregate.',
          },
          OrderLine: {
            'x-model-id': 'MDL002',
            purpose: 'shared',
          },
        },
      },
    });

    const entities = extractModels(doc);
    expect(entities).toHaveLength(2);

    expect(entities[0]!.displayId).toBe('MDL001');
    expect(entities[0]!.term).toBe('Order');
    expect(entities[0]!.type).toBe(ENTITY_TYPE.Models);
    expect(entities[0]!.summary).toBe('Order aggregate.');

    expect(entities[1]!.displayId).toBe('MDL002');
    expect(entities[1]!.term).toBe('OrderLine');
  });

  it('falls back to schema name when x-model-id is absent', () => {
    const doc = makeDoc({
      components: {
        schemas: {
          OrderList: {
            purpose: 'read-model',
            description: 'Paginated list.',
          },
        },
      },
    });

    const entities = extractModels(doc);
    expect(entities).toHaveLength(1);
    expect(entities[0]!.displayId).toBe('OrderList');
    expect(entities[0]!.term).toBe('OrderList');
  });

  it('returns empty array for missing components', () => {
    expect(extractModels(makeDoc({}))).toHaveLength(0);
  });

  it('returns empty array for missing schemas', () => {
    expect(extractModels(makeDoc({ components: {} }))).toHaveLength(0);
  });

  it('stores _schemaName in data', () => {
    const doc = makeDoc({
      components: {
        schemas: {
          Order: { 'x-model-id': 'MDL001' },
        },
      },
    });
    const entities = extractModels(doc);
    expect((entities[0]!.data as Record<string, unknown>)._schemaName).toBe('Order');
  });

  it('sets layer to design.models', () => {
    const doc = makeDoc({
      components: { schemas: { Order: { 'x-model-id': 'MDL001' } } },
    });
    const entities = extractModels(doc);
    expect(entities[0]!.layer).toBe('design.models');
  });

  it('stores _modelCategory as schema for components.schemas entries', () => {
    const doc = makeDoc({
      components: { schemas: { Order: { 'x-model-id': 'MDL001' } } },
    });
    const entities = extractModels(doc);
    expect((entities[0]!.data as Record<string, unknown>)._modelCategory).toBe('schema');
  });

  it('extracts x-field entries with _modelCategory x-field', () => {
    const doc = makeDoc({
      components: {
        'x-field': {
          OrderId: {
            type: 'string',
            format: 'uuid',
            description: 'Unique order identifier',
          },
          MoneyAmount: {
            type: 'number',
            format: 'double',
          },
        },
      },
    });

    const entities = extractModels(doc);
    expect(entities).toHaveLength(2);

    expect(entities[0]!.term).toBe('OrderId');
    expect(entities[0]!.displayId).toBe('OrderId');
    expect(entities[0]!.summary).toBe('Unique order identifier');
    expect((entities[0]!.data as Record<string, unknown>)._modelCategory).toBe('x-field');
    expect((entities[0]!.data as Record<string, unknown>)._schemaName).toBe('OrderId');

    expect(entities[1]!.term).toBe('MoneyAmount');
    expect((entities[1]!.data as Record<string, unknown>)._modelCategory).toBe('x-field');
  });

  it('extracts x-parameter entries with _modelCategory x-parameter', () => {
    const doc = makeDoc({
      components: {
        'x-parameter': {
          OrderIdPath: {
            name: 'id',
            in: 'path',
            required: true,
            description: 'Order ID path parameter',
            schema: { type: 'string', format: 'uuid' },
          },
        },
      },
    });

    const entities = extractModels(doc);
    expect(entities).toHaveLength(1);
    expect(entities[0]!.term).toBe('OrderIdPath');
    expect(entities[0]!.summary).toBe('Order ID path parameter');
    expect((entities[0]!.data as Record<string, unknown>)._modelCategory).toBe('x-parameter');
  });

  it('extracts all three sections from a single document', () => {
    const doc = makeDoc({
      components: {
        schemas: {
          Order: { 'x-model-id': 'MDL001', purpose: 'read-model' },
        },
        'x-field': {
          OrderId: { type: 'string', format: 'uuid' },
        },
        'x-parameter': {
          OrderIdPath: { name: 'id', in: 'path' },
        },
      },
    });

    const entities = extractModels(doc);
    expect(entities).toHaveLength(3);

    const categories = entities.map(e => (e.data as Record<string, unknown>)._modelCategory);
    expect(categories).toEqual(['schema', 'x-field', 'x-parameter']);
  });

  it('extracts components.headers and components.messageTraits with x-model-id as displayId', () => {
    const doc = makeDoc({
      components: {
        headers: {
          ResponseTraceId: {
            'x-model-id': 'orders.MDL021',
            description: 'Trace identifier returned with the response.',
            required: true,
            schema: 'orders.MDL006',
            example: '4bf92f3577b34da6a3ce929d0e0e4736',
          },
        },
        messageTraits: {
          Tracing: {
            'x-model-id': 'orders.MDL011',
            description: 'Trace identity shared by every message of the orders context.',
            headers: 'orders.MDL002',
            correlationId: { location: '$message.header#/traceId' },
          },
          LegacyUntypedTrait: {
            description: 'Open-map legacy trait without x-model-id.',
          },
        },
      },
    });

    const entities = extractModels(doc);
    expect(entities).toHaveLength(3);

    const header = entities.find((entity) => entity.displayId === 'orders.MDL021');
    expect(header).toBeDefined();
    expect(header!.term).toBe('ResponseTraceId');
    expect(header!.type).toBe(ENTITY_TYPE.Models);
    expect(header!.data).toMatchObject({
      'x-model-id': 'orders.MDL021',
      schema: 'orders.MDL006',
      required: true,
      example: '4bf92f3577b34da6a3ce929d0e0e4736',
      _schemaName: 'ResponseTraceId',
      _modelCategory: 'header',
      _scope: 'orders',
    });

    const tracing = entities.find((entity) => entity.displayId === 'orders.MDL011');
    expect(tracing).toBeDefined();
    expect(tracing!.term).toBe('Tracing');
    expect(tracing!.data).toMatchObject({
      'x-model-id': 'orders.MDL011',
      headers: 'orders.MDL002',
      correlationId: { location: '$message.header#/traceId' },
      _schemaName: 'Tracing',
      _modelCategory: 'messageTrait',
      _scope: 'orders',
    });

    const legacy = entities.find((entity) => entity.displayId === 'LegacyUntypedTrait');
    expect(legacy).toBeDefined();
    expect(legacy!.term).toBe('LegacyUntypedTrait');
    expect(legacy!.data).toMatchObject({
      _schemaName: 'LegacyUntypedTrait',
      _modelCategory: 'messageTrait',
      _scope: 'orders',
    });
  });

  it('materializes traits, reusable headers, channel traits, and domain root traits from the step 13 fixture', () => {
    const readDocument = (relativePath: string): ParsedBlueprintDocument => {
      const parsed = parseYAML(readFileSync(resolve(MESSAGE_TRAITS_FIXTURE_DIRECTORY, relativePath), 'utf8'));
      const data = parsed.data as Record<string, unknown>;
      const scope = typeof data.scope === 'string' ? data.scope : undefined;
      return { data, filePath: relativePath, scope };
    };

    const documentsByType: DocumentsBySchemaType = {
      blueprint: [readDocument('blueprint.yaml')],
      arch: [readDocument('shop.arch.yaml')],
      domain: [readDocument('orders/domain.yaml')],
      models: [readDocument('orders/models.yaml')],
    };

    const entities = extractAllEntities(documentsByType);
    const modelEntities = entities.filter((entity) => entity.type === ENTITY_TYPE.Models);

    const traitEntities = modelEntities.filter(
      (entity) => (entity.data as Record<string, unknown>)?._modelCategory === 'messageTrait',
    );
    expect(traitEntities.map((entity) => ({
      displayId: entity.displayId,
      term: entity.term,
      headers: (entity.data as Record<string, unknown>).headers,
    }))).toEqual([
      { displayId: 'orders.MDL011', term: 'Tracing', headers: 'orders.MDL002' },
      { displayId: 'orders.MDL012', term: 'Tenant', headers: 'orders.MDL003' },
      { displayId: 'orders.MDL013', term: 'OrderOrigin', headers: 'orders.MDL004' },
    ]);

    const headerEntities = modelEntities.filter(
      (entity) => (entity.data as Record<string, unknown>)?._modelCategory === 'header',
    );
    expect(headerEntities.map((entity) => ({
      displayId: entity.displayId,
      term: entity.term,
      schema: (entity.data as Record<string, unknown>).schema,
    }))).toEqual([
      { displayId: 'orders.MDL021', term: 'ResponseTraceId', schema: 'orders.MDL006' },
    ]);

    const orderPlaced = entities.find(
      (entity) => entity.type === ENTITY_TYPE.Operation && entity.displayId === 'orders.EVT001',
    );
    expect(orderPlaced).toBeDefined();
    expect((orderPlaced!.data as Record<string, unknown>)._context_message_traits).toEqual([
      'orders.MDL011',
    ]);
    expect((orderPlaced!.data as Record<string, unknown>).message_traits).toEqual([
      'orders.MDL013',
    ]);

    const channel = entities.find(
      (entity) => entity.type === ENTITY_TYPE.MessageChannel && entity.displayId === 'MCH001',
    );
    expect(channel).toBeDefined();
    expect((channel!.data as Record<string, unknown>).message_traits).toEqual([
      'orders.MDL012',
    ]);
  });
});
