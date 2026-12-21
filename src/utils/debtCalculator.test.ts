import { describe, expect, it } from 'vitest';
import {
  calculateBalancesAndDebts,
  checkExpenseModifiable,
  generateWhatsAppNudgeUrl,
  getMemberUnsettledStatus,
  isLedgerFullySettled,
} from './debtCalculator';
import type { Expense, Settlement } from '../types';

const makeExpense = (overrides: Partial<Expense> = {}): Expense => ({
  id: 'exp-1',
  title: 'Biryani',
  amount: 300,
  category: 'food',
  paidBy: 'a',
  splitAmong: ['a', 'b', 'c'],
  splitType: 'EQUAL',
  date: '2026-12-20',
  createdAt: '2026-12-20T10:00:00.000Z',
  ...overrides,
});

const makeSettlement = (overrides: Partial<Settlement> = {}): Settlement => ({
  id: 'set-1',
  payerId: 'b',
  receiverId: 'a',
  amount: 100,
  status: 'CONFIRMED',
  createdAt: '2026-12-20T12:00:00.000Z',
  settledAt: '2026-12-20T12:05:00.000Z',
  ...overrides,
});

describe('calculateBalancesAndDebts', () => {
  it('splits an equal expense across participants and simplifies debts', () => {
    const result = calculateBalancesAndDebts(['a', 'b', 'c'], [makeExpense()], []);

    expect(result.totalHouseholdSpend).toBe(300);
    expect(result.categoryTotals.food).toBe(300);
    expect(result.balances.a.netBalance).toBe(200);
    expect(result.balances.b.netBalance).toBe(-100);
    expect(result.balances.c.netBalance).toBe(-100);
    expect(result.simplifiedDebts).toEqual([
      { from: 'b', to: 'a', amount: 100 },
      { from: 'c', to: 'a', amount: 100 },
    ]);
  });

  it('handles exact custom splits accurately', () => {
    const expense = makeExpense({
      amount: 500,
      splitType: 'EXACT',
      splitAmong: ['a', 'b', 'c'],
      exactAmounts: { a: 100, b: 250, c: 150 },
    });
    const result = calculateBalancesAndDebts(['a', 'b', 'c'], [expense], []);

    expect(result.balances.a.netBalance).toBe(400);
    expect(result.balances.b.netBalance).toBe(-250);
    expect(result.balances.c.netBalance).toBe(-150);
  });

  it('only applies CONFIRMED settlements and ignores PENDING/REJECTED', () => {
    const settlements = [
      makeSettlement({ id: 's1', payerId: 'b', receiverId: 'a', amount: 100, status: 'CONFIRMED' }),
      makeSettlement({ id: 's2', payerId: 'c', receiverId: 'a', amount: 100, status: 'PENDING' }),
      makeSettlement({ id: 's3', payerId: 'c', receiverId: 'a', amount: 50, status: 'REJECTED' }),
    ];

    const result = calculateBalancesAndDebts(['a', 'b', 'c'], [makeExpense()], settlements);

    expect(result.balances.a.netBalance).toBe(100);
    expect(result.balances.b.netBalance).toBe(0);
    expect(result.balances.c.netBalance).toBe(-100);
  });

  it('simplifies transitive multi-way debts (Min Cash Flow)', () => {
    const expenses = [
      makeExpense({ id: 'e1', paidBy: 'a', splitAmong: ['b'], amount: 200 }),
      makeExpense({ id: 'e2', paidBy: 'b', splitAmong: ['c'], amount: 200 }),
    ];

    const result = calculateBalancesAndDebts(['a', 'b', 'c'], expenses, []);
    expect(result.balances.b.netBalance).toBe(0);
    expect(result.simplifiedDebts).toEqual([{ from: 'c', to: 'a', amount: 200 }]);
  });
});

describe('getMemberUnsettledStatus & isLedgerFullySettled', () => {
  it('blocks leaving when owing, owed, or with pending settlements', () => {
    const { balances } = calculateBalancesAndDebts(['a', 'b'], [
      makeExpense({ amount: 200, paidBy: 'a', splitAmong: ['a', 'b'] }),
    ], []);

    expect(getMemberUnsettledStatus('a', balances, []).canLeave).toBe(false);
    expect(getMemberUnsettledStatus('b', balances, []).canLeave).toBe(false);
    expect(isLedgerFullySettled(balances, [])).toBe(false);

    const settled = [makeSettlement({ payerId: 'b', receiverId: 'a', amount: 100, status: 'CONFIRMED' })];
    const after = calculateBalancesAndDebts(['a', 'b'], [
      makeExpense({ amount: 200, paidBy: 'a', splitAmong: ['a', 'b'] }),
    ], settled);

    expect(getMemberUnsettledStatus('a', after.balances, settled).canLeave).toBe(true);
    expect(getMemberUnsettledStatus('b', after.balances, settled).canLeave).toBe(true);
    expect(isLedgerFullySettled(after.balances, settled)).toBe(true);

    const pending = [makeSettlement({ payerId: 'b', receiverId: 'a', amount: 50, status: 'PENDING' })];
    expect(getMemberUnsettledStatus('a', after.balances, pending).canLeave).toBe(false);
    expect(isLedgerFullySettled(after.balances, pending)).toBe(false);
  });
});

describe('checkExpenseModifiable', () => {
  it('allows a NEW expense added after a settlement earlier the same day', () => {
    const earlierSettlement = makeSettlement({
      createdAt: '2026-12-20T09:00:00.000Z',
      settledAt: '2026-12-20T09:05:00.000Z',
    });
    const laterExpense = makeExpense({
      date: '2026-12-20',
      createdAt: '2026-12-20T11:00:00.000Z',
    });

    const check = checkExpenseModifiable(laterExpense, [earlierSettlement], 'a', 'admin');
    expect(check.canModify).toBe(true);
    expect(check.hasSubsequentSettlement).toBe(false);
  });

  it('locks an expense created BEFORE a confirmed settlement involving a participant', () => {
    const oldExpense = makeExpense({
      date: '2026-12-20',
      createdAt: '2026-12-20T08:00:00.000Z',
    });
    const laterSettlement = makeSettlement({
      createdAt: '2026-12-20T10:00:00.000Z',
      settledAt: '2026-12-20T10:05:00.000Z',
    });

    const check = checkExpenseModifiable(oldExpense, [laterSettlement], 'a', 'admin');
    expect(check.canModify).toBe(false);
    expect(check.hasSubsequentSettlement).toBe(true);
  });

  it('blocks non-payer non-admin from editing or deleting', () => {
    const check = checkExpenseModifiable(makeExpense(), [], 'c', 'admin', false);
    expect(check.canModify).toBe(false);
    expect(check.isPayerOrAdmin).toBe(false);
  });

  it('allows admin via isUserAdmin override', () => {
    const check = checkExpenseModifiable(makeExpense(), [], 'new-admin', 'old-admin', true);
    expect(check.canModify).toBe(true);
    expect(check.isPayerOrAdmin).toBe(true);
  });
});

describe('generateWhatsAppNudgeUrl', () => {
  it('normalizes Indian phone numbers and embeds UPI deep link', () => {
    const url = generateWhatsAppNudgeUrl('98480 12345', 'Ravi', 'Suresh', 250, 'suresh@okaxis');
    expect(url).toContain('https://wa.me/919848012345?text=');
    expect(decodeURIComponent(url)).toContain('upi://pay?pa=suresh%40okaxis');
    expect(decodeURIComponent(url)).toContain('₹250');
  });
});
