import React from "react";
import { Roommate, Expense } from "../types";
import { CATEGORIES } from "../data/categories";
import { RoommateBalance } from "../utils/debtCalculator";
import { Crown, Trophy, TrendingUp, PieChart, Coins } from "lucide-react";

interface AnalyticsViewProps {
  expenses: Expense[];
  roommates: Roommate[];
  balances: Record<string, RoommateBalance>;
  totalSpend: number;
  categoryTotals: Record<string, number>;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  expenses,
  roommates,
  balances,
  totalSpend,
  categoryTotals,
}) => {
  // Sort roommates by total paid (Karna)
  const sortedByPaid = [...roommates].sort(
    (a, b) =>
      (balances[b.id]?.totalPaid || 0) - (balances[a.id]?.totalPaid || 0),
  );

  // Highest spender (Daanaveera Karna)
  const topSpender = sortedByPaid[0];

  // Highest debtor (Kanjoos)
  const sortedByDebt = [...roommates].sort(
    (a, b) =>
      (balances[a.id]?.netBalance || 0) - (balances[b.id]?.netBalance || 0),
  );
  const topDebtor = sortedByDebt[0];

  return (
    <div className="max-w-3xl mx-auto px-4 py-3 space-y-5">
      {/* Total Spend Hero Card */}
      <div className="p-5 rounded-3xl glass-panel border border-amber-500/20 bg-gradient-to-br from-amber-500/15 via-slate-900 to-slate-900 shadow-2xl relative overflow-hidden">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
              <Coins className="w-4 h-4" />
              <span>Room Mothham Kharchulu (Total Spend)</span>
            </div>
            <div className="text-3xl sm:text-4xl font-black text-white mt-1 tracking-tight">
              ₹
              {totalSpend.toLocaleString("en-IN", {
                minimumFractionDigits: 0,
                maximumFractionDigits: 2,
              })}
            </div>
            <p className="text-xs text-slate-400 mt-1 font-telugu">
              Mothham {expenses.length} lekkalu recorded so far in
              ChillaraLekka!
            </p>
          </div>
          <div className="w-14 h-14 rounded-2xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-3xl shrink-0">
            📊
          </div>
        </div>
      </div>

      {/* Bachelor Hall of Fame / Badges */}
      <div className="space-y-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
          <Trophy className="w-3.5 h-3.5 text-amber-400" />
          <span>Roommate Titles & Hall of Fame 🏆</span>
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* Top Spender */}
          {topSpender && (
            <div className="p-4 rounded-3xl glass-card border border-amber-500/30 bg-amber-500/5 flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-500/20 flex items-center justify-center text-2xl shrink-0">
                👑
              </div>
              <div className="truncate">
                <div className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">
                  Daanaveera Soora Karna
                </div>
                <div className="text-sm font-extrabold text-white truncate">
                  {topSpender.name} ({topSpender.nickname})
                </div>
                <div className="text-[11px] text-slate-400">
                  Total Swiped:{" "}
                  <strong className="text-amber-300">
                    ₹{(balances[topSpender.id]?.totalPaid || 0).toFixed(0)}
                  </strong>
                </div>
              </div>
            </div>
          )}

          {/* Top Debtor */}
          {topDebtor && (balances[topDebtor.id]?.netBalance || 0) < -0.05 && (
            <div className="p-4 rounded-3xl glass-card border border-rose-500/30 bg-rose-500/5 flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-rose-500/20 flex items-center justify-center text-2xl shrink-0">
                🪙
              </div>
              <div className="truncate">
                <div className="text-[10px] font-bold text-rose-400 uppercase tracking-wider">
                  Kanjoos of the Month
                </div>
                <div className="text-sm font-extrabold text-white truncate">
                  {topDebtor.name} ({topDebtor.nickname})
                </div>
                <div className="text-[11px] text-slate-400">
                  Dues to Clear:{" "}
                  <strong className="text-rose-400">
                    ₹
                    {Math.abs(balances[topDebtor.id]?.netBalance || 0).toFixed(
                      0,
                    )}
                  </strong>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Category Breakdown */}
      <div className="space-y-3 pt-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
          <PieChart className="w-3.5 h-3.5 text-amber-400" />
          <span>Category Breakdown (Dabbulu Ekkadiki Poyayi?)</span>
        </h3>

        {totalSpend === 0 ? (
          <div className="p-6 rounded-2xl glass-card text-center text-xs text-slate-400">
            No expense data yet to generate category insights.
          </div>
        ) : (
          <div className="space-y-2.5">
            {CATEGORIES.map((cat) => {
              const amount = categoryTotals[cat.id] || 0;
              if (amount === 0) return null;
              const pct = totalSpend > 0 ? (amount / totalSpend) * 100 : 0;

              return (
                <div
                  key={cat.id}
                  className="p-3.5 rounded-2xl glass-card border border-white/5 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="text-lg">{cat.icon}</span>
                      <div>
                        <span className="font-bold text-white">{cat.name}</span>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="font-extrabold text-white">
                        ₹{amount.toFixed(0)}
                      </span>{" "}
                      <span className="text-[10px] text-slate-400 font-mono">
                        ({pct.toFixed(0)}%)
                      </span>
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full bg-gradient-to-r ${cat.color} transition-all duration-500`}
                      style={{ width: `${Math.max(pct, 3)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Individual Roommate Summary List */}
      <div className="space-y-2 pt-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
          Per-Person Net Summary
        </h3>

        <div className="space-y-2">
          {roommates.map((r) => {
            const bal = balances[r.id];
            const net = bal?.netBalance || 0;

            return (
              <div
                key={r.id}
                className="p-3 rounded-2xl glass-card border border-white/5 flex items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <span className="text-xl shrink-0">{r.avatar}</span>
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-white truncate">{r.name}</div>
                    <div className="text-[10px] text-slate-400 truncate">
                      Paid: ₹{(bal?.totalPaid || 0).toFixed(0)} • Share: ₹
                      {(bal?.totalShare || 0).toFixed(0)}
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div
                    className={`font-black text-xs sm:text-sm ${
                      net > 0.05
                        ? "text-emerald-400"
                        : net < -0.05
                          ? "text-rose-400"
                          : "text-amber-400"
                    }`}
                  >
                    {net > 0.05
                      ? `+₹${net.toFixed(0)}`
                      : net < -0.05
                        ? `-₹${Math.abs(net).toFixed(0)}`
                        : "₹0"}
                    <span className="text-[10px] font-normal text-slate-400 block sm:inline sm:ml-1">
                      {net > 0.05 ? "(Receives)" : net < -0.05 ? "(Owes)" : "(Settled)"}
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
