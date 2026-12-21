import React, { useState } from 'react';
import { Group, Roommate, Settlement, SimplifiedDebt } from '../types';
import { getSupabaseClient, updateProfile } from '../lib/supabase';
import { RoommateBalance, getMemberUnsettledStatus, isLedgerFullySettled } from '../utils/debtCalculator';
import { sanitizeText, sanitizeUpiId, sanitizePhone } from '../utils/security';
import { formatINR } from '../utils/format';
import { User, Shield, Trash2, LogOut, X, Sparkles, Check, Share2, Plus, Lock, RotateCcw, Crown, KeyRound } from 'lucide-react';
import { useFeedback } from './feedbackContext';
import { useEscapeKey } from '../hooks/useEscapeKey';
import { NotificationSettingsSection } from './NotificationSettingsSection';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: Roommate;
  currentUserEmail?: string;
  currentGroup: Group;
  isAdmin?: boolean;
  members: Roommate[];
  balances: Record<string, RoommateBalance>;
  settlements: Settlement[];
  simplifiedDebts: SimplifiedDebt[];
  totalExpensesCount: number;
  onUpdateCurrentUser: (updated: Roommate) => void;
  onRefreshGroupMembers: () => void;
  onOpenInviteModal: () => void;
  onSignOut: () => void;
  onOpenCreateOrJoinGroup: () => void;
  onRemoveMember: (memberId: string, memberName: string) => void;
  onLeaveGroup: () => void;
  onResetLedger: () => Promise<void>;
  onConsolidateLedger: () => Promise<void>;
  onTransferAdmin: (newAdminUserId: string) => Promise<void>;
  onDeleteFlat: () => Promise<void>;
  onDeleteAccount: () => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  currentUserEmail,
  currentGroup,
  isAdmin: isAdminProp,
  members,
  balances,
  settlements,
  simplifiedDebts,
  totalExpensesCount,
  onUpdateCurrentUser,
  onOpenInviteModal,
  onSignOut,
  onOpenCreateOrJoinGroup,
  onRemoveMember,
  onLeaveGroup,
  onResetLedger,
  onConsolidateLedger,
  onTransferAdmin,
  onDeleteFlat,
  onDeleteAccount,
}) => {
  const { toast, confirmDialog } = useFeedback();
  const [activeTab, setActiveTab] = useState<'PROFILE' | 'FLAT'>('PROFILE');

  // Profile form state
  const [name, setName] = useState(currentUser.name);
  const [nickname, setNickname] = useState(currentUser.nickname);
  const [upiId, setUpiId] = useState(currentUser.upi_id || '');
  const [phone, setPhone] = useState(currentUser.phone || '');
  const [avatar, setAvatar] = useState(currentUser.avatar);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [isConsolidating, setIsConsolidating] = useState(false);
  const [selectedNewAdmin, setSelectedNewAdmin] = useState('');
  const [isTransferring, setIsTransferring] = useState(false);
  const [isDeletingFlat, setIsDeletingFlat] = useState(false);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  useEscapeKey(isOpen, onClose);

  if (!isOpen) return null;

  const avatars = ['😎', '👑', '🪙', '🍗', '☕', '🧠', '🦁', '🚀', '🔥', '🕶️', '🥳'];
  const isAdmin = isAdminProp ?? currentGroup.created_by === currentUser.id;
  const currentUserDebtStatus = getMemberUnsettledStatus(currentUser.id, balances, settlements);
  const fullySettled = isLedgerFullySettled(balances, settlements);
  const otherApprovedMembers = members.filter((m) => m.id !== currentUser.id);
  const isMultiMemberAdmin = isAdmin && otherApprovedMembers.length > 0;
  const effectiveNewAdminId =
    selectedNewAdmin && otherApprovedMembers.some((m) => m.id === selectedNewAdmin)
      ? selectedNewAdmin
      : otherApprovedMembers[0]?.id || '';

  const handleResetLedgerClick = async () => {
    if (!fullySettled) {
      toast.warning('All balances must be settled (₹0 dues) before resetting the ledger.');
      return;
    }
    const ok = await confirmDialog({
      title: `Clean Slate "${currentGroup.name}"?`,
      message: `This will permanently delete all ${totalExpensesCount} past bills and ${settlements.length} settlements.\nEveryone's balance will start fresh at ₹0.\n\nThis action cannot be undone.`,
      confirmLabel: 'Reset to ₹0',
      tone: 'danger',
    });
    if (!ok) return;

    setIsResetting(true);
    try {
      await onResetLedger();
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Failed to reset ledger.');
    } finally {
      setIsResetting(false);
    }
  };

  const handleConsolidateClick = async () => {
    if (totalExpensesCount === 0) {
      toast.info('There are no expenses to consolidate.');
      return;
    }

    const debtSummary =
      simplifiedDebts.length > 0
        ? simplifiedDebts
            .map((d) => {
              const debtor = members.find((m) => m.id === d.from);
              const creditor = members.find((m) => m.id === d.to);
              return `• ${debtor?.name || 'Someone'} owes ${creditor?.name || 'Someone'}: ₹${d.amount.toFixed(0)}`;
            })
            .join('\n')
        : '• All dues are currently ₹0 (Clean Slate)';

    const ok = await confirmDialog({
      title: `Consolidate "${currentGroup.name}"?`,
      message: `This will archive/delete all ${totalExpensesCount} old bills and ${settlements.length} settlements, and create opening balance carry-forward entries so everyone's net balance stays identical:\n\n${debtSummary}`,
      confirmLabel: 'Consolidate Ledger',
      tone: 'amber',
    });
    if (!ok) return;

    setIsConsolidating(true);
    try {
      await onConsolidateLedger();
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Failed to consolidate ledger.');
    } finally {
      setIsConsolidating(false);
    }
  };

  const handleTransferAdminClick = async () => {
    const targetMember = otherApprovedMembers.find((m) => m.id === effectiveNewAdminId);
    if (!targetMember) {
      toast.warning('Select a flatmate to transfer admin rights to.');
      return;
    }

    const ok = await confirmDialog({
      title: 'Transfer Flat Admin Rights?',
      message: `Make ${targetMember.name} the new Admin of "${currentGroup.name}"?\n\nYou will become a regular Member and lose admin controls (member approvals, ledger reset, and deleting the flat).`,
      confirmLabel: `Make ${targetMember.name} Admin`,
      tone: 'amber',
    });
    if (!ok) return;

    setIsTransferring(true);
    try {
      await onTransferAdmin(targetMember.id);
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Failed to transfer admin rights.');
    } finally {
      setIsTransferring(false);
    }
  };

  const handleDeleteFlatClick = async () => {
    if (!fullySettled) {
      toast.warning('All balances must be settled (₹0 dues) and no pending settlements can exist before deleting the flat.');
      return;
    }

    const ok = await confirmDialog({
      title: `Delete "${currentGroup.name}"?`,
      message: `This permanently deletes this flat, all ${members.length} memberships, ${totalExpensesCount} bills, and ${settlements.length} settlements.\n\nThis action cannot be undone.`,
      confirmLabel: 'Delete Flat Permanently',
      tone: 'danger',
      requireTypedText: currentGroup.name,
    });
    if (!ok) return;

    setIsDeletingFlat(true);
    try {
      await onDeleteFlat();
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete flat.');
    } finally {
      setIsDeletingFlat(false);
    }
  };

  const handleDeleteAccountClick = async () => {
    if (isMultiMemberAdmin) {
      toast.warning(`Transfer admin rights in "${currentGroup.name}" to another flatmate before deleting your account.`);
      return;
    }
    if (!currentUserDebtStatus.canLeave) {
      toast.warning(currentUserDebtStatus.reason || 'Settle all dues before deleting your account.');
      return;
    }

    const ok = await confirmDialog({
      title: 'Delete Your Account Permanently?',
      message: 'This permanently deletes your ChillaraLekka login and profile. The server will also verify you have ₹0 dues, no pending payments, and are not admin of any multi-member flat.\n\nThis cannot be undone.',
      confirmLabel: 'Delete My Account',
      tone: 'danger',
      requireTypedText: 'DELETE',
    });
    if (!ok) return;

    setIsDeletingAccount(true);
    try {
      await onDeleteAccount();
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete account.');
    } finally {
      setIsDeletingAccount(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const updated = {
      ...currentUser,
      name: sanitizeText(name, 50) || currentUser.name,
      nickname: sanitizeText(nickname, 30) || 'Roomie',
      avatar,
      upi_id: sanitizeUpiId(upiId),
      phone: sanitizePhone(phone),
    };

    const ok = await updateProfile(currentUser.id, updated);
    setSaving(false);
    if (ok) {
      onUpdateCurrentUser(updated);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 2000);
    }
  };

  const handleChangePassword = async () => {
    if (!currentPassword) {
      toast.warning('Please enter your current password.');
      return;
    }
    if (newPassword.length < 6) {
      toast.warning('New password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      toast.warning('New passwords do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      toast.warning('Choose a new password different from your current one.');
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase || !currentUserEmail) {
      toast.error('Unable to verify your account email right now.');
      return;
    }

    setChangingPassword(true);
    try {
      const { error: verifyErr } = await supabase.auth.signInWithPassword({
        email: currentUserEmail,
        password: currentPassword,
      });
      if (verifyErr) {
        toast.error('Current password is incorrect.');
        return;
      }

      const { error: updateErr } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (updateErr) {
        toast.error(updateErr.message || 'Could not update password.');
        return;
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setShowChangePassword(false);
      toast.success('Password updated successfully!');
    } catch (err: any) {
      toast.error(err.message || 'Failed to change password.');
    } finally {
      setChangingPassword(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md overflow-y-auto animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Settings and Profile"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl glass-panel border border-white/10 p-5 sm:p-6 space-y-5 shadow-2xl my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-bold text-white">Settings & Profile</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings modal"
            className="p-1 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab switch */}
        <div className="flex p-1 rounded-2xl bg-slate-900 border border-white/10 text-xs font-bold">
          <button
            type="button"
            onClick={() => setActiveTab('PROFILE')}
            className={`flex-1 py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 ${
              activeTab === 'PROFILE' ? 'bg-amber-500 text-slate-950 font-black shadow-md' : 'text-slate-400 hover:text-white'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span>My Profile</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('FLAT')}
            className={`flex-1 py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 ${
              activeTab === 'FLAT' ? 'bg-amber-500 text-slate-950 font-black shadow-md' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            <span>Flat Management</span>
          </button>
        </div>

        {/* Tab 1: Profile */}
        {activeTab === 'PROFILE' && (
          <form onSubmit={handleSaveProfile} className="space-y-3.5">
            {/* Avatar Picker */}
            <div>
              <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
                Avatar Emoji
              </label>
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
                {avatars.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setAvatar(em)}
                    className={`text-xl p-1.5 rounded-xl border transition-all ${
                      avatar === em ? 'bg-amber-500/20 border-amber-500 scale-110' : 'border-transparent hover:bg-white/5'
                    }`}
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>

            {/* Name */}
            <div>
              <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
                Your Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
              />
            </div>

            {/* Nickname */}
            <div>
              <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
                Roommate Nickname
              </label>
              <input
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
              />
            </div>

            {/* UPI ID */}
            <div>
              <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
                GPay / PhonePe UPI ID (for direct settle link)
              </label>
              <input
                type="text"
                placeholder="e.g. name@okaxis"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
              />
            </div>

            {/* Phone */}
            <div>
              <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1">
                WhatsApp Phone
              </label>
              <input
                type="tel"
                placeholder="e.g. 9848012345"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
              />
            </div>

            <div className="pt-2 flex items-center gap-2">
              <button
                type="submit"
                disabled={saving}
                className="flex-1 py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black shadow-md shadow-amber-500/20 flex items-center justify-center gap-1.5 transition-all"
              >
                {savedSuccess ? <Check className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>{savedSuccess ? 'Profile Saved!' : saving ? 'Saving...' : 'Save Profile Changes'}</span>
              </button>
            </div>

            {/* Security: Change Password */}
            <div className="pt-3 mt-2 border-t border-white/10 space-y-2.5">
              <button
                type="button"
                onClick={() => setShowChangePassword((prev) => !prev)}
                className="w-full py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/10 text-xs text-slate-200 font-bold flex items-center justify-between transition-all"
              >
                <span className="flex items-center gap-2">
                  <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                  <span>Change Password</span>
                </span>
                <span className="text-[10px] text-slate-400">
                  {showChangePassword ? 'Hide' : 'Update'}
                </span>
              </button>

              {showChangePassword && (
                <div className="p-3.5 rounded-2xl bg-slate-900/80 border border-white/10 space-y-2.5">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                      Current Password
                    </label>
                    <input
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Enter current password"
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                      New Password
                    </label>
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">
                      Confirm New Password
                    </label>
                    <input
                      type="password"
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      placeholder="Re-enter new password"
                      className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={changingPassword}
                    onClick={handleChangePassword}
                    className="w-full py-2 px-3 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-all disabled:opacity-50"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>{changingPassword ? 'Updating Password...' : 'Save New Password'}</span>
                  </button>
                </div>
              )}
            </div>

            {/* Push Notifications */}
            <NotificationSettingsSection userId={currentUser.id} />

            {/* Danger Zone: Delete Account */}
            <div className="pt-3 mt-2 border-t border-white/10 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-rose-400">
                Danger Zone
              </div>
              {isMultiMemberAdmin ? (
                <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-start gap-2 text-[11px] text-amber-200">
                  <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                  <span>Transfer Admin rights in Flat Management before deleting your account.</span>
                </div>
              ) : !currentUserDebtStatus.canLeave ? (
                <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-start gap-2 text-[11px] text-amber-200">
                  <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                  <span>{currentUserDebtStatus.reason}</span>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isDeletingAccount}
                  onClick={handleDeleteAccountClick}
                  className="w-full py-2.5 px-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-all disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{isDeletingAccount ? 'Deleting Account...' : 'Delete My Account'}</span>
                </button>
              )}
            </div>
          </form>
        )}

        {/* Tab 2: Flat Management */}
        {activeTab === 'FLAT' && (
          <div className="space-y-4">
            {/* Flat Info Card */}
            <div className="p-3.5 rounded-2xl bg-slate-900 border border-white/10 space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[10px] text-slate-400 uppercase font-bold">Current Flat</div>
                  <div className="text-sm font-bold text-white">{currentGroup.name}</div>
                </div>
                {isAdmin ? (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold border border-amber-500/30">
                    👑 You are Admin
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 text-[10px] font-medium border border-white/5">
                    Member
                  </span>
                )}
              </div>

              <div className="pt-1 flex items-center justify-between border-t border-white/5 text-xs">
                <span className="text-slate-400">Invite Code: <strong className="text-amber-300 font-mono">{currentGroup.invite_code}</strong></span>
                <button
                  type="button"
                  onClick={onOpenInviteModal}
                  className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 font-bold flex items-center gap-1 text-[11px]"
                >
                  <Share2 className="w-3 h-3" />
                  <span>Invite Link</span>
                </button>
              </div>
            </div>

            {/* Flat Members List */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Flat Members ({members.length})
              </div>

              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {members.map((m) => {
                  const isMemberAdmin = currentGroup.created_by === m.id || m.role === 'ADMIN';
                  const isSelf = m.id === currentUser.id;
                  const mDebtStatus = getMemberUnsettledStatus(m.id, balances, settlements);

                  return (
                    <div
                      key={m.id}
                      className="p-2.5 rounded-xl bg-slate-900/60 border border-white/5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span className="text-base">{m.avatar}</span>
                        <div className="truncate">
                          <div className="font-semibold text-white truncate flex items-center gap-1">
                            <span>{m.name}</span>
                            {isSelf && <span className="text-[10px] text-amber-400">(You)</span>}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {mDebtStatus.hasPendingSettlements ? (
                              <span className="text-amber-300 font-medium">⏳ Pending Approval</span>
                            ) : mDebtStatus.netBalance < -0.5 ? (
                              <span className="text-rose-400 font-medium">Owes {formatINR(Math.abs(mDebtStatus.netBalance))}</span>
                            ) : mDebtStatus.netBalance > 0.5 ? (
                              <span className="text-emerald-400 font-medium">Owed {formatINR(mDebtStatus.netBalance)}</span>
                            ) : (
                              <span className="text-slate-500">Dues Clear ✓</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isMemberAdmin ? (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                            Admin 👑
                          </span>
                        ) : isAdmin && !isSelf ? (
                          <>
                            {mDebtStatus.canLeave ? (
                              <button
                                type="button"
                                onClick={() => onRemoveMember(m.id, m.name)}
                                className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-500/20 transition-all text-xs"
                                title="Remove member from flat (Dues are settled)"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  toast.warning(mDebtStatus.reason || 'Settle all dues first.', `Cannot remove ${m.name}`)
                                }
                                className="p-1 rounded text-amber-400/80 hover:text-amber-300 hover:bg-amber-500/10 transition-all text-xs"
                                title={`Cannot remove: ${mDebtStatus.reason}`}
                              >
                                <Lock className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Flat Ledger Maintenance & Archiving (Admin Only) */}
            {isAdmin && (
              <div className="pt-3 border-t border-white/10 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    <span>Flat Ledger Maintenance & Archiving</span>
                  </div>
                  <span className="text-[10px] text-slate-400 font-mono">
                    {totalExpensesCount} bills · {settlements.length} settlements
                  </span>
                </div>

                <div className="space-y-2.5">
                  {/* Option 1: Reset Ledger & Clean Slate */}
                  <div className="p-3 rounded-2xl bg-slate-900/80 border border-white/5 space-y-2">
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-white flex items-center gap-1.5">
                        <span>🧹 Reset Ledger & Clean Slate</span>
                        {fullySettled && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30">
                            Ready
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">
                        Permanently clears all past bills & settlements so everyone starts fresh at ₹0. Only allowed when all flat dues are 100% settled.
                      </p>
                    </div>

                    {fullySettled ? (
                      <button
                        type="button"
                        onClick={handleResetLedgerClick}
                        disabled={isResetting}
                        className="w-full py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-95 disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{isResetting ? 'Resetting Flat...' : 'Clean Slate (Reset to ₹0)'}</span>
                      </button>
                    ) : (
                      <div className="p-2 rounded-xl bg-slate-850 border border-white/5 flex items-center gap-2 text-[11px] text-slate-400">
                        <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <span>Dues must be 100% settled before Clean Slate (or use Consolidate below).</span>
                      </div>
                    )}
                  </div>

                  {/* Option 2: Consolidate & Carry Forward */}
                  <div className="p-3 rounded-2xl bg-slate-900/80 border border-white/5 space-y-2">
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-white flex items-center gap-1.5">
                        <span>📦 Consolidate & Carry Forward</span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">
                        Archives all past records and compresses remaining debts into single opening balance entries. Saves database space while keeping who owes what 100% intact.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleConsolidateClick}
                      disabled={isConsolidating || totalExpensesCount === 0}
                      className="w-full py-2 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{isConsolidating ? 'Consolidating History...' : 'Consolidate & Carry Forward'}</span>
                    </button>
                  </div>

                  {/* Option 3: Transfer Admin Rights */}
                  {otherApprovedMembers.length > 0 && (
                    <div className="p-3 rounded-2xl bg-slate-900/80 border border-white/5 space-y-2">
                      <div className="space-y-0.5">
                        <div className="text-xs font-bold text-white flex items-center gap-1.5">
                          <Crown className="w-3.5 h-3.5 text-amber-400" />
                          <span>Transfer Admin Rights</span>
                        </div>
                        <p className="text-[11px] text-slate-400 leading-snug">
                          Hand off flat admin control to another approved flatmate before leaving or deleting your account.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value={effectiveNewAdminId}
                          onChange={(e) => setSelectedNewAdmin(e.target.value)}
                          className="flex-1 min-w-0 px-2.5 py-2 rounded-xl bg-slate-950 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
                        >
                          {otherApprovedMembers.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.avatar} {m.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={handleTransferAdminClick}
                          disabled={isTransferring || !effectiveNewAdminId}
                          className="px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-bold shrink-0 transition-all active:scale-95 disabled:opacity-40"
                        >
                          {isTransferring ? 'Transferring...' : 'Transfer'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Option 4: Delete Flat Permanently */}
                  <div className="p-3 rounded-2xl bg-rose-500/5 border border-rose-500/20 space-y-2">
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete This Flat</span>
                      </div>
                      <p className="text-[11px] text-slate-400 leading-snug">
                        Permanently removes this flat and all history. Allowed only when every flatmate is settled at ₹0.
                      </p>
                    </div>
                    {fullySettled ? (
                      <button
                        type="button"
                        onClick={handleDeleteFlatClick}
                        disabled={isDeletingFlat}
                        className="w-full py-2 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-95 disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{isDeletingFlat ? 'Deleting Flat...' : 'Delete Flat Permanently'}</span>
                      </button>
                    ) : (
                      <div className="p-2 rounded-xl bg-slate-900/70 border border-white/5 flex items-center gap-2 text-[11px] text-slate-400">
                        <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        <span>Settle all dues to ₹0 and clear pending approvals before deleting.</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Exit Flat / Dues Protection */}
            {!isAdmin && (
              <div className="pt-1">
                {currentUserDebtStatus.canLeave ? (
                  <button
                    type="button"
                    onClick={onLeaveGroup}
                    className="w-full py-2.5 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-all"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Exit This Flat (All Dues Clear)</span>
                  </button>
                ) : (
                  <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20 space-y-1 text-xs">
                    <div className="font-bold text-amber-300 flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5" />
                      <span>Cannot Exit Flat Yet</span>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      {currentUserDebtStatus.reason}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Switch / Join Another Flat */}
            <button
              type="button"
              onClick={onOpenCreateOrJoinGroup}
              className="w-full py-2 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/10 text-xs text-slate-300 font-semibold flex items-center justify-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5 text-amber-400" />
              <span>Switch or Join Another Flat</span>
            </button>
          </div>
        )}

        {/* Sign Out */}
        <div className="pt-2 border-t border-white/10">
          <button
            type="button"
            onClick={onSignOut}
            className="w-full py-2 px-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/20 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out of ChillaraLekka</span>
          </button>
        </div>
      </div>
    </div>
  );
};
