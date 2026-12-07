import assert from 'node:assert/strict';
import { test } from 'node:test';

import { creditsText, formatCredits, hasCreditsLeft, isCutPiece, parseCredits, productUsesCredits } from './credits.ts';

test('creditsText: remaining / total, nothing for a roll or a fixed barcode (TEC-1221)', () => {
  assert.equal(creditsText({ credits_total: 5, credits_remaining: 3 }), '3 / 5');
  assert.equal(creditsText(null), null);
  assert.equal(creditsText(undefined), null);
});

test('creditsText: decimal credits in the locale format (kredi tanımları)', () => {
  assert.equal(creditsText({ credits_total: 5, credits_remaining: 1.25 }, 'en'), '1.25 / 5');
  assert.equal(creditsText({ credits_total: 5, credits_remaining: 1.25 }, 'tr'), '1,25 / 5');
});

test('formatCredits: whole numbers without decimals, else two digits', () => {
  assert.equal(formatCredits(2, 'en'), '2');
  assert.equal(formatCredits(1.25, 'en'), '1.25');
  assert.equal(formatCredits(1.5, 'en'), '1.50');
  assert.equal(formatCredits(0.25, 'de'), '0,25');
  assert.equal(formatCredits(1.999, 'en'), '2');
  assert.equal(formatCredits('3.10', 'en'), '3.10');
  assert.equal(formatCredits(0, 'en'), '0');
  assert.equal(formatCredits(null), '');
  assert.equal(formatCredits(undefined), '');
});

test('hasCreditsLeft: a unit with 0 credits cannot be selected, one without credits can', () => {
  assert.equal(hasCreditsLeft({ credits_total: 5, credits_remaining: 0 }), false);
  assert.equal(hasCreditsLeft({ credits_total: 5, credits_remaining: 1 }), true);
  assert.equal(hasCreditsLeft(null), true);
});

test('isCutPiece: a unit with meters and credits is used whole, a roll without credits is cut (TEC-1242)', () => {
  const credits = { credits_total: 5, credits_remaining: 4 };
  assert.equal(isCutPiece({ unit_kind: 'serial', remaining_meters: '3.00', credits }), true);
  assert.equal(isCutPiece({ unit_kind: 'serial', remaining_meters: '3.00', credits: null }), false);
  assert.equal(isCutPiece({ unit_kind: 'serial', remaining_meters: null, credits }), false);
  assert.equal(isCutPiece({ unit_kind: 'fixed', remaining_meters: null, credits: null }), false);
});

test('productUsesCredits: only serial piece products', () => {
  assert.equal(productUsesCredits({ unit_type: 'piece', uses_fixed_barcode: false }), true);
  assert.equal(productUsesCredits({ unit_type: 'piece', uses_fixed_barcode: true }), false);
  assert.equal(productUsesCredits({ unit_type: 'roll_meter', uses_fixed_barcode: false }), false);
});

test('parseCredits: whole numbers 1..1000', () => {
  assert.equal(parseCredits(' 7 '), 7);
  assert.equal(parseCredits('1000'), 1000);
  assert.equal(parseCredits('0'), null);
  assert.equal(parseCredits('1001'), null);
  assert.equal(parseCredits('2.5'), null);
  assert.equal(parseCredits(''), null);
});
