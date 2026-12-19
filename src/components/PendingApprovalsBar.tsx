import React from 'react';
import { Settlement, Roommate } from '../types';
import { Check, X, Clock, AlertCircle } from 'lucide-react';
import confetti from 'canvas-confetti';

interface PendingApprovalsBarProps {
  pendingSettlements: Settlement[];
  roommates: Roommate[];
  activeUser: Roommate | null;
  isAdmin?: boolean;
  pendingMembers?: Roommate[];
  onConfirmSettlement: (settlementId: string) => void;
  onRejectSettlement: (settlementId: string) => void;
  onApproveMember?: (userId: string) => void;
  onRejectMember?: (userId: string) => void;
}

export const PendingApprovalsBar: React.FC<PendingApprovalsBarProps> = ({
  pendingSettlements,
  roommates,
  activeUser,
  isAdmin = false,
  pendingMembers = [],
  onConfirmSettlement,
  onRejectSettlement,
  onApproveMember,
  onRejectMember,
}) => {
  const getRoommate = (id: string) => roommates.find((r) => r.id === id);

  const hasJoinRequests = isAdmin && pendingMembers.length > 0;

  if (!activeUser) return null;

  // Filter pending settlements relevant to active user (as receiver or payer)
  const toConfirm = pendingSettlements.filter((s) => s.receiverId === activeUser.id);
  const waitingForOthers = pendingSettlements.filter((s) => s.payerId === activeUser.id);

  if (!hasJoinRequests && toConfirm.length === 0 && waitingForOthers.length === 0) return null;

  const handleConfirmWithConfetti = (id: string) => {
    // Fire festive celebration confetti!
    confetti({
      particleCount: 80,
      spread: 70,
      origin: { y: 0.7 },
      colors: ['#F59E0B', '#10B981', '#3B82F6', '#EC4899'],
    });
    onConfirmSettlement(id);
  };

  return (
    <div className="px-4 py-2 max-w-3xl mx-auto space-y-2">
      {/* 1. Flatmate Join Requests (Only visible to Admin) */}
      {hasJoinRequests &&
        pendingMembers.map((m) => (
          <div
            key={m.id}
            className="p-3.5 rounded-2xl bg-gradient-to-r from-blue-500/20 via-indigo-500/15 to-purple-500/20 border border-blue-500/40 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-pulse-slow"
          >
            <div className="flex items-start gap-3">
              <span className="text-2xl p-1 bg-blue-500/20 rounded-xl border border-blue-500/30">
                {m.avatar || '👋'}
              </span>
              <div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-bold text-blue-300">
                    New Flatmate Join Request!
                  </span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-blue-500/20 text-blue-200 font-mono">
                    Admin Approval Needed
                  </span>
                </div>
                <p className="text-xs text-slate-200 mt-0.5">
                  <span className="font-bold text-white">{m.name}</span> ({m.nickname || 'Roomie'}) joined with your flat's invite code and wants to access this ledger.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                onClick={() => onRejectMember && onRejectMember(m.id)}
                className="flex-1 sm:flex-initial flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/30 text-rose-300 text-xs font-bold transition-all active:scale-95"
                title="Reject request to join flat"
              >
                <X className="w-3.5 h-3.5" />
                <span>Decline</span>
              </button>

              <button
                onClick={() => {
                  confetti({
                    particleCount: 70,
                    spread: 60,
                    origin: { y: 0.7 },
                    colors: ['#3B82F6', '#10B981', '#F59E0B'],
                  });
                  onApproveMember && onApproveMember(m.id);
                }}
                className="flex-1 sm:flex-initial flex items-center justify-center gap-1 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black transition-all shadow-md shadow-emerald-500/20 active:scale-95"
                title="Approve roommate to join flat"
              >
                <Check className="w-3.5 h-3.5 stroke-[3]" />
                <span>Approve Roomie ✓</span>
              </button>
            </div>
          </div>
        ))}
      {/* Approvals you need to give */}
      {toConfirm.map((s) => {
        const payer = getRoommate(s.payerId);
        return (
          <div
            key={s.id}
            className="p-3.5 rounded-2xl bg-gradient-to-r from-amber-500/20 via-orange-500/15 to-yellow-500/20 border border-amber-500/40 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-pulse-slow"
          >
            <div className="flex items-start gap-3">
              <span className="text-2xl p-1 bg-amber-500/20 rounded-xl border border-amber-500/30">
                🔔
              </span>
              <div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-bold text-amber-300">
                    Payment Approval Request!
                  </span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-200 font-mono">
                    ₹{s.amount.toFixed(0)}
                  </span>
                </div>
                <p className="text-xs text-slate-200 mt-0.5">
                  <span className="font-bold text-white">{payer?.name || 'Flatmate'}</span>{' '}
                  marked ₹{s.amount.toFixed(0)} as paid. Did you receive this amount?
                </p>
                {s.note && (
                  <p className="text-[10px] text-slate-400 italic mt-0.5">Note: "{s.note}"</p>
                )}
              </div>
            </div>

            {/* Handshake buttons */}
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                onClick={() => onRejectSettlement(s.id)}
                className="flex-1 sm:flex-initial flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/30 text-rose-300 text-xs font-bold transition-all active:scale-95"
                title="Reject if payment was not received"
              >
                <X className="w-3.5 h-3.5" />
                <span>Raledhu (No)</span>
              </button>

              <button
                onClick={() => handleConfirmWithConfetti(s.id)}
                className="flex-1 sm:flex-initial flex items-center justify-center gap-1 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black transition-all shadow-md shadow-emerald-500/20 active:scale-95"
                title="Confirm receipt of payment"
              >
                <Check className="w-3.5 h-3.5 stroke-[3]" />
                <span>Avunu, Vachhayi ✓</span>
              </button>
            </div>
          </div>
        );
      })}

      {/* Settlements you sent that are waiting for flatmate's confirmation */}
      {waitingForOthers.map((s) => {
        const receiver = getRoommate(s.receiverId);
        return (
          <div
            key={s.id}
            className="p-3 rounded-2xl glass-card border border-white/10 flex items-center justify-between gap-3 text-xs"
          >
            <div className="flex items-center gap-2 text-slate-300">
              <Clock className="w-4 h-4 text-amber-400 animate-spin-slow" />
              <span>
                You marked <strong className="text-white">₹{s.amount.toFixed(0)}</strong> paid to{' '}
                <strong className="text-amber-300">{receiver?.name || 'Receiver'}</strong>. Waiting for their confirmation...
              </span>
            </div>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 font-semibold border border-white/5">
              Pending
            </span>
          </div>
        );
      })}
    </div>
  );
};
