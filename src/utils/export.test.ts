import { describe, expect, it } from 'vitest';
import { formatINR } from './format';
import { buildExpensesCsv, escapeCsvCell, formatMonthLabel, getAvailableMonths } from './export';
import type { Expense, Roommate } from '../types';

describe('formatINR', () => {
  it('formats numbers with Indian digit grouping', () => {
    expect(formatINR(125000)).toBe('₹1,25,000');
    expect(formatINR(1234.5, 2)).toBe('₹1,234.50');
  });
});

describe('CSV export helpers', () => {
  it('escapes quotes/commas and neutralizes formula injection', () => {
    expect(escapeCsvCell('DMart, "Big"')).toBe('"DMart, ""Big"""');
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
  });

  it('extracts sorted unique months and formats readable labels', () => {
    const expenses: Expense[] = [
      {
        id: '1',
        title: 'A',
        amount: 100,
        category: 'food',
        paidBy: 'u1',
        splitAmong: ['u1'],
        splitType: 'EQUAL',
        date: '2026-10-05',
        createdAt: '2026-10-05T00:00:00Z',
      },
      {
        id: '2',
        title: 'B',
        amount: 200,
        category: 'groceries',
        paidBy: 'u1',
        splitAmong: ['u1'],
        splitType: 'EQUAL',
        date: '2026-12-01',
        createdAt: '2026-12-01T00:00:00Z',
      },
    ];

    expect(getAvailableMonths(expenses)).toEqual(['2026-12', '2026-10']);
    expect(formatMonthLabel('2026-12')).toBe('December 2026');
  });

  it('builds a complete RFC 4180 CSV statement', () => {
    const roommates: Roommate[] = [
      { id: 'u1', name: 'Ravi', nickname: 'R', avatar: '😎' },
      { id: 'u2', name: 'Suresh', nickname: 'S', avatar: '👑' },
    ];
    const expenses: Expense[] = [
      {
        id: 'e1',
        title: 'Biryani, Extra',
        amount: 500,
        category: 'food',
        paidBy: 'u1',
        splitAmong: ['u1', 'u2'],
        splitType: 'EQUAL',
        date: '2026-12-20',
        note: 'Dinner',
        createdAt: '2026-12-20T12:00:00Z',
      },
    ];

    const csv = buildExpensesCsv(expenses, roommates);
    expect(csv).toContain('Date,Title,Category,Paid By,Split Among,Split Type,Amount (INR),Note');
    expect(csv).toContain('"Biryani, Extra"');
    expect(csv).toContain('Ravi');
    expect(csv).toContain('Ravi; Suresh');
    expect(csv).toContain('500.00');
  });
});
