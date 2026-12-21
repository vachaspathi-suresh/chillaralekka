import React, { useMemo } from 'react';
import { Roommate } from '../types';
import { RoommateBalance } from '../utils/debtCalculator';
import { TELUGU_MEME_QUOTES } from '../data/memes';
import { TrendingDown, TrendingUp, CheckCircle2, ArrowRight } from 'lucide-react';

interface HeroDuesBannerProps {
  activeUser: Roommate | null;
  balance: RoommateBalance | undefined;
  onGoToSettle: () => void;
  onAddExpense: () => void;
}

export const HeroDuesBanner: React.FC<HeroDuesBannerProps> = ({
  activeUser,
  balance,
  onGoToSettle,
  onAddExpense,
}) => {
  const net = balance?.netBalance || 0;

  // Deterministically pick meme quote based on user & balance (pure during render)
  const memeQuote = useMemo(() => {
    const seed = (activeUser?.id || '').split('').reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
    const idx = seed + Math.abs(Math.round(net));
    if (net < -0.05) {
      const list = TELUGU_MEME_QUOTES.youOwe;
      return list[idx % list.length];
    } else if (net > 0.05) {
      const list = TELUGU_MEME_QUOTES.youAreOwed;
      return list[idx % list.length];
    } else {
      const list = TELUGU_MEME_QUOTES.zeroBalance;
      return list[idx % list.length];
    }
  }, [net, activeUser?.id]);

  if (!activeUser) return null;

  return (
    <div className="w-full px-3 sm:px-4 pt-2.5 pb-1 max-w-3xl mx-auto min-w-0">
      <div
        className={`w-full min-w-0 relative overflow-hidden rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 shadow-xl transition-all ${
          net < -0.05
            ? 'glass-card-red'
            : net > 0.05
            ? 'glass-card-green'
            : 'glass-card-amber'
        }`}
      >
        {/* Subtle background ambient glow */}
        <div
          className={`absolute -right-8 -top-8 w-36 h-36 rounded-full blur-3xl opacity-20 pointer-events-none ${
            net < -0.05 ? 'bg-red-500' : net > 0.05 ? 'bg-emerald-500' : 'bg-amber-500'
          }`}
        />

        {/* Top Row: User Avatar/Greeting + Status Badge */}
        <div className="flex items-center justify-between gap-2 mb-2 w-full min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="text-xl sm:text-2xl p-1 bg-white/5 rounded-xl border border-white/10 shrink-0">
              {activeUser.avatar}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-slate-300 truncate">
                Hi, <span className="text-white font-bold">{activeUser.name}</span>
              </div>
              <div className="text-[10px] text-amber-400/90 font-medium truncate">
                {net < -0.05
                  ? '⚠️ Nuvvu baaki unnav bava'
                  : net > 0.05
                  ? '💰 Neeku chillara raavali'
                  : '✨ Lekka samanam ga undhi'}
              </div>
            </div>
          </div>

          <div
            className={`px-2.5 py-0.5 sm:px-3 sm:py-1 rounded-full text-[10px] sm:text-[11px] font-bold border flex items-center gap-1 shrink-0 whitespace-nowrap ${
              net < -0.05
                ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                : net > 0.05
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
            }`}
          >
            {net < -0.05 ? (
              <>
                <TrendingDown className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                <span>You Owe</span>
              </>
            ) : net > 0.05 ? (
              <>
                <TrendingUp className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                <span>You're Owed</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                <span>All Settled</span>
              </>
            )}
          </div>
        </div>

        {/* Middle Row: Balance & Primary Action Button */}
        <div className="flex items-center justify-between gap-3 my-1 sm:my-2 w-full min-w-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-1">
              <span className="text-xs sm:text-sm font-semibold text-slate-400">₹</span>
              <span
                className={`text-2xl sm:text-4xl font-extrabold tracking-tight ${
                  net < -0.05
                    ? 'text-rose-400'
                    : net > 0.05
                    ? 'text-emerald-400'
                    : 'text-amber-400'
                }`}
              >
                {Math.abs(net).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
              </span>
            </div>
            <span className="text-[10px] sm:text-xs text-slate-400 block truncate">
              {net < -0.05 ? 'ivvalasina total' : net > 0.05 ? 'raavalsina total' : 'dues clear'}
            </span>
          </div>

          {/* Contextual Action Button */}
          {net !== 0 ? (
            <button
              onClick={onGoToSettle}
              className={`flex items-center justify-center gap-1.5 py-2 px-3 sm:py-2.5 sm:px-4 rounded-xl text-xs sm:text-sm font-black text-slate-950 transition-all shadow-md active:scale-95 shrink-0 whitespace-nowrap ${
                net < -0.05
                  ? 'bg-gradient-to-r from-rose-400 to-amber-400 hover:from-rose-300 hover:to-amber-300 shadow-rose-500/20'
                  : 'bg-gradient-to-r from-emerald-400 to-teal-400 hover:from-emerald-300 hover:to-teal-300 shadow-emerald-500/20'
              }`}
            >
              <span>{net < -0.05 ? 'Settle Dues' : 'Check Debts'}</span>
              <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.5]" />
            </button>
          ) : (
            <button
              onClick={onAddExpense}
              className="flex items-center justify-center gap-1.5 py-2 px-3.5 rounded-xl text-xs font-bold bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 transition-all active:scale-95 shrink-0 whitespace-nowrap"
            >
              <span>+ Add Bill</span>
            </button>
          )}
        </div>

        {/* Bottom Telugu Meme Dialogue Bar */}
        <div className="mt-2.5 py-1.5 px-2.5 rounded-xl bg-slate-950/40 border border-white/5 flex items-center gap-2 min-w-0 overflow-hidden w-full">
          <span className="text-xs select-none shrink-0">💬</span>
          <p className="text-[11px] sm:text-xs text-slate-300 font-medium italic leading-tight truncate min-w-0 flex-1">
            "{memeQuote}"
          </p>
        </div>
      </div>
    </div>
  );
};
