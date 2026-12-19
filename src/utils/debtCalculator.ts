import { Expense, Settlement, SimplifiedDebt } from '../types';

export interface RoommateBalance {
  id: string;
  netBalance: number; // positive = owed money, negative = owes money
  totalPaid: number;
  totalShare: number;
}

/**
 * Calculates net balances and simplified debt transactions (Min Cash Flow algorithm)
 */
export function calculateBalancesAndDebts(
  roommateIds: string[],
  expenses: Expense[],
  settlements: Settlement[]
): {
  balances: Record<string, RoommateBalance>;
  simplifiedDebts: SimplifiedDebt[];
  totalHouseholdSpend: number;
  categoryTotals: Record<string, number>;
} {
  const balances: Record<string, RoommateBalance> = {};
  const categoryTotals: Record<string, number> = {};
  let totalHouseholdSpend = 0;

  // Initialize balances
  roommateIds.forEach((id) => {
    balances[id] = {
      id,
      netBalance: 0,
      totalPaid: 0,
      totalShare: 0,
    };
  });

  // 1. Process Expenses
  expenses.forEach((expense) => {
    totalHouseholdSpend += expense.amount;
    categoryTotals[expense.category] = (categoryTotals[expense.category] || 0) + expense.amount;

    if (!balances[expense.paidBy]) {
      balances[expense.paidBy] = { id: expense.paidBy, netBalance: 0, totalPaid: 0, totalShare: 0 };
    }
    balances[expense.paidBy].totalPaid += expense.amount;
    balances[expense.paidBy].netBalance += expense.amount;

    // Splits
    const participants = expense.splitAmong.length > 0 ? expense.splitAmong : [expense.paidBy];
    const equalShare = expense.amount / participants.length;

    participants.forEach((personId) => {
      const isCustomSplit =
        (expense.splitType === 'CUSTOM' || expense.splitType === 'EXACT') &&
        expense.exactAmounts &&
        expense.exactAmounts[personId] !== undefined;

      const share = isCustomSplit ? expense.exactAmounts![personId] : equalShare;

      if (!balances[personId]) {
        balances[personId] = { id: personId, netBalance: 0, totalPaid: 0, totalShare: 0 };
      }

      balances[personId].totalShare += share;
      balances[personId].netBalance -= share;
    });
  });

  // 2. Process Settlements (ONLY CONFIRMED ones clear debt)
  settlements.forEach((settlement) => {
    if (settlement.status === 'CONFIRMED') {
      if (balances[settlement.payerId]) {
        balances[settlement.payerId].netBalance += settlement.amount;
      }
      if (balances[settlement.receiverId]) {
        balances[settlement.receiverId].netBalance -= settlement.amount;
      }
    }
  });

  // Round balances to 2 decimal places to avoid float precision issues
  Object.keys(balances).forEach((id) => {
    balances[id].netBalance = Math.round(balances[id].netBalance * 100) / 100;
  });

  // 3. Min Cash Flow (Greedy Debt Simplification)
  const creditors: { id: string; amount: number }[] = [];
  const debtors: { id: string; amount: number }[] = [];

  Object.entries(balances).forEach(([id, bal]) => {
    if (bal.netBalance > 0.05) {
      creditors.push({ id, amount: bal.netBalance });
    } else if (bal.netBalance < -0.05) {
      debtors.push({ id, amount: Math.abs(bal.netBalance) });
    }
  });

  // Sort descending
  creditors.sort((a, b) => b.amount - a.amount);
  debtors.sort((a, b) => b.amount - a.amount);

  const simplifiedDebts: SimplifiedDebt[] = [];

  let cIdx = 0;
  let dIdx = 0;

  while (cIdx < creditors.length && dIdx < debtors.length) {
    const creditor = creditors[cIdx];
    const debtor = debtors[dIdx];

    const settledAmount = Math.min(creditor.amount, debtor.amount);
    if (settledAmount > 0.05) {
      simplifiedDebts.push({
        from: debtor.id,
        to: creditor.id,
        amount: Math.round(settledAmount * 100) / 100,
      });
    }

    creditor.amount -= settledAmount;
    debtor.amount -= settledAmount;

    if (creditor.amount < 0.05) cIdx++;
    if (debtor.amount < 0.05) dIdx++;
  }

  return {
    balances,
    simplifiedDebts,
    totalHouseholdSpend: Math.round(totalHouseholdSpend * 100) / 100,
    categoryTotals,
  };
}

/**
 * Generate a WhatsApp deep link with Telugu meme copy and UPI link
 */
export function generateWhatsAppNudgeUrl(
  phone: string | undefined,
  payerName: string,
  receiverName: string,
  amount: number,
  upiId?: string
): string {
  const upiLink = upiId
    ? `\n👉 GPay/PhonePe direct link: upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(receiverName)}&am=${amount}&cu=INR`
    : '';

  const message = `Oi ${payerName}! 👋\n` +
    `ChillaraLekka lo chusa mama... Nuvvu naaku *₹${amount.toFixed(0)}* ivvalasi undhi.\n` +
    `"Repu istha mama" ani cheppakunda ventane phone theesi GPay kottu! 🙏😂` +
    upiLink +
    `\n\n— *${receiverName}* via ChillaraLekka`;

  const cleanPhone = phone ? phone.replace(/[^0-9]/g, '') : '';
  const phoneParam = cleanPhone.length >= 10 ? (cleanPhone.startsWith('91') ? cleanPhone : `91${cleanPhone}`) : '';

  return `https://wa.me/${phoneParam}?text=${encodeURIComponent(message)}`;
}

