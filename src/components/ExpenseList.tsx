import React, { useState } from 'react';
import { Expense, Roommate, Group, Settlement } from '../types';
import { CATEGORIES } from '../data/categories';
import { checkExpenseModifiable } from '../utils/debtCalculator';
import { useFeedback } from './feedbackContext';
import { formatINR } from '../utils/format';
import {
  Search,
  Trash2,
  Plus,
  Camera,
  Receipt,
  ChevronDown,
  Pencil,
  Lock,
  X,
  FileText,
} from 'lucide-react';

interface ExpenseListProps {
  expenses: Expense[];
  roommates: Roommate[];
  currentUser?: Roommate | null;
  currentGroup?: Group | null;
  isAdmin?: boolean;
  settlements: Settlement[];
  onDeleteExpense: (id: string) => void;
  onEditExpense: (expense: Expense) => void;
  onOpenAddModal: () => void;
  onOpenReceiptScanner?: () => void;
}

export const ExpenseList: React.FC<ExpenseListProps> = ({
  expenses,
  roommates,
  currentUser,
  currentGroup,
  isAdmin,
  settlements,
  onDeleteExpense,
  onEditExpense,
  onOpenAddModal,
  onOpenReceiptScanner,
}) => {
  const { toast, confirmDialog } = useFeedback();
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const PAGE_SIZE = 25;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const getRoommate = (id: string) => roommates.find((r) => r.id === id);
  const getCategory = (catId: string) => CATEGORIES.find((c) => c.id === catId);

  // Filter expenses
  const filtered = expenses.filter((exp) => {
    const matchesSearch =
      exp.title.toLowerCase().includes(search.toLowerCase()) ||
      (exp.note && exp.note.toLowerCase().includes(search.toLowerCase()));
    const matchesCategory = selectedCategory === 'all' || exp.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  // Sort descending by date and paginate rendered cards for fast DOM performance
  const sortedExpenses = [...filtered].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
  );
  const visibleExpenses = sortedExpenses.slice(0, visibleCount);
  const remainingCount = sortedExpenses.length - visibleExpenses.length;

  return (
    <div className="max-w-3xl mx-auto px-4 py-3 space-y-3 sm:space-y-4">
      {/* Search and Category Filter Bar */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            placeholder="Kharchulu vethuku... (Search expenses)"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-9 py-2.5 rounded-2xl bg-slate-900/80 border border-white/10 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400/80 transition-colors"
          />
          {search.length > 0 && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 p-0.5"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Category Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1 -mx-1 px-1">
          <button
            onClick={() => setSelectedCategory('all')}
            className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap transition-all border shrink-0 ${
              selectedCategory === 'all'
                ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-md shadow-amber-500/20'
                : 'bg-slate-900/80 text-slate-400 border-white/5 hover:bg-slate-800'
            }`}
          >
            All Kharchulu
          </button>
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              onClick={() => setSelectedCategory(cat.id)}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-all border shrink-0 ${
                selectedCategory === cat.id
                  ? 'bg-amber-500 text-slate-950 border-amber-500 font-bold shadow-md shadow-amber-500/20'
                  : 'bg-slate-900/80 text-slate-400 border-white/5 hover:bg-slate-800'
              }`}
            >
              <span>{cat.icon}</span>
              <span>{cat.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Expense List Header: Count on Mobile, Action buttons on Desktop */}
      <div className="flex items-center justify-between pt-0.5">
        <div className="text-xs font-bold text-slate-400">
          Mothham <span className="text-white font-extrabold">{sortedExpenses.length}</span> Lekkalu
        </div>

        {/* Desktop Quick Buttons (hidden on mobile, mobile uses bottom navigation bar) */}
        <div className="hidden sm:flex items-center gap-2">
          {onOpenReceiptScanner && (
            <button
              onClick={onOpenReceiptScanner}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-750 text-amber-300 text-xs font-bold transition-all border border-amber-500/30 shadow-sm active:scale-95"
              title="Scan Supermarket Bill with Free Gemini Flash AI"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Scan Bill ⚡</span>
            </button>
          )}
          <button
            onClick={onOpenAddModal}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black transition-all shadow-md shadow-amber-500/20 active:scale-95"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>+ Add Kharchu</span>
          </button>
        </div>
      </div>

      {/* Empty State */}
      {sortedExpenses.length === 0 && (
        <div className="p-8 rounded-3xl glass-card text-center space-y-3 my-4 border border-white/5">
          <div className="text-4xl">🤷‍♂️</div>
          <h3 className="text-sm font-bold text-white">Inka Ekkada Kharchu Pettaledha?</h3>
          <p className="text-xs text-slate-400 max-w-xs mx-auto">
            Room lo no expenses recorded! Biryani tinnara ledante tea taagara? First kharchu add cheyyandi.
          </p>
          <div className="flex items-center justify-center gap-2.5 pt-1 flex-wrap">
            <button
              onClick={onOpenAddModal}
              className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-black shadow-lg shadow-amber-500/25 active:scale-95"
            >
              + Add First Expense
            </button>
            {onOpenReceiptScanner && (
              <button
                onClick={onOpenReceiptScanner}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-750 text-amber-300 text-xs font-bold border border-amber-500/30 flex items-center gap-1.5 shadow-sm active:scale-95"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Scan Supermarket Bill ⚡</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Streamlined Expense Cards */}
      <div className="space-y-2">
        {visibleExpenses.map((expense) => {
          const payer = getRoommate(expense.paidBy);
          const categoryObj = getCategory(expense.category);
          const perPerson =
            expense.splitAmong.length > 0 ? expense.amount / expense.splitAmong.length : expense.amount;
          const isExpanded = expandedId === expense.id;
          const modCheck = checkExpenseModifiable(
            expense,
            settlements,
            currentUser?.id,
            currentGroup?.created_by,
            isAdmin
          );

          // Calculate current user's individual share
          const isUserPayer = currentUser?.id === expense.paidBy;
          const isUserInSplit = currentUser ? expense.splitAmong.includes(currentUser.id) : false;
          const userExactShare =
            currentUser && expense.exactAmounts?.[currentUser.id] !== undefined
              ? expense.exactAmounts[currentUser.id]
              : perPerson;

          let personalStatusText = '';
          let personalStatusClass = 'text-slate-500';

          if (isUserPayer) {
            if (expense.splitAmong.length === 1 && isUserInSplit) {
              personalStatusText = 'You paid (solo)';
              personalStatusClass = 'text-emerald-400';
            } else {
              const lentAmount = expense.amount - (isUserInSplit ? userExactShare : 0);
              personalStatusText = `You lent ₹${lentAmount.toFixed(0)}`;
              personalStatusClass = 'text-emerald-400 font-bold';
            }
          } else if (isUserInSplit) {
            personalStatusText = `You owe ₹${userExactShare.toFixed(0)}`;
            personalStatusClass = 'text-rose-400 font-bold';
          } else {
            personalStatusText = 'Not involved';
            personalStatusClass = 'text-slate-500';
          }

          return (
            <div
              key={expense.id}
              className={`rounded-2xl glass-card border transition-all overflow-hidden ${
                isExpanded
                  ? 'border-amber-500/40 bg-slate-900/90 shadow-lg shadow-amber-500/5'
                  : 'border-white/5 hover:border-white/10 hover:bg-slate-900/60'
              }`}
            >
              {/* Tap-to-Expand Header Row */}
              <div
                onClick={() => setExpandedId(isExpanded ? null : expense.id)}
                className="p-3 sm:p-3.5 flex items-center justify-between gap-3 cursor-pointer select-none active:bg-white/5 transition-colors"
              >
                {/* Left: Icon + Title + Meta Subtitle */}
                <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                  <div className="w-10 h-10 rounded-xl bg-slate-800/90 border border-white/10 flex items-center justify-center text-lg shrink-0 shadow-inner">
                    {categoryObj?.icon || '📦'}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="text-sm font-bold text-white truncate leading-tight">
                        {expense.title}
                      </span>
                      {expense.items && expense.items.length > 0 && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-mono shrink-0">
                          🧾 {expense.items.length}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1 text-[11px] text-slate-400 mt-0.5 truncate">
                      <span className="text-amber-300/90 font-medium truncate">
                        {isUserPayer ? 'You' : payer?.name || 'Flatmate'} paid
                      </span>
                      <span className="text-slate-600">•</span>
                      <span>{expense.date}</span>
                      <span className="text-slate-600 hidden sm:inline">•</span>
                      <span className="hidden sm:inline">{expense.splitAmong.length} gang</span>
                    </div>
                  </div>
                </div>

                {/* Right: Total Amount + User Share Impact + Expand Chevron */}
                <div className="flex items-center gap-2 shrink-0 text-right">
                  <div>
                    <div className="text-sm sm:text-base font-black text-white tracking-tight">
                      {formatINR(expense.amount, Number.isInteger(expense.amount) ? 0 : 2)}
                    </div>
                    <div className={`text-[10px] leading-tight ${personalStatusClass}`}>
                      {personalStatusText}
                    </div>
                  </div>

                  <div className="text-slate-500 pl-1">
                    <ChevronDown
                      className={`w-4 h-4 transition-transform duration-200 ${
                        isExpanded ? 'rotate-180 text-amber-400' : ''
                      }`}
                    />
                  </div>
                </div>
              </div>

              {/* Collapsible Expanded Details (Accordion) */}
              {isExpanded && (
                <div className="px-3 pb-3 sm:px-4 sm:pb-3.5 pt-1 border-t border-white/5 space-y-3 animate-in fade-in duration-150">
                  {/* Category, Split Type & Note */}
                  <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-medium border border-white/5">
                        {categoryObj?.name || expense.category}
                      </span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-white/5">
                        {expense.splitType === 'EXACT' ? '₹ Exact Split' : 'Equal Split'}
                      </span>
                      {payer ? (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/20">
                          Paid by {payer.name} ({payer.nickname})
                        </span>
                      ) : (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-white/5">
                          Paid by Flatmate
                        </span>
                      )}
                    </div>
                  </div>

                  {expense.note && (
                    <div className="p-2 rounded-xl bg-slate-800/40 border border-white/5 text-xs text-slate-300 italic flex items-start gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                      <span>"{expense.note}"</span>
                    </div>
                  )}

                  {/* Roommate Split Details Grid */}
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Roommates Breakdown ({expense.splitAmong.length} flatmates):
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {expense.splitAmong.map((userId) => {
                        const person = getRoommate(userId);
                        const share =
                          expense.exactAmounts && expense.exactAmounts[userId] !== undefined
                            ? expense.exactAmounts[userId]
                            : perPerson;
                        const pct =
                          expense.amount > 0 ? ((share / expense.amount) * 100).toFixed(0) : '0';
                        const isThisUser = currentUser?.id === userId;

                        return (
                          <div
                            key={userId}
                            className={`p-2 rounded-xl border flex items-center justify-between text-xs ${
                              isThisUser
                                ? 'bg-amber-500/10 border-amber-500/30'
                                : 'bg-slate-900/80 border-white/5'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 truncate">
                              <span className="text-sm">{person?.avatar || '👤'}</span>
                              <span className="truncate text-slate-300 font-medium">
                                {person?.name || 'Flatmate'} {isThisUser ? '(You)' : ''}
                              </span>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="font-bold text-amber-300">₹{share.toFixed(1)}</span>
                              <span className="text-[10px] text-slate-500 ml-1">({pct}%)</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Itemized Supermarket Bill (if present) */}
                  {expense.items && expense.items.length > 0 && (
                    <div className="pt-1 space-y-1.5">
                      <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        <span className="flex items-center gap-1 text-emerald-400">
                          <Receipt className="w-3 h-3" />
                          <span>Scanned Bill Items ({expense.items.length}):</span>
                        </span>
                        <span className="text-slate-300 font-mono">
                          Total: ₹{expense.amount.toFixed(2)}
                        </span>
                      </div>

                      <div className="max-h-48 overflow-y-auto space-y-1 pr-1 no-scrollbar">
                        {expense.items.map((item, idx) => {
                          const isAll = item.assignedTo.length === roommates.length;
                          return (
                            <div
                              key={item.id || idx}
                              className="p-2 rounded-xl bg-slate-900/90 border border-white/5 flex items-center justify-between text-xs"
                            >
                              <div className="min-w-0 flex-1 pr-2">
                                <div className="flex items-center gap-1.5 font-bold text-white truncate">
                                  <span className="text-[10px] text-slate-500 font-normal">
                                    #{idx + 1}
                                  </span>
                                  <span className="truncate">{item.name}</span>
                                  {item.quantity && item.quantity > 1 && (
                                    <span className="text-[10px] text-slate-400 font-normal">
                                      ×{item.quantity}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] text-slate-400 truncate mt-0.5">
                                  {isAll ? (
                                    <span className="text-amber-300">Split by Everyone</span>
                                  ) : (
                                    <span>
                                      Split by:{' '}
                                      {item.assignedTo
                                        .map((uid) => getRoommate(uid)?.name || 'Someone')
                                        .join(', ')}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="text-right shrink-0 font-bold text-amber-300">
                                ₹{item.price.toFixed(1)}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Action Bar (Edit / Delete) */}
                  <div className="pt-2 border-t border-white/5 flex items-center justify-end gap-2">
                    {/* Edit Expense Button */}
                    {modCheck.canModify ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditExpense(expense);
                        }}
                        className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 font-bold text-xs border border-amber-500/30 transition-all active:scale-95"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit Kharchu</span>
                      </button>
                    ) : modCheck.hasSubsequentSettlement ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toast.warning(
                            `${modCheck.reason}\n\nTo modify or clear settled periods, use 'Reset Ledger' or 'Consolidate & Carry Forward' in Flat Settings.`,
                            'Cannot edit expense'
                          );
                        }}
                        className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800/80 text-slate-400 font-medium text-xs border border-white/5 opacity-70"
                        title="Locked: Settlements confirmed after this bill"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>Locked (Settled)</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toast.warning(
                            `Only ${payer?.name || 'the payer'} or the Flat Admin can edit this expense.`
                          );
                        }}
                        className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800/80 text-slate-400 font-medium text-xs border border-white/5 opacity-70"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit (Payer Only)</span>
                      </button>
                    )}

                    {/* Delete Expense Button */}
                    {modCheck.canModify ? (
                      <button
                        type="button"
                        onClick={async (e) => {
                          e.stopPropagation();
                          const ok = await confirmDialog({
                            title: 'Delete Expense?',
                            message: `"${expense.title}" kharchu delete cheyyala?`,
                            confirmLabel: 'Delete',
                            tone: 'danger',
                          });
                          if (ok) {
                            onDeleteExpense(expense.id);
                          }
                        }}
                        className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 font-bold text-xs border border-rose-500/30 transition-all active:scale-95"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    ) : modCheck.hasSubsequentSettlement ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toast.warning(
                            `${modCheck.reason}\n\nTo clean old settled records, use 'Reset Ledger' or 'Consolidate & Carry Forward' in Flat Settings.`,
                            'Cannot delete expense'
                          );
                        }}
                        className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800/80 text-slate-500 font-medium text-xs border border-white/5 opacity-60"
                        title="Locked: Settlements confirmed after this bill"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>Locked</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toast.warning(
                            `Only ${payer?.name || 'the payer'} or the Flat Admin can delete this expense.`
                          );
                        }}
                        className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800/80 text-slate-500 font-medium text-xs border border-white/5 opacity-60"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Pagination Footer (balances always use full history; only DOM rendering is paged) */}
      {remainingCount > 0 && (
        <div className="pt-2 flex justify-center">
          <button
            type="button"
            onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/10 text-xs font-bold text-amber-300 transition-all active:scale-95"
          >
            Show More Bills ({remainingCount} remaining)
          </button>
        </div>
      )}
    </div>
  );
};
