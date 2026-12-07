import assert from 'node:assert/strict';
import { test } from 'node:test';

import { chargedCredits, creditLevelLook, insufficientCredits, partsKey } from './credit-quote.ts';

test('creditLevelLook: ok green, yellow / orange warn, red blocks adding', () => {
  assert.deepEqual(creditLevelLook('ok'), {
    tint: 'success',
    icon: 'check',
    blocks: false,
    labelKey: 'credits.quote.level.ok',
    hintKey: 'credits.quote.hint.ok',
  });
  assert.equal(creditLevelLook('yellow').tint, 'brand');
  assert.equal(creditLevelLook('yellow').blocks, false);
  assert.equal(creditLevelLook('orange').tint, 'warning');
  assert.equal(creditLevelLook('orange').blocks, false);
  assert.equal(creditLevelLook('orange').hintKey, 'credits.quote.hint.orange');
  assert.equal(creditLevelLook('red').tint, 'destructive');
  assert.equal(creditLevelLook('red').blocks, true);
  assert.equal(creditLevelLook('red').labelKey, 'credits.quote.level.red');
});

test('creditLevelLook: an unknown or missing level reads as ok', () => {
  assert.equal(creditLevelLook(undefined).tint, 'success');
  assert.equal(creditLevelLook(null).blocks, false);
  assert.equal(creditLevelLook('purple').labelKey, 'credits.quote.level.ok');
});

test('chargedCredits: the quote, all that is left with finish, nothing when refused', () => {
  assert.equal(chargedCredits({ charged: 1.25, remaining: 4, level: 'ok' }, false), 1.25);
  assert.equal(chargedCredits({ charged: 1.25, remaining: 4, level: 'ok' }, true), 4);
  assert.equal(chargedCredits({ charged: 2, remaining: 2, level: 'yellow' }, false), 2);
  assert.equal(chargedCredits({ charged: 0, remaining: 1, level: 'red' }, true), 0);
});

test('insufficientCredits: required / remaining from the 409 details', () => {
  assert.deepEqual(
    insufficientCredits([
      { field: 'required', message: '3.5' },
      { field: 'remaining', message: '1' },
      { field: 'level', message: 'red' },
    ]),
    { required: 3.5, remaining: 1 },
  );
  assert.equal(insufficientCredits([{ field: 'required', message: '3' }]), null);
  assert.equal(insufficientCredits([{ field: 'required', message: 'x' }, { field: 'remaining', message: '1' }]), null);
  assert.equal(insufficientCredits(undefined), null);
});

test('partsKey: order of the parts does not matter', () => {
  assert.equal(partsKey(['hood', 'bumper_front']), partsKey(['bumper_front', 'hood']));
  assert.equal(partsKey([]), '');
});