/**
 * Checks whether a member has any unsettled dues or pending settlement requests.
 * Prevents a member from being removed or leaving the group if debts/credits remain.
 */
export function getMemberUnsettledStatus(
  userId: string,
  balances: Record<string, RoommateBalance>,
  settlements: Settlement[]
): {
  canLeave: boolean;
  netBalance: number;
  hasPendingSettlements: boolean;
  reason?: string;
} {
  const userBalance = balances[userId]?.netBalance || 0;
  const roundedNet = Math.round(userBalance * 100) / 100;

  const hasPending = settlements.some(
    (s) => s.status === 'PENDING' && (s.payerId === userId || s.receiverId === userId)
  );

  if (hasPending) {
    return {
      canLeave: false,
      netBalance: roundedNet,
      hasPendingSettlements: true,
      reason: 'There are pending payment approval requests that must be confirmed or rejected first.',
    };
  }

  if (roundedNet < -0.05) {
    return {
      canLeave: false,
      netBalance: roundedNet,
      hasPendingSettlements: false,
      reason: `Cannot exit or be removed! This roommate owes ₹${Math.abs(roundedNet).toFixed(2)} to flatmates. All debts must be settled first.`,
    };
  }

  if (roundedNet > 0.05) {
    return {
      canLeave: false,
      netBalance: roundedNet,
      hasPendingSettlements: false,
      reason: `Cannot exit or be removed! This roommate is still owed ₹${roundedNet.toFixed(2)} by flatmates. Collect or settle all dues first.`,
    };
  }

  return {
    canLeave: true,
    netBalance: 0,
    hasPendingSettlements: false,
  };
}

export interface ExpenseModificationCheck {
  canModify: boolean;
  isPayerOrAdmin: boolean;
  hasSubsequentSettlement: boolean;
  lockingSettlement?: Settlement;
  reason?: string;
}

/**
 * Checks whether an expense can be edited or deleted.
 * Deletion and Edit are ONLY allowed when:
 * 1. User is payer or admin.
 * 2. No confirmed settlement has been recorded between the participants after the expense date.
 */
export function checkExpenseModifiable(
  expense: Expense,
  settlements: Settlement[],
  currentUserId?: string,
  groupAdminId?: string,
  isUserAdmin?: boolean
): ExpenseModificationCheck {
  const isPayer = currentUserId ? expense.paidBy === currentUserId : false;
  const isAdmin = isUserAdmin ?? (groupAdminId ? groupAdminId === currentUserId : false);
  const isPayerOrAdmin = isPayer || isAdmin;

  if (!isPayerOrAdmin) {
    return {
      canModify: false,
      isPayerOrAdmin: false,
      hasSubsequentSettlement: false,
      reason: 'Only the person who paid or the Flat Admin can edit or delete this expense.',
    };
  }

  // All participants involved in this expense (payer and all split members)
  const expenseMembers = new Set([expense.paidBy, ...expense.splitAmong]);

  // If solo expense (only payer), no debt is created between members
  if (expenseMembers.size <= 1) {
    return {
      canModify: true,
      isPayerOrAdmin: true,
      hasSubsequentSettlement: false,
    };
  }

  // Determine expense reference timestamp (prefer exact createdAt over date-only string)
  const hasExpenseTimestamp = Boolean(expense.createdAt);
  const expenseTime = expense.createdAt
    ? new Date(expense.createdAt).getTime()
    : new Date(`${expense.date}T00:00:00`).getTime();

  // Find if any confirmed settlement involving any participant was recorded after this expense.
  // Because Min Cash Flow simplifies multi-person debts transitively across the entire group,
  // any settlement involving a participant after this bill invalidates past baseline balances.
  const lockingSettlement = settlements.find((s) => {
    if (s.status !== 'CONFIRMED') return false;

    // Check if either party in the settlement was involved in this expense
    const isInvolved = expenseMembers.has(s.payerId) || expenseMembers.has(s.receiverId);
    if (!isInvolved) return false;

    // Compare exact timestamps when both are available so a new expense added
    // AFTER a settlement on the same day is NOT falsely locked.
    const sDateStr = s.settledAt || s.createdAt;
    if (sDateStr) {
      const sTime = new Date(sDateStr).getTime();
      if (hasExpenseTimestamp && !Number.isNaN(expenseTime) && !Number.isNaN(sTime)) {
        return sTime >= expenseTime;
      }
      const sDateOnly = sDateStr.split('T')[0];
      if (sDateOnly > expense.date) return true;
      if (sDateOnly === expense.date && !hasExpenseTimestamp) return true;
    }

    return false;
  });

  if (lockingSettlement) {
    return {
      canModify: false,
      isPayerOrAdmin: true,
      hasSubsequentSettlement: true,
      lockingSettlement,
      reason:
        'This expense cannot be edited or deleted because a settlement was already confirmed involving its participants after this bill was recorded.',
    };
  }

  return {
    canModify: true,
    isPayerOrAdmin: true,
    hasSubsequentSettlement: false,
  };
}

/**
 * Checks if all flatmates are at ₹0 dues and no pending settlements exist.
 */
export function isLedgerFullySettled(
  balances: Record<string, RoommateBalance>,
  settlements: Settlement[]
): boolean {
  const hasPending = settlements.some((s) => s.status === 'PENDING');
  if (hasPending) return false;

  return Object.values(balances).every((b) => Math.abs(b.netBalance) <= 0.05);
}
