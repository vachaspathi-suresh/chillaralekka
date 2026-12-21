import React from 'react';
import { Group, Roommate, Settlement } from '../types';
import { RoommateBalance, getMemberUnsettledStatus } from '../utils/debtCalculator';
import { Share2, Trash2, Phone, CreditCard, Lock } from 'lucide-react';
import { useFeedback } from './feedbackContext';

interface RoommatesViewProps {
  currentGroup: Group;
  roommates: Roommate[];
  currentUser: Roommate;
  isAdmin?: boolean;
  balances: Record<string, RoommateBalance>;
  settlements: Settlement[];
  onOpenInviteModal: () => void;
  onRemoveMember: (memberId: string, memberName: string) => void;
}

export const RoommatesView: React.FC<RoommatesViewProps> = ({
  currentGroup,
  roommates,
  currentUser,
  isAdmin: isAdminProp,
  balances,
  settlements,
  onOpenInviteModal,
  onRemoveMember,
}) => {
  const { toast } = useFeedback();
  const isAdmin = isAdminProp ?? Boolean(currentGroup?.created_by && currentGroup.created_by === currentUser?.id);

  return (
    <div className="max-w-3xl mx-auto px-4 py-3 space-y-4">
      {/* Top Banner with Flat Name and Invite CTA */}
      <div className="p-4 rounded-3xl glass-card border border-amber-500/30 bg-gradient-to-r from-amber-500/15 via-slate-900 to-amber-500/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-bold text-white uppercase tracking-wider">
              {currentGroup.name}
            </h3>
            {isAdmin && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
                You are Admin 👑
              </span>
            )}
          </div>
          <p className="text-xs text-slate-300 mt-0.5">
            Mothham {roommates.length} flatmates in this group. Invite more with your link!
          </p>
        </div>

        <button
          onClick={onOpenInviteModal}
          className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black transition-all shadow-md shadow-amber-500/20 active:scale-95 shrink-0"
        >
          <Share2 className="w-3.5 h-3.5" />
          <span>Invite Roommates</span>
        </button>
      </div>

      {/* Roommates Grid */}
      <div className="space-y-2">
        <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
          Flat Members ({roommates.length})
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {roommates.map((r) => {
            const isMemberAdmin = currentGroup.created_by === r.id || r.role === 'ADMIN';
            const isSelf = r.id === currentUser.id;
            const debtStatus = getMemberUnsettledStatus(r.id, balances, settlements);

            return (
              <div
                key={r.id}
                className={`p-4 rounded-3xl glass-card border transition-all space-y-3 relative group ${
                  isSelf ? 'border-amber-500/40 bg-amber-500/5' : 'border-white/5'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                    <span className="text-2xl sm:text-3xl p-1.5 sm:p-2 rounded-2xl bg-slate-800 border border-white/10 shadow-inner shrink-0">
                      {r.avatar}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h4 className="text-sm font-bold text-white flex items-center gap-1.5 truncate">
                        <span>{r.name}</span>
                        {isSelf && <span className="text-[10px] text-amber-400 font-bold">(You)</span>}
                      </h4>
                      <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-medium border border-white/5">
                          {r.nickname}
                        </span>
                        {isMemberAdmin && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
                            👑 Admin
                          </span>
                        )}

                        {/* Debt Status Badge */}
                        {debtStatus.hasPendingSettlements ? (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30 animate-pulse">
                            ⏳ Pending Approval
                          </span>
                        ) : debtStatus.netBalance < -0.5 ? (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 font-bold border border-rose-500/30">
                            Owes ₹{Math.abs(debtStatus.netBalance).toFixed(0)}
                          </span>
                        ) : debtStatus.netBalance > 0.5 ? (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                            Owed ₹{debtStatus.netBalance.toFixed(0)}
                          </span>
                        ) : (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-800 text-emerald-400 font-medium border border-emerald-500/20">
                            Dues Clear ✓
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Admin power: Remove member (LOCKED IF UNSETTLED) */}
                  {isAdmin && !isSelf && (
                    <>
                      {debtStatus.canLeave ? (
                        <button
                          onClick={() => onRemoveMember(r.id, r.name)}
                          className="opacity-70 hover:opacity-100 p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-all text-xs"
                          title="Remove from group (All dues clear)"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          onClick={() =>
                            toast.warning(
                              debtStatus.reason || 'Settle all dues first.',
                              `Cannot remove ${r.name}`
                            )
                          }
                          className="p-1.5 rounded-lg text-amber-400/80 hover:text-amber-300 hover:bg-amber-500/10 transition-all text-xs flex items-center gap-1"
                          title={`Cannot remove: ${debtStatus.reason}`}
                        >
                          <Lock className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </>
                  )}
                </div>

                {/* Details */}
                <div className="pt-2 border-t border-white/5 space-y-1.5 text-xs text-slate-400">
                  <div className="flex items-center gap-2">
                    <CreditCard className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="truncate">
                      UPI: <strong className="text-slate-200">{r.upi_id || 'Not added'}</strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Phone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>
                      WhatsApp: <strong className="text-slate-200">{r.phone || 'Not added'}</strong>
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
