import { describe, expect, it } from 'vitest';
import {
  sanitizeNote,
  sanitizePhone,
  sanitizeText,
  sanitizeUpiId,
  validateAmount,
  validateExpenseData,
  validateSettlementData,
} from './security';

describe('sanitization helpers', () => {
  it('strips HTML tags and trims text safely', () => {
    expect(sanitizeText('<script>alert(1)</script>Milk & Bread')).toBe('alert(1)Milk & Bread');
    expect(sanitizeText('  DMart ₹500  ')).toBe('DMart ₹500');
  });

  it('respects max length in sanitizeNote', () => {
    expect(sanitizeNote('<b>hello</b>')).toBe('hello');
    expect(sanitizeNote('a'.repeat(50), 10)).toHaveLength(10);
  });

  it('normalizes UPI IDs and phone numbers', () => {
    expect(sanitizeUpiId('  MyName@OkAxis! ')).toBe('myname@okaxis');
    expect(sanitizePhone('+91 98480-12345 ext')).toBe('+919848012345');
  });
});

describe('validateAmount', () => {
  it('accepts valid positive amounts and rounds to 2 decimals', () => {
    expect(validateAmount(123.456)).toEqual({ valid: true, cleanAmount: 123.46 });
    expect(validateAmount('250')).toEqual({ valid: true, cleanAmount: 250 });
  });

  it('rejects zero, negative, NaN, and oversized values', () => {
    expect(validateAmount(0).valid).toBe(false);
    expect(validateAmount(-10).valid).toBe(false);
    expect(validateAmount('abc').valid).toBe(false);
    expect(validateAmount(2_000_000).valid).toBe(false);
  });
});

describe('validateExpenseData', () => {
  it('validates balanced EXACT splits and rejects mismatched sums', () => {
    expect(
      validateExpenseData({
        title: 'Dinner',
        amount: 300,
        paidBy: 'a',
        splitAmong: ['a', 'b'],
        splitType: 'EXACT',
        exactAmounts: { a: 120, b: 180 },
      }).valid
    ).toBe(true);

    expect(
      validateExpenseData({
        title: 'Dinner',
        amount: 300,
        paidBy: 'a',
        splitAmong: ['a', 'b'],
        splitType: 'EXACT',
        exactAmounts: { a: 100, b: 150 },
      }).valid
    ).toBe(false);
  });

  it('requires at least one participant', () => {
    expect(
      validateExpenseData({
        title: 'Tea',
        amount: 20,
        paidBy: 'a',
        splitAmong: [],
        splitType: 'EQUAL',
      }).valid
    ).toBe(false);
  });
});

describe('validateSettlementData', () => {
  it('enforces two-way handshake party rules', () => {
    // Valid request by payer
    expect(
      validateSettlementData({
        payerId: 'b',
        receiverId: 'a',
        amount: 100,
        currentUserId: 'b',
        mode: 'REQUEST',
      }).valid
    ).toBe(true);

    // Receiver cannot forge a PENDING request as payer
    expect(
      validateSettlementData({
        payerId: 'b',
        receiverId: 'a',
        amount: 100,
        currentUserId: 'a',
        mode: 'REQUEST',
      }).valid
    ).toBe(false);

    // Valid direct settle by receiver
    expect(
      validateSettlementData({
        payerId: 'b',
        receiverId: 'a',
        amount: 100,
        currentUserId: 'a',
        mode: 'DIRECT',
      }).valid
    ).toBe(true);

    // Cannot settle with yourself
    expect(
      validateSettlementData({
        payerId: 'a',
        receiverId: 'a',
        amount: 100,
        currentUserId: 'a',
        mode: 'DIRECT',
      }).valid
    ).toBe(false);
  });
});
