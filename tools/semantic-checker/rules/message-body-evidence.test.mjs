import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectiveCorrelation, locatesPayload, messageBodyState } from './message-body-evidence.mjs';

test('a correlation location addresses the payload only as $message.payload or a pointer into it', () => {
  assert.equal(locatesPayload('$message.payload'), true);
  assert.equal(locatesPayload('$message.payload#/orderId'), true);
  assert.equal(locatesPayload('  $message.payload#/order/id  '), true);
  assert.equal(locatesPayload('$message.header#/traceId'), false);
  assert.equal(locatesPayload('$message.payloadExtra'), false);
  assert.equal(locatesPayload('payload#/orderId'), false);
  assert.equal(locatesPayload(undefined), false);
  assert.equal(locatesPayload({ location: '$message.payload' }), false);
});

test('the message correlation ID wins over its traits, and the last trait that declares one wins among them', () => {
  const header = { location: '$message.header#/traceId' };
  const body = { location: '$message.payload#/orderId', description: 'Order key' };
  assert.equal(effectiveCorrelation(header, [body]), header);
  assert.equal(effectiveCorrelation(undefined, [body, header]), header);
  assert.equal(effectiveCorrelation(undefined, [header, body, undefined, { description: 'no location' }]), body);
  assert.equal(effectiveCorrelation({ location: 7 }, []), null);
  assert.equal(effectiveCorrelation(null, []), null);
});

test('a missing payload is expected only when the correlation ID points into it', () => {
  assert.equal(messageBodyState({ hasPayload: true, correlationLocation: '$message.payload#/orderId' }), 'modeled');
  assert.equal(messageBodyState({ hasPayload: false, correlationLocation: '$message.payload#/orderId' }), 'expected');
  assert.equal(messageBodyState({ hasPayload: false, correlationLocation: '$message.header#/traceId' }), 'unspecified');
  assert.equal(messageBodyState({ hasPayload: false }), 'unspecified');
});
