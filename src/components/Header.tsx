import React from 'react';
import { Group, Roommate } from '../types';
import { Settings, Share2, ChevronDown } from 'lucide-react';

interface HeaderProps {
  currentUser: Roommate;
  currentGroup: Group;
  isAdmin?: boolean;
  onOpenSettings: () => void;
  onOpenInvite: () => void;
  onSwitchGroup: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  currentGroup,
  isAdmin: isAdminProp,
  onOpenSettings,
  onOpenInvite,
  onSwitchGroup,
}) => {
  const isAdmin = isAdminProp ?? Boolean(currentGroup?.created_by && currentGroup.created_by === currentUser?.id);

  return (
    <header className="sticky top-0 z-40 w-full glass-panel border-b border-white/10 px-3 py-2.5 sm:px-4 sm:py-3">
      <div className="max-w-3xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
        {/* Brand & Group Selector */}
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-tr from-amber-500 via-amber-400 to-yellow-300 flex items-center justify-center shadow-md shadow-amber-500/20 text-slate-950 font-black text-base sm:text-lg shrink-0">
            🪙
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="text-sm sm:text-base font-black tracking-tight text-white leading-tight">
                ChillaraLekka
              </h1>
              {isAdmin && (
                <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30 shrink-0">
                  👑
                </span>
              )}
            </div>

            {/* Clickable Flat Switcher Pill */}
            <button
              onClick={onSwitchGroup}
              className="text-[11px] text-amber-300/90 font-semibold flex items-center gap-1 hover:text-amber-200 transition-colors truncate mt-0.5 max-w-[140px] sm:max-w-[220px]"
              title="Click to switch or view flats"
            >
              <span className="truncate">{currentGroup.name}</span>
              <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
            </button>
          </div>
        </div>

        {/* Right Actions: Invite Button + Profile Button */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Invite Flatmates Button */}
          <button
            onClick={onOpenInvite}
            className="flex items-center justify-center gap-1.5 p-2 sm:px-3 sm:py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-bold transition-all shadow-sm active:scale-95"
            title="Invite Flatmates with link"
            aria-label="Invite Flatmates"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Invite</span>
          </button>

          {/* User Profile / Settings Button */}
          <button
            onClick={onOpenSettings}
            className="flex items-center gap-1.5 p-1.5 sm:px-2.5 sm:py-1.5 rounded-xl bg-slate-800/80 hover:bg-slate-750 border border-white/10 text-xs font-semibold text-slate-200 transition-all shadow-sm active:scale-95"
            title="Profile & Settings"
            aria-label="Open profile and settings"
          >
            <span className="text-sm sm:text-base">{currentUser.avatar || '😎'}</span>
            <span className="font-bold text-white hidden sm:block truncate max-w-[80px]">
              {currentUser.name}
            </span>
            <Settings className="w-3.5 h-3.5 text-slate-400" />
          </button>
        </div>
      </div>
    </header>
  );
};
