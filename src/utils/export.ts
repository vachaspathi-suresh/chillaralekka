import { Expense, Roommate } from '../types';
import { CATEGORIES } from '../data/categories';

/**
 * Safely escape a single CSV cell per RFC 4180 and neutralize spreadsheet formula injection.
 */
export function escapeCsvCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Format a YYYY-MM string as a readable label (e.g. "2026-12" -> "December 2026").
 */
export function formatMonthLabel(monthKey: string): string {
  const [yearStr, monthStr] = monthKey.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!year || !month || month < 1 || month > 12) return monthKey;
  return new Date(year, month - 1, 1).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
}

/**
 * Extract sorted unique YYYY-MM keys from expenses (newest first).
 */
export function getAvailableMonths(expenses: Expense[]): string[] {
  const set = new Set<string>();
  expenses.forEach((e) => {
    if (typeof e.date === 'string' && /^\d{4}-\d{2}/.test(e.date)) {
      set.add(e.date.slice(0, 7));
    }
  });
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

/**
 * Build an RFC 4180 CSV statement for a list of expenses.
 */
export function buildExpensesCsv(expenses: Expense[], roommates: Roommate[]): string {
  const roommateMap = new Map(roommates.map((r) => [r.id, r.name]));
  const categoryMap = new Map(CATEGORIES.map((c) => [c.id, c.name]));

  const headers = [
    'Date',
    'Title',
    'Category',
    'Paid By',
    'Split Among',
    'Split Type',
    'Amount (INR)',
    'Note',
  ];

  const rows = [...expenses]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((e) => {
      const paidByName = roommateMap.get(e.paidBy) || 'Flatmate';
      const splitNames = e.splitAmong
        .map((id) => roommateMap.get(id) || 'Flatmate')
        .join('; ');
      const categoryName = categoryMap.get(e.category) || e.category;
      return [
        e.date,
        e.title,
        categoryName,
        paidByName,
        splitNames,
        e.splitType,
        e.amount.toFixed(2),
        e.note || '',
      ]
        .map(escapeCsvCell)
        .join(',');
    });

  return [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

/**
 * Trigger a browser download of a CSV string.
 */
export function downloadCsv(filename: string, csvContent: string): void {
  const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
