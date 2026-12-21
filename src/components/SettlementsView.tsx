import React, { useState } from 'react';
import { Roommate, Settlement, SimplifiedDebt } from '../types';
import { generateWhatsAppNudgeUrl } from '../utils/debtCalculator';
import { validateAmount, sanitizeNote } from '../utils/security';
import {
  Check,
  Send,
  CheckCircle2,
  MessageSquare,
  Clock,
  ArrowRight,
  ShieldCheck,
  Sparkles,
  XCircle,
  CreditCard,
  Lock,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { useFeedback } from './feedbackContext';

interface SettlementsViewProps {
  simplifiedDebts: SimplifiedDebt[];
  settlements: Settlement[];
  roommates: Roommate[];
  activeUser: Roommate | null;
  onRequestSettlement: (payerId: string, receiverId: string, amount: number, note?: string) => void;
  onDirectSettle: (payerId: string, receiverId: string, amount: number, note?: string) => void;
  onConfirmSettlement: (settlementId: string) => void;
  onRejectSettlement: (settlementId: string) => void;
}

export const SettlementsView: React.FC<SettlementsViewProps> = ({
  simplifiedDebts,
  settlements,
  roommates,
  activeUser,
  onRequestSettlement,
  onDirectSettle,
  onConfirmSettlement,
  onRejectSettlement,
}) => {
  const { toast } = useFeedback();
  const [customPayModal, setCustomPayModal] = useState<{
    isOpen: boolean;
    payerId: string;
    receiverId: string;
    defaultAmount: number;
    mode: 'REQUEST' | 'DIRECT';
  }>({
    isOpen: false,
    payerId: '',
    receiverId: '',
    defaultAmount: 0,
    mode: 'REQUEST',
  });

  const [settleAmount, setSettleAmount] = useState<string>('');
  const [settleNote, setSettleNote] = useState<string>('');

  const getRoommate = (id: string) => roommates.find((r) => r.id === id);

  const openSettleModal = (debt: SimplifiedDebt, mode: 'REQUEST' | 'DIRECT') => {
    setCustomPayModal({
      isOpen: true,
      payerId: debt.from,
      receiverId: debt.to,
      defaultAmount: debt.amount,
      mode,
    });
    setSettleAmount(debt.amount.toString());
    setSettleNote('');
  };

  const handleSettleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amtCheck = validateAmount(settleAmount);
    if (!amtCheck.valid) {
      toast.warning(amtCheck.error || 'Please enter a valid amount.');
      return;
    }

    const cleanVal = amtCheck.cleanAmount;
    const cleanNote = sanitizeNote(settleNote);

    if (customPayModal.mode === 'REQUEST') {
      onRequestSettlement(customPayModal.payerId, customPayModal.receiverId, cleanVal, cleanNote);
    } else {
      confetti({
        particleCount: 100,
        spread: 80,
        origin: { y: 0.6 },
        colors: ['#F59E0B', '#10B981', '#3B82F6'],
      });
      onDirectSettle(customPayModal.payerId, customPayModal.receiverId, cleanVal, cleanNote);
    }

    setCustomPayModal({ ...customPayModal, isOpen: false });
  };

  const handleQuickConfirm = (id: string) => {
    confetti({
      particleCount: 80,
      spread: 70,
      origin: { y: 0.6 },
    });
    onConfirmSettlement(id);
  };

  // Pending settlements
  const pendingSettlements = settlements.filter((s) => s.status === 'PENDING');
  // Past settlements
  const pastSettlements = settlements
    .filter((s) => s.status === 'CONFIRMED' || s.status === 'REJECTED')
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return (
    <div className="max-w-3xl mx-auto px-4 py-3 space-y-5">
      {/* Smart Debt Simplification Explanation Banner */}
      <div className="p-4 rounded-3xl glass-card border border-amber-500/20 bg-gradient-to-r from-amber-500/10 via-slate-900 to-amber-500/5 flex items-start gap-3">
        <span className="text-2xl">🧠</span>
        <div className="space-y-0.5">
          <h3 className="text-xs font-bold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
            <span>Smart Debt Simplification</span>
          </h3>
          <p className="text-xs text-slate-300 leading-relaxed">
            Direct settlements calculated to clear all balances in the minimum number of transactions. Only the involved flatmates can settle or approve their respective dues.
          </p>
        </div>
      </div>

      {/* Simplified Debts List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Pending Settlements ({simplifiedDebts.length})
          </h3>
          <span className="text-[11px] text-amber-400 font-semibold">
            {simplifiedDebts.length === 0 ? '✨ All clear bava!' : 'Settle pending dues'}
          </span>
        </div>

        {simplifiedDebts.length === 0 ? (
          <div className="p-8 rounded-3xl glass-card text-center space-y-2 border border-white/5">
            <div className="text-4xl">🕊️</div>
            <h4 className="text-sm font-bold text-white">Andari Hisab Clear!</h4>
            <p className="text-xs text-slate-400">
              No one owes anyone anything right now. All debts settled!
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {simplifiedDebts.map((debt, index) => {
              const payer = getRoommate(debt.from);
              const receiver = getRoommate(debt.to);
              const isPayerActive = activeUser?.id === debt.from;
              const isReceiverActive = activeUser?.id === debt.to;
              const isNeutral = !isPayerActive && !isReceiverActive;

              // WhatsApp poke URL
              const waUrl = generateWhatsAppNudgeUrl(
                payer?.phone,
                payer?.name || 'Bhayya',
                receiver?.name || 'Roommate',
                debt.amount,
                receiver?.upi_id
              );

              // Direct UPI intent link if receiver has configured a UPI ID
              const upiPayUrl = receiver?.upi_id
                ? `upi://pay?pa=${receiver.upi_id}&pn=${encodeURIComponent(
                    receiver.name
                  )}&am=${debt.amount.toFixed(2)}&cu=INR`
                : null;

              return (
                <div
                  key={`${debt.from}-${debt.to}-${index}`}
                  className={`p-4 rounded-3xl glass-panel border transition-all ${
                    isPayerActive
                      ? 'border-rose-500/40 bg-rose-500/5'
                      : isReceiverActive
                      ? 'border-emerald-500/40 bg-emerald-500/5'
                      : 'border-white/10 bg-slate-900/30'
                  }`}
                >
                  {/* Top: Who pays whom & role badge */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1.5 font-bold text-sm text-white flex-wrap">
                        <span className="text-base">{payer?.avatar}</span>
                        <span className="text-rose-400 font-extrabold">{payer?.name || 'Payer'}</span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <span className="text-base">{receiver?.avatar}</span>
                        <span className="text-emerald-400 font-extrabold">{receiver?.name || 'Receiver'}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-2.5">
                      {isPayerActive && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30 font-bold">
                          You Owe
                        </span>
                      )}
                      {isReceiverActive && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-bold">
                          Owes You
                        </span>
                      )}
                      {isNeutral && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-white/5 font-medium">
                          Roommate Due
                        </span>
                      )}

                      <div className="text-right">
                        <div className="text-base sm:text-lg font-black text-amber-400">
                          ₹{debt.amount.toFixed(0)}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Actions & Role-Gated Handshake */}
                  <div className="flex items-center gap-2 flex-wrap pt-2.5 border-t border-white/5">
                    {/* SCENARIO 1: CURRENT USER IS THE PAYER (THEY OWE THIS MONEY) */}
                    {isPayerActive && (
                      <>
                        {upiPayUrl && (
                          <a
                            href={upiPayUrl}
                            className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition-all shadow-md shadow-indigo-600/20 active:scale-95"
                            title="Open GPay / PhonePe directly"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            <span>Pay with UPI</span>
                          </a>
                        )}

                        <button
                          onClick={() => openSettleModal(debt, 'REQUEST')}
                          className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 py-2.5 px-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black transition-all shadow-md shadow-amber-500/20 active:scale-95"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>GPay Chesesa (Mark Paid)</span>
                        </button>
                      </>
                    )}

                    {/* SCENARIO 2: CURRENT USER IS THE RECEIVER (THEY ARE OWED THIS MONEY) */}
                    {isReceiverActive && (
                      <>
                        <button
                          onClick={() => openSettleModal(debt, 'DIRECT')}
                          className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 py-2.5 px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black transition-all shadow-md shadow-emerald-500/20 active:scale-95"
                          title="Directly mark debt as settled if roommate gave you cash or transferred"
                        >
                          <Check className="w-3.5 h-3.5 stroke-[3]" />
                          <span>Direct Settle (Received Cash)</span>
                        </button>

                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 border border-emerald-500/30 text-xs font-bold transition-all active:scale-95"
                          title="WhatsApp Nudge: Dabbulu ivvara babu message pampu!"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>Nudge on WhatsApp</span>
                        </a>
                      </>
                    )}

                    {/* SCENARIO 3: THIRD PARTY ROOMMATE (CANNOT INTERFERE OR SETTLE OTHERS' DEBT) */}
                    {isNeutral && (
                      <div className="w-full flex items-center justify-between text-[11px] text-slate-400 py-1.5 px-3 rounded-xl bg-slate-900/60 border border-white/5">
                        <span className="flex items-center gap-1.5 text-slate-400">
                          <Lock className="w-3.5 h-3.5 text-slate-500" />
                          <span>
                            Settlement can only be confirmed by {payer?.name} or {receiver?.name}
                          </span>
                        </span>
                        <span className="text-[10px] text-slate-500 font-mono">Protected</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Pending Approvals Section */}
      {pendingSettlements.length > 0 && (
        <div className="space-y-2 pt-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 animate-spin-slow" />
            <span>Waiting for Approvals ({pendingSettlements.length})</span>
          </h3>

          <div className="space-y-2">
            {pendingSettlements.map((s) => {
              const payer = getRoommate(s.payerId);
              const receiver = getRoommate(s.receiverId);
              const isReceiver = activeUser?.id === s.receiverId;

              return (
                <div
                  key={s.id}
                  className="p-3.5 rounded-2xl glass-card border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                >
                  <div>
                    <div className="font-bold text-white flex items-center gap-1.5 flex-wrap">
                      <span>{payer?.name}</span>
                      <span className="text-slate-400 font-normal">paid ₹{s.amount.toFixed(0)} to</span>
                      <span className="text-amber-300 font-bold">{receiver?.name}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      Status: Waiting for {receiver?.name} confirmation
                    </div>
                  </div>

                  {isReceiver ? (
                    <div className="flex items-center gap-2 w-full sm:w-auto">
                      <button
                        onClick={() => onRejectSettlement(s.id)}
                        className="flex-1 sm:flex-initial px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 font-bold border border-rose-500/30 active:scale-95 transition-all text-xs"
                      >
                        Reject
                      </button>
                      <button
                        onClick={() => handleQuickConfirm(s.id)}
                        className="flex-1 sm:flex-initial px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black shadow-md shadow-emerald-500/20 active:scale-95 transition-all text-xs"
                      >
                        Confirm ✓
                      </button>
                    </div>
                  ) : (
                    <span className="self-start sm:self-auto text-[10px] px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
                      ⏳ Pending
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Past Settlement History */}
      {pastSettlements.length > 0 && (
        <div className="space-y-2 pt-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Past Settlements History</span>
          </h3>

          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
            {pastSettlements.map((s) => {
              const payer = getRoommate(s.payerId);
              const receiver = getRoommate(s.receiverId);

              return (
                <div
                  key={s.id}
                  className="p-3 rounded-2xl glass-card border border-white/5 flex items-center justify-between gap-3 text-xs opacity-75"
                >
                  <div className="flex items-center gap-2">
                    {s.status === 'CONFIRMED' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    )}
                    <div>
                      <div className="font-semibold text-slate-200">
                        {payer?.name} paid ₹{s.amount.toFixed(0)} to {receiver?.name}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {new Date(s.createdAt).toLocaleDateString()}
                      </div>
                    </div>
                  </div>

                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                      s.status === 'CONFIRMED'
                        ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20'
                        : 'bg-rose-500/10 text-rose-300 border-rose-500/20'
                    }`}
                  >
                    {s.status === 'CONFIRMED' ? 'Settled ✓' : 'Rejected ✕'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Custom Pay / Settle Modal */}
      {customPayModal.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-sm rounded-3xl glass-panel border border-white/10 p-5 space-y-4 shadow-2xl">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-400" />
                <span>
                  {customPayModal.mode === 'REQUEST' ? 'Mark GPay / UPI Sent' : 'Direct Settle (Received Cash)'}
                </span>
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                {customPayModal.mode === 'REQUEST'
                  ? `Notify ${getRoommate(customPayModal.receiverId)?.name} that you sent ₹${settleAmount || '0'}. They will verify and confirm.`
                  : `Confirm that you received ₹${settleAmount || '0'} from ${getRoommate(customPayModal.payerId)?.name}. This immediately clears their debt.`}
              </p>
            </div>

            <form onSubmit={handleSettleSubmit} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
                  Settlement Amount (₹)
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={settleAmount}
                  onChange={(e) => setSettleAmount(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-amber-500/40 text-xl font-bold text-amber-300 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
                  Optional Note
                </label>
                <input
                  type="text"
                  placeholder="e.g. Sent via GPay / Cash ichha"
                  value={settleNote}
                  onChange={(e) => setSettleNote(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCustomPayModal({ ...customPayModal, isOpen: false })}
                  className="flex-1 py-2 px-3 rounded-xl bg-slate-800 text-xs font-semibold text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black shadow-md shadow-amber-500/20"
                >
                  {customPayModal.mode === 'REQUEST' ? 'Send Request 🚀' : 'Confirm Settle ✓'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
