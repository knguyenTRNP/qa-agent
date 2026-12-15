import test from 'node:test';
import assert from 'node:assert/strict';
import { refund } from './refund.mjs';

test('REF-01 exact remaining balance is refundable', () => assert.equal(refund(200, 200), 0));
test('REF-02 multiple refunds cannot exceed the original amount', () => {
  const remaining = refund(1000, 750);
  assert.equal(remaining, 250);
  assert.throws(() => refund(remaining, 251), RangeError);
});
test('REF-03 reject zero, negative and fractional cents', () => {
  for (const amount of [0, -1, 0.5]) assert.throws(() => refund(200, amount), RangeError);
});
