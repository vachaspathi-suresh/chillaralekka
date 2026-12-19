import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Roommate, Expense, SplitType } from '../types';
import { CATEGORIES } from '../data/categories';
import { sanitizeText, sanitizeNote, validateExpenseData } from '../utils/security';
import {
  X,
  IndianRupee,
  Sparkles,
  Users,
  Equal,
  Coins,
  AlertCircle,
  CheckCircle2,
  RotateCcw,
  Camera,
  Receipt,
} from 'lucide-react';

interface AddExpenseModalProps {
  isOpen: boolean;
  onClose: () => void;
  roommates: Roommate[];
  activeUserId: string;
  onSaveExpense: (expense: Omit<Expense, 'id' | 'createdAt'>) => void;
  onOpenReceiptScanner?: () => void;
  initialExpense?: Expense | null;
}

export const AddExpenseModal: React.FC<AddExpenseModalProps> = ({
  isOpen,
  onClose,
  roommates,
  activeUserId,
  onSaveExpense,
  onOpenReceiptScanner,
  initialExpense,
}) => {
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('groceries');
  const [paidBy, setPaidBy] = useState(activeUserId || roommates[0]?.id || '');
  const [splitAmong, setSplitAmong] = useState<string[]>(roommates.map((r) => r.id));
  const [splitType, setSplitType] = useState<SplitType>('EQUAL');
  const [exactAmounts, setExactAmounts] = useState<Record<string, string>>({});
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [note, setNote] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  // Keep latest roommates accessible without re-running the form-reset effect on Realtime updates
  const roommatesRef = useRef(roommates);
  useEffect(() => {
    roommatesRef.current = roommates;
  }, [roommates]);

  // Track which modal session was initialized so Realtime updates don't wipe user input
  const wasOpenRef = useRef(false);
  const lastInitialExpenseIdRef = useRef<string | null>(null);

  // Initialize form defaults only when modal opens or switches to a different expense
  useEffect(() => {
    const opening = isOpen && !wasOpenRef.current;
    const targetExpenseId = initialExpense?.id ?? null;
    const switchedExpense = isOpen && targetExpenseId !== lastInitialExpenseIdRef.current;

    if (opening || switchedExpense) {
      if (initialExpense) {
        setTitle(initialExpense.title);
        setAmount(initialExpense.amount.toString());
        setCategory(initialExpense.category);
        setPaidBy(initialExpense.paidBy);
        setSplitAmong(initialExpense.splitAmong);
        setSplitType(initialExpense.splitType);
        setDate(initialExpense.date);
        setNote(initialExpense.note || '');
        if (initialExpense.exactAmounts) {
          const map: Record<string, string> = {};
          Object.entries(initialExpense.exactAmounts).forEach(([k, v]) => {
            map[k] = v.toString();
          });
          setExactAmounts(map);
        } else {
          setExactAmounts({});
        }
      } else {
        const currentRoommates = roommatesRef.current;
        setTitle('');
        setAmount('');
        setCategory('groceries');
        setPaidBy(activeUserId || currentRoommates[0]?.id || '');
        setSplitAmong(currentRoommates.map((r) => r.id));
        setSplitType('EQUAL');
        setExactAmounts({});
        setDate(new Date().toISOString().split('T')[0]);
        setNote('');
      }
      setValidationError(null);
    }

    wasOpenRef.current = isOpen;
    lastInitialExpenseIdRef.current = targetExpenseId;
  }, [isOpen, initialExpense, activeUserId]);

  const numAmount = parseFloat(amount) || 0;

  // Split calculation helpers
  const perPersonShare = splitAmong.length > 0 ? numAmount / splitAmong.length : 0;

  // Exact Amounts sum & remaining
  const totalAllocatedExact = useMemo(() => {
    return splitAmong.reduce((acc, id) => acc + (parseFloat(exactAmounts[id] || '0') || 0), 0);
  }, [exactAmounts, splitAmong]);

  const remainingExact = Math.round((numAmount - totalAllocatedExact) * 100) / 100;
  const isExactBalanced = numAmount > 0 && Math.abs(remainingExact) <= 0.05;

  if (!isOpen) return null;

  const quickTitles = [
    'Biryani & Thums Up 🍗',
    'Kirana & Palu 🛒',
    'Current Bill ⚡',
    'Chai & Sutta ☕',
    'Water Cans 💧',
    'Wi-Fi Bill 📶',
  ];

  const handleToggleRoommate = (id: string) => {
    setValidationError(null);
    if (splitAmong.includes(id)) {
      if (splitAmong.length > 1) {
        const next = splitAmong.filter((item) => item !== id);
        setSplitAmong(next);
      }
    } else {
      setSplitAmong([...splitAmong, id]);
    }
  };

  const handleSelectAll = () => {
    setValidationError(null);
    setSplitAmong(roommates.map((r) => r.id));
  };

  // Switch split type and prefill sensible defaults
  const handleSwitchSplitType = (newType: SplitType) => {
    setSplitType(newType);
    setValidationError(null);

    if (newType === 'EXACT' && numAmount > 0 && splitAmong.length > 0) {
      const baseShare = Math.floor((numAmount / splitAmong.length) * 100) / 100;
      const initial: Record<string, string> = {};
      let running = 0;
      splitAmong.forEach((id, idx) => {
        if (idx === splitAmong.length - 1) {
          initial[id] = (numAmount - running).toFixed(2);
        } else {
          initial[id] = baseShare.toFixed(2);
          running += baseShare;
        }
      });
      setExactAmounts(initial);
    }
  };

  // Helper: Distribute evenly in manual exact mode
  const handleDistributeEvenlyExact = () => {
    if (numAmount <= 0 || splitAmong.length === 0) return;
    const baseShare = Math.floor((numAmount / splitAmong.length) * 100) / 100;
    const updated: Record<string, string> = {};
    let running = 0;
    splitAmong.forEach((id, idx) => {
      if (idx === splitAmong.length - 1) {
        updated[id] = (numAmount - running).toFixed(2);
      } else {
        updated[id] = baseShare.toFixed(2);
        running += baseShare;
      }
    });
    setExactAmounts(updated);
    setValidationError(null);
  };

  // Helper: Auto-fill remaining amount into a roommate's input
  const handleAutoFillRemainingExact = (personId: string) => {
    const currentVal = parseFloat(exactAmounts[personId] || '0') || 0;
    const newVal = Math.max(0, currentVal + remainingExact);
    setExactAmounts({
      ...exactAmounts,
      [personId]: newVal.toFixed(2),
    });
    setValidationError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    if (!title.trim()) {
      setValidationError('Please enter a title for this expense.');
      return;
    }
    if (numAmount <= 0) {
      setValidationError('Please enter a valid expense amount greater than 0.');
      return;
    }
    if (splitAmong.length === 0) {
      setValidationError('Please select at least one roommate to split among.');
      return;
    }

    let parsedExactAmounts: Record<string, number> | undefined = undefined;

    if (splitType === 'EXACT') {
      if (!isExactBalanced) {
        setValidationError(
          `Manual amounts sum to ₹${totalAllocatedExact.toFixed(2)}, but total expense is ₹${numAmount.toFixed(2)}. Difference: ₹${Math.abs(remainingExact).toFixed(2)}`
        );
        return;
      }
      parsedExactAmounts = {};
      splitAmong.forEach((id) => {
        parsedExactAmounts![id] = parseFloat(exactAmounts[id] || '0') || 0;
      });

      // Absorb any tiny floating point discrepancy into first participant
      const currentSum = Object.values(parsedExactAmounts).reduce((a, b) => a + b, 0);
      const diff = numAmount - currentSum;
      if (Math.abs(diff) > 0 && Math.abs(diff) <= 0.5 && splitAmong[0]) {
        parsedExactAmounts[splitAmong[0]] = Math.round((parsedExactAmounts[splitAmong[0]] + diff) * 100) / 100;
      }
    }

    const cleanTitle = sanitizeText(title, 120);
    const cleanNote = sanitizeNote(note, 300);

    const validation = validateExpenseData({
      title: cleanTitle,
      amount: numAmount,
      paidBy,
      splitAmong,
      splitType,
      exactAmounts: parsedExactAmounts,
    });

    if (!validation.valid) {
      setValidationError(validation.error || 'Invalid expense data');
      return;
    }

    onSaveExpense({
      title: cleanTitle,
      amount: numAmount,
      category,
      paidBy,
      splitAmong,
      splitType,
      exactAmounts: parsedExactAmounts,
      items: initialExpense?.items,
      date,
      note: cleanNote || undefined,
    });

    // Reset form
    setTitle('');
    setAmount('');
    setNote('');
    setExactAmounts({});
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto">
      <div className="relative w-full max-w-lg rounded-3xl glass-panel border border-white/10 shadow-2xl overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5 sm:px-6 sm:py-4 border-b border-white/10 bg-slate-900/60">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-1.5">
              <span>{initialExpense ? '✏️ Edit Kharchu' : '+ Kotha Kharchu (Add Expense)'}</span>
            </h2>
            <p className="text-[10px] sm:text-[11px] text-amber-400">
              {initialExpense
                ? 'Update details, amount or split among flatmates.'
                : 'Split equally or with exact custom amounts.'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-3.5 sm:space-y-4 max-h-[82vh] overflow-y-auto">
          {/* Validation Error Banner */}
          {validationError && (
            <div className="p-3 rounded-2xl bg-rose-500/20 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2 animate-in fade-in">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
              <div className="font-medium">{validationError}</div>
            </div>
          )}

          {/* AI Receipt Scanner Quick Launcher */}
          {onOpenReceiptScanner && (
            <div className="p-3.5 rounded-2xl bg-gradient-to-r from-amber-500/15 via-yellow-500/10 to-transparent border border-amber-500/30 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-300 flex items-center justify-center text-lg shrink-0 border border-amber-500/30 shadow-inner">
                  🧾
                </div>
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-bold text-white">Got a 30+ item Supermarket Bill?</span>
                    <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                      Flash AI ⚡ Free
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 truncate">
                    Don't type items manually! Scan receipt and auto-split.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenReceiptScanner();
                }}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition-all shadow-md shadow-amber-500/20 active:scale-95 shrink-0"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Scan Receipt</span>
              </button>
            </div>
          )}

          {/* Amount Input */}
          <div>
            <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
              Kharchu Amount (₹)
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-amber-400">
                <IndianRupee className="w-6 h-6 stroke-[2.5]" />
              </div>
              <input
                type="number"
                step="any"
                required
                placeholder="0.00"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setValidationError(null);
                }}
                className="w-full pl-12 pr-4 py-3 rounded-2xl bg-slate-900/80 border border-amber-500/30 text-2xl font-black text-amber-300 placeholder:text-slate-600 focus:outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-500/20"
                autoFocus
              />
            </div>
          </div>

          {/* Title Input & Quick suggestions */}
          <div>
            <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
              Endhuku Kharchu Pettav? (Title)
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Swiggy Biryani, Current Bill, Lizol"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl bg-slate-900/80 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
            />
            {/* Quick Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-2">
              {quickTitles.map((qt) => (
                <button
                  key={qt}
                  type="button"
                  onClick={() => setTitle(qt)}
                  className="px-2.5 py-1 rounded-full bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 whitespace-nowrap transition-colors border border-white/5 font-medium"
                >
                  {qt}
                </button>
              ))}
            </div>
          </div>

          {/* Category Picker */}
          <div>
            <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
              Category
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`flex items-center gap-2 p-2 rounded-xl border text-left transition-all ${
                    category === cat.id
                      ? 'bg-amber-500/20 border-amber-500 text-amber-300 shadow-sm'
                      : 'bg-slate-900/60 border-white/5 text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                  }`}
                >
                  <span className="text-lg">{cat.icon}</span>
                  <div className="truncate">
                    <div className="text-[11px] font-bold leading-tight truncate">{cat.name}</div>
                    <div className="text-[9px] text-slate-500 truncate">{cat.sub}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Paid By */}
          <div>
            <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
              Dabbulu Evaru Kattaru? (Paid By)
            </label>
            <select
              value={paidBy}
              onChange={(e) => setPaidBy(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl bg-slate-900/80 border border-white/10 text-sm text-white focus:outline-none focus:border-amber-400"
            >
              {roommates.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.avatar} {r.name} ({r.nickname})
                </option>
              ))}
            </select>
          </div>

          {/* ============================================================== */}
          {/* SPLIT OPTIONS SELECTOR (EQUAL, MANUAL EXACT AMOUNT) */}
          {/* ============================================================== */}
          <div className="space-y-3 pt-2 border-t border-white/5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-amber-400" />
                <span>Split Type (How to split?)</span>
              </label>
            </div>

            {/* Segmented Mode Selector */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-900 border border-white/10">
              <button
                type="button"
                onClick={() => handleSwitchSplitType('EQUAL')}
                className={`py-2 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                  splitType === 'EQUAL'
                    ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/50'
                }`}
              >
                <Equal className="w-3.5 h-3.5" />
                <span>Equal (=)</span>
              </button>

              <button
                type="button"
                onClick={() => handleSwitchSplitType('EXACT')}
                className={`py-2 px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                  splitType === 'EXACT'
                    ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/50'
                }`}
              >
                <Coins className="w-3.5 h-3.5" />
                <span>Manual (₹)</span>
              </button>
            </div>

            {/* MODE 1: EQUAL SPLIT */}
            {splitType === 'EQUAL' && (
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-400">
                    Select flatmates sharing this bill ({splitAmong.length})
                  </span>
                  <button
                    type="button"
                    onClick={handleSelectAll}
                    className="text-[11px] font-bold text-amber-400 hover:underline"
                  >
                    Andarki (Select All)
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {roommates.map((r) => {
                    const isSelected = splitAmong.includes(r.id);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => handleToggleRoommate(r.id)}
                        className={`flex items-center justify-between p-2.5 rounded-xl border text-left transition-all ${
                          isSelected
                            ? 'bg-amber-500/15 border-amber-500/40 text-white'
                            : 'bg-slate-900/50 border-white/5 text-slate-500 opacity-60'
                        }`}
                      >
                        <div className="flex items-center gap-2 truncate">
                          <span className="text-base">{r.avatar}</span>
                          <span className="text-xs font-semibold truncate">{r.name}</span>
                        </div>
                        {isSelected && (
                          <span className="w-4 h-4 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center text-[10px] font-bold">
                            ✓
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {numAmount > 0 && splitAmong.length > 0 && (
                  <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-between text-xs">
                    <span className="text-slate-300">Share per roommate:</span>
                    <span className="font-bold text-amber-300">
                      ₹{numAmount.toFixed(0)} ÷ {splitAmong.length} = ~₹{perPersonShare.toFixed(1)} each
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* MODE 2: MANUAL AMOUNT SPLIT (₹) */}
            {splitType === 'EXACT' && (
              <div className="space-y-3 pt-1">
                {/* Actions Header */}
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-[11px] text-slate-400">
                    Specify exact ₹ for each person:
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDistributeEvenlyExact}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-400 hover:text-amber-300 px-2 py-0.5 rounded-lg bg-amber-500/10 border border-amber-500/20"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Split Evenly</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleSelectAll}
                      className="text-[11px] font-bold text-slate-400 hover:text-white"
                    >
                      Select All
                    </button>
                  </div>
                </div>

                {/* Balancer Status Alert */}
                <div
                  className={`p-2.5 rounded-2xl border text-xs flex items-center justify-between ${
                    isExactBalanced
                      ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                      : remainingExact > 0
                      ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                      : 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-bold">
                    {isExactBalanced ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <AlertCircle className="w-4 h-4" />
                    )}
                    <span>
                      {isExactBalanced
                        ? `✓ Perfect match! (₹${numAmount})`
                        : remainingExact > 0
                        ? `Remaining: ₹${remainingExact.toFixed(2)} left to allocate`
                        : `⚠️ Exceeds total by ₹${Math.abs(remainingExact).toFixed(2)}`}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono opacity-80">
                    Total: ₹{totalAllocatedExact.toFixed(2)} / ₹{numAmount}
                  </div>
                </div>

                {/* Flatmates Inputs List */}
                <div className="space-y-2">
                  {roommates.map((r) => {
                    const isIncluded = splitAmong.includes(r.id);
                    const currentVal = exactAmounts[r.id] || '';
                    const percentEquivalent =
                      numAmount > 0
                        ? (((parseFloat(currentVal) || 0) / numAmount) * 100).toFixed(0)
                        : '0';

                    return (
                      <div
                        key={r.id}
                        className={`p-2.5 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                          isIncluded
                            ? 'bg-slate-900/80 border-white/10'
                            : 'bg-slate-900/30 border-white/5 opacity-40'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleRoommate(r.id)}
                          className="flex items-center gap-2 truncate text-left flex-1"
                        >
                          <span className="text-xl">{r.avatar}</span>
                          <div className="truncate">
                            <div className="text-xs font-bold text-white truncate flex items-center gap-1">
                              <span>{r.name}</span>
                              {r.id === paidBy && (
                                <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-300 font-semibold">
                                  Payer
                                </span>
                              )}
                            </div>
                            {isIncluded && (
                              <div className="text-[10px] text-slate-500">
                                ~{percentEquivalent}% of total
                              </div>
                            )}
                          </div>
                        </button>

                        {isIncluded ? (
                          <div className="flex items-center gap-1.5">
                            {remainingExact > 0.05 && (
                              <button
                                type="button"
                                onClick={() => handleAutoFillRemainingExact(r.id)}
                                className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-[10px] font-bold border border-amber-500/30"
                                title="Add remaining unallocated amount here"
                              >
                                +₹{remainingExact.toFixed(0)}
                              </button>
                            )}

                            <div className="relative w-28">
                              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs font-bold">
                                ₹
                              </span>
                              <input
                                type="number"
                                step="any"
                                min="0"
                                placeholder="0.00"
                                value={currentVal}
                                onChange={(e) => {
                                  setExactAmounts({
                                    ...exactAmounts,
                                    [r.id]: e.target.value,
                                  });
                                  setValidationError(null);
                                }}
                                className="w-full pl-6 pr-2.5 py-1.5 rounded-xl bg-slate-950 border border-white/15 text-xs font-bold text-amber-300 text-right focus:outline-none focus:border-amber-400"
                              />
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleToggleRoommate(r.id)}
                            className="text-[10px] text-slate-500 hover:text-slate-300 px-2 py-1 rounded-lg border border-white/5"
                          >
                            + Include
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

          </div>

          {/* Date Picker */}
          <div>
            <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
              Date
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-4 py-2 rounded-xl bg-slate-900/80 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
            />
          </div>

          {/* Optional Note */}
          <div>
            <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
              Optional Note
            </label>
            <input
              type="text"
              placeholder="e.g. Swiggy coupon discount applied"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full px-4 py-2 rounded-xl bg-slate-900/80 border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
            />
          </div>

          {/* Submit Button */}
          <div className="pt-2">
            <button
              type="submit"
              disabled={numAmount <= 0 || !title.trim()}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 disabled:opacity-50 disabled:cursor-not-allowed text-slate-950 font-black text-sm tracking-wide shadow-xl shadow-amber-500/20 active:scale-95 transition-all flex items-center justify-center gap-2"
            >
              <Sparkles className="w-4 h-4" />
              <span>{initialExpense ? 'Save Changes ✓' : 'Kharchu Save Cheyyi (Save)'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
