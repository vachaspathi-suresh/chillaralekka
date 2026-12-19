import React, { useState } from 'react';
import { createGroup, joinGroupByInviteCode } from '../lib/supabase';
import { Group, Roommate } from '../types';
import { Home, UserPlus, Sparkles, ArrowRight, LogOut, AlertCircle } from 'lucide-react';
import { sanitizeText } from '../utils/security';

interface GroupOnboardingScreenProps {
  currentUser: Roommate;
  initialInviteCode?: string | null;
  existingGroups?: Group[];
  activeGroupId?: string;
  onCancel?: () => void;
  onGroupSelected: (group: Group, isPendingJoin?: boolean) => void;
  onSignOut: () => void;
}

export const GroupOnboardingScreen: React.FC<GroupOnboardingScreenProps> = ({
  currentUser,
  initialInviteCode,
  existingGroups = [],
  activeGroupId,
  onCancel,
  onGroupSelected,
  onSignOut,
}) => {
  const [mode, setMode] = useState<'CREATE' | 'JOIN'>(initialInviteCode ? 'JOIN' : 'CREATE');
  const [groupName, setGroupName] = useState('');
  const [inviteCode, setInviteCode] = useState(initialInviteCode || '');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = sanitizeText(groupName, 60);
    if (!cleanName) {
      setErrorMsg('Please enter a valid flat or group name.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    const { group, error } = await createGroup(cleanName, currentUser.id);
    setLoading(false);

    if (group) {
      onGroupSelected(group, false);
    } else {
      setErrorMsg(error || 'Failed to create group. Please try again.');
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = sanitizeText(inviteCode, 20).toUpperCase();
    if (!cleanCode) {
      setErrorMsg('Please enter a valid invite code.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);

    const res = await joinGroupByInviteCode(cleanCode, currentUser.id);
    setLoading(false);

    if (res.success && res.group) {
      onGroupSelected(res.group, res.isPending ?? true);
    } else {
      setErrorMsg(res.error || 'Failed to join group. Check code.');
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0F19] text-white flex items-center justify-center p-4 selection:bg-amber-500/30 selection:text-amber-200">
      <div className="w-full max-w-md rounded-3xl glass-panel border border-white/10 p-6 sm:p-8 shadow-2xl space-y-6">
        {/* Header with user avatar */}
        <div className="flex items-center justify-between border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <span className="text-3xl p-2 rounded-2xl bg-slate-900 border border-white/10">
              {currentUser.avatar}
            </span>
            <div>
              <div className="text-xs text-slate-400">Welcome,</div>
              <div className="text-sm font-bold text-white">{currentUser.name}</div>
            </div>
          </div>

          <button
            onClick={onSignOut}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-rose-400 border border-white/5 text-xs transition-colors"
            title="Sign Out"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>

        {/* Choice toggle */}
        <div className="text-center space-y-2">
          <h2 className="text-lg font-black text-white">Join or Create Your Flat</h2>
          <p className="text-xs text-slate-400">
            ChillaraLekka keeps your flatmates' bills organized in one private group.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-900 border border-white/10">
          <button
            type="button"
            onClick={() => {
              setMode('CREATE');
              setErrorMsg(null);
            }}
            className={`py-2 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 ${
              mode === 'CREATE' ? 'bg-amber-500 text-slate-950 shadow-md font-black' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Home className="w-3.5 h-3.5" />
            <span>Create Flat</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('JOIN');
              setErrorMsg(null);
            }}
            className={`py-2 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 ${
              mode === 'JOIN' ? 'bg-amber-500 text-slate-950 shadow-md font-black' : 'text-slate-400 hover:text-white'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Join with Code</span>
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Form */}
        {mode === 'CREATE' ? (
          <form onSubmit={handleCreate} className="space-y-4">
            <div>
              <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1.5">
                Flat / Household Name *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Flat 402, Gachibowli Bachelors, Sri Ram Nilayam"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-white/10 text-xs text-white focus:outline-none focus:border-amber-400"
              />
              <p className="text-[10px] text-slate-500 mt-1">
                You will be the 👑 Admin of this flat and can invite your flatmates.
              </p>
            </div>

            <button
              type="submit"
              disabled={loading || !groupName.trim()}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 disabled:opacity-50 text-slate-950 text-xs font-black shadow-lg shadow-amber-500/20 active:scale-95 transition-all flex items-center justify-center gap-2"
            >
              <Sparkles className="w-4 h-4" />
              <span>{loading ? 'Creating Flat...' : 'Create Flat & Get Invite Link'}</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleJoin} className="space-y-4">
            <div>
              <label className="block text-[11px] font-bold text-slate-400 uppercase mb-1.5">
                Enter Invite Code *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. FLAT-4029"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-white/10 text-sm font-mono tracking-wider text-amber-300 uppercase focus:outline-none focus:border-amber-400"
              />
              <p className="text-[10px] text-slate-500 mt-1">
                Ask your flat admin for the 6-character code or link from their app.
              </p>
            </div>

            <button
              type="submit"
              disabled={loading || !inviteCode.trim()}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 disabled:opacity-50 text-slate-950 text-xs font-black shadow-lg shadow-amber-500/20 active:scale-95 transition-all flex items-center justify-center gap-2"
            >
              <ArrowRight className="w-4 h-4" />
              <span>{loading ? 'Joining Flat...' : 'Join Flat'}</span>
            </button>
          </form>
        )}

        {existingGroups.length > 0 && (
          <div className="pt-4 border-t border-white/10 space-y-3">
            <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
              Your Existing Flats
            </div>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {existingGroups.map((g) => {
                const isActive = g.id === activeGroupId;
                return (
                  <button
                    key={g.id}
                    onClick={() => onGroupSelected(g, false)}
                    className={`w-full p-3 rounded-2xl border text-left flex items-center justify-between transition-all ${
                      isActive
                        ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                        : 'bg-slate-900 hover:bg-slate-800/80 border-white/5 text-slate-300'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-base shrink-0">🏠</span>
                      <div className="truncate">
                        <div className="text-xs font-bold text-white truncate">{g.name}</div>
                        <div className="text-[10px] text-slate-400 font-mono">Code: {g.invite_code}</div>
                      </div>
                    </div>
                    {isActive ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 shrink-0">
                        Current
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400 shrink-0">Switch →</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="w-full py-2.5 text-xs text-slate-400 hover:text-white transition-colors text-center"
          >
            ← Back to Flat
          </button>
        )}
      </div>
    </div>
  );
};
