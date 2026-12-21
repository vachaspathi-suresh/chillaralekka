import React, { useMemo, useState } from "react";
import { ActivityLog, Roommate, Expense } from "../types";
import { CATEGORIES } from "../data/categories";
import { RoommateBalance } from "../utils/debtCalculator";
import { formatINR } from "../utils/format";
import {
  buildExpensesCsv,
  downloadCsv,
  formatMonthLabel,
  getAvailableMonths,
} from "../utils/export";
import {
  Trophy,
  PieChart,
  Coins,
  Calendar,
  Download,
  Printer,
  History,
  BarChart3,
  ReceiptText,
  Handshake,
  Users,
  Shield,
} from "lucide-react";

interface AnalyticsViewProps {
  groupName: string;
  expenses: Expense[];
  roommates: Roommate[];
  balances: Record<string, RoommateBalance>;
  activityLogs: ActivityLog[];
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  groupName,
  expenses,
  roommates,
  balances,
  activityLogs,
}) => {
  const [subView, setSubView] = useState<"STATS" | "ACTIVITY">("STATS");
  const [selectedMonth, setSelectedMonth] = useState<string>("ALL");

  const availableMonths = useMemo(() => getAvailableMonths(expenses), [expenses]);
  const effectiveMonth =
    selectedMonth !== "ALL" && availableMonths.includes(selectedMonth)
      ? selectedMonth
      : "ALL";

  // Filtered expenses for Monthly Spend / Category Breakdown / Statement Export
  const filteredExpenses = useMemo(() => {
    if (effectiveMonth === "ALL") return expenses;
    return expenses.filter((e) => e.date.startsWith(effectiveMonth));
  }, [expenses, effectiveMonth]);

  const { periodTotalSpend, periodCategoryTotals, periodPaidByPerson } = useMemo(() => {
    const catTotals: Record<string, number> = {};
    const paidByPerson: Record<string, number> = {};
    let total = 0;

    for (const exp of filteredExpenses) {
      total += exp.amount;
      catTotals[exp.category] = (catTotals[exp.category] || 0) + exp.amount;
      paidByPerson[exp.paidBy] = (paidByPerson[exp.paidBy] || 0) + exp.amount;
    }

    return {
      periodTotalSpend: Math.round(total * 100) / 100,
      periodCategoryTotals: catTotals,
      periodPaidByPerson: paidByPerson,
    };
  }, [filteredExpenses]);

  // Highest spender in the selected period
  const sortedByPaid = [...roommates].sort(
    (a, b) => (periodPaidByPerson[b.id] || 0) - (periodPaidByPerson[a.id] || 0),
  );
  const topSpender = sortedByPaid[0];
  const topSpenderAmount = topSpender ? periodPaidByPerson[topSpender.id] || 0 : 0;

  // Highest debtor (always all-time current balance!)
  const sortedByDebt = [...roommates].sort(
    (a, b) =>
      (balances[a.id]?.netBalance || 0) - (balances[b.id]?.netBalance || 0),
  );
  const topDebtor = sortedByDebt[0];

  const periodLabel =
    effectiveMonth === "ALL" ? "All Time" : formatMonthLabel(effectiveMonth);

  const handleExportCsv = () => {
    const csv = buildExpensesCsv(filteredExpenses, roommates);
    const safeGroup = groupName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "flat";
    const suffix = effectiveMonth === "ALL" ? "all-time" : effectiveMonth;
    downloadCsv(`chillaralekka-${safeGroup}-${suffix}.csv`, csv);
  };

  const handlePrintPdf = () => {
    window.print();
  };

  const getRoommate = (id: string | null) =>
    id ? roommates.find((r) => r.id === id) : undefined;

  const getLogVisual = (log: ActivityLog) => {
    switch (log.entityType) {
      case "expense":
        return {
          icon: ReceiptText,
          cls: "bg-amber-500/15 text-amber-400 border-amber-500/30",
        };
      case "settlement":
        return {
          icon: Handshake,
          cls: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
        };
      case "member":
        return {
          icon: Users,
          cls: "bg-sky-500/15 text-sky-400 border-sky-500/30",
        };
      default:
        return {
          icon: Shield,
          cls: "bg-purple-500/15 text-purple-400 border-purple-500/30",
        };
    }
  };

  const formatTimestamp = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString("en-IN", {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    });
  };

  return (
    <div className="max-w-3xl mx-auto px-4 py-3 space-y-4">
      {/* Sub-view Toggle: Stats & Export | Activity Log */}
      <div className="no-print flex p-1 rounded-2xl bg-slate-900 border border-white/10 text-xs font-bold">
        <button
          type="button"
          onClick={() => setSubView("STATS")}
          className={`flex-1 py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 ${
            subView === "STATS"
              ? "bg-amber-500 text-slate-950 font-black shadow-md"
              : "text-slate-400 hover:text-white"
          }`}
        >
          <BarChart3 className="w-3.5 h-3.5" />
          <span>Stats & Export</span>
        </button>
        <button
          type="button"
          onClick={() => setSubView("ACTIVITY")}
          className={`flex-1 py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 ${
            subView === "ACTIVITY"
              ? "bg-amber-500 text-slate-950 font-black shadow-md"
              : "text-slate-400 hover:text-white"
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>Activity Log</span>
          {activityLogs.length > 0 && (
            <span
              className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                subView === "ACTIVITY"
                  ? "bg-slate-950/20 text-slate-950"
                  : "bg-slate-800 text-slate-300"
              }`}
            >
              {activityLogs.length}
            </span>
          )}
        </button>
      </div>

      {subView === "STATS" ? (
        <div className="space-y-5">
          {/* Month Filter + Export Bar */}
          <div className="no-print flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl glass-card border border-white/10">
            <div className="flex items-center gap-2 min-w-0">
              <Calendar className="w-4 h-4 text-amber-400 shrink-0" />
              <select
                aria-label="Filter spend by month"
                value={effectiveMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="bg-slate-950 border border-white/10 rounded-xl px-2.5 py-1.5 text-xs font-bold text-white focus:outline-none focus:border-amber-400"
              >
                <option value="ALL">All Time</option>
                {availableMonths.map((m) => (
                  <option key={m} value={m}>
                    {formatMonthLabel(m)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={filteredExpenses.length === 0}
                className="px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95 disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV</span>
              </button>
              <button
                type="button"
                onClick={handlePrintPdf}
                disabled={filteredExpenses.length === 0}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/10 text-slate-200 text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95 disabled:opacity-40"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>PDF</span>
              </button>
            </div>
          </div>

          {/* Print Header */}
          <div className="hidden print:block pb-2 border-b border-slate-300">
            <h1 className="text-xl font-black">
              ChillaraLekka Statement — {groupName}
            </h1>
            <p className="text-xs text-slate-600">
              Period: {periodLabel} • Bills: {filteredExpenses.length}
            </p>
          </div>

          {/* Total Spend Hero Card */}
          <div className="p-5 rounded-3xl glass-panel border border-amber-500/20 bg-gradient-to-br from-amber-500/15 via-slate-900 to-slate-900 shadow-2xl relative overflow-hidden">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Coins className="w-4 h-4" />
                  <span>
                    {effectiveMonth === "ALL"
                      ? "All-Time Spend"
                      : `${periodLabel} Spend`}
                  </span>
                </div>
                <div className="text-3xl sm:text-4xl font-black text-white mt-1 tracking-tight">
                  {formatINR(
                    periodTotalSpend,
                    Number.isInteger(periodTotalSpend) ? 0 : 2,
                  )}
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  {filteredExpenses.length} bill
                  {filteredExpenses.length === 1 ? "" : "s"} in {periodLabel}.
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
              {/* Top Spender (Selected Period) */}
              {topSpender && topSpenderAmount > 0 && (
                <div className="p-4 rounded-3xl glass-card border border-amber-500/30 bg-amber-500/5 flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/20 flex items-center justify-center text-2xl shrink-0">
                    👑
                  </div>
                  <div className="truncate">
                    <div className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">
                      Daanaveera ({periodLabel})
                    </div>
                    <div className="text-sm font-extrabold text-white truncate">
                      {topSpender.name} ({topSpender.nickname})
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Swiped:{" "}
                      <strong className="text-amber-300">
                        {formatINR(topSpenderAmount)}
                      </strong>
                    </div>
                  </div>
                </div>
              )}

              {/* Top Debtor (Always All-Time Current Balance) */}
              {topDebtor && (balances[topDebtor.id]?.netBalance || 0) < -0.05 && (
                <div className="p-4 rounded-3xl glass-card border border-rose-500/30 bg-rose-500/5 flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-rose-500/20 flex items-center justify-center text-2xl shrink-0">
                    🪙
                  </div>
                  <div className="truncate">
                    <div className="text-[10px] font-bold text-rose-400 uppercase tracking-wider">
                      Kanjoos (Current Dues)
                    </div>
                    <div className="text-sm font-extrabold text-white truncate">
                      {topDebtor.name} ({topDebtor.nickname})
                    </div>
                    <div className="text-[11px] text-slate-400">
                      All-Time Due:{" "}
                      <strong className="text-rose-400">
                        {formatINR(Math.abs(balances[topDebtor.id]?.netBalance || 0))}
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
              <span>Category Breakdown ({periodLabel})</span>
            </h3>

            {periodTotalSpend === 0 ? (
              <div className="p-6 rounded-2xl glass-card text-center text-xs text-slate-400">
                No expenses recorded for {periodLabel}.
              </div>
            ) : (
              <div className="space-y-2.5">
                {CATEGORIES.map((cat) => {
                  const amount = periodCategoryTotals[cat.id] || 0;
                  if (amount === 0) return null;
                  const pct =
                    periodTotalSpend > 0 ? (amount / periodTotalSpend) * 100 : 0;

                  return (
                    <div
                      key={cat.id}
                      className="p-3.5 rounded-2xl glass-card border border-white/5 space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className="text-lg">{cat.icon}</span>
                          <div>
                            <span className="font-bold text-white">
                              {cat.name}
                            </span>
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="font-extrabold text-white">
                            {formatINR(amount)}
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

          {/* Individual Roommate Summary List (Clearly labeled All-Time Net Balances) */}
          <div className="space-y-2 pt-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              All-Time Net Balances (Current Dues)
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
                        <div className="font-bold text-white truncate">
                          {r.name}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          Paid: {formatINR(bal?.totalPaid || 0)} • Share:{" "}
                          {formatINR(bal?.totalShare || 0)}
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
                          ? `+${formatINR(net)}`
                          : net < -0.05
                            ? `-${formatINR(Math.abs(net))}`
                            : formatINR(0)}
                        <span className="text-[10px] font-normal text-slate-400 block sm:inline sm:ml-1">
                          {net > 0.05
                            ? "(Receives)"
                            : net < -0.05
                              ? "(Owes)"
                              : "(Settled)"}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* Activity / Audit Log Timeline */
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-amber-400" />
              <span>Flat Audit Trail</span>
            </h3>
            <span className="text-[10px] text-slate-500">
              Latest {activityLogs.length} event{activityLogs.length === 1 ? "" : "s"}
            </span>
          </div>

          {activityLogs.length === 0 ? (
            <div className="p-8 rounded-3xl glass-card border border-white/5 text-center space-y-2">
              <div className="text-2xl">🧾</div>
              <div className="text-xs font-bold text-slate-300">
                No activity recorded yet
              </div>
              <p className="text-[11px] text-slate-500 max-w-xs mx-auto">
                Expenses, settlements, member approvals, and admin actions will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {activityLogs.map((log) => {
                const actor = getRoommate(log.actorId);
                const visual = getLogVisual(log);
                const Icon = visual.icon;

                return (
                  <div
                    key={log.id}
                    className="p-3 rounded-2xl glass-card border border-white/5 flex items-start gap-3"
                  >
                    <div
                      className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${visual.cls}`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-xs font-semibold text-white leading-snug break-words">
                        {log.summary}
                      </p>
                      <div className="flex items-center gap-1.5 text-[10px] text-slate-400 flex-wrap">
                        <span>
                          {actor ? `${actor.avatar} ${actor.name}` : "System"}
                        </span>
                        <span className="text-slate-600">•</span>
                        <span>{formatTimestamp(log.createdAt)}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
