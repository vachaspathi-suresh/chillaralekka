import React, { useState } from 'react';
import { ReceiptText, Handshake, BarChart3, Users, Plus, Camera, X } from 'lucide-react';

export type TabType = 'expenses' | 'settlements' | 'analytics' | 'roommates';

interface TabsNavigationProps {
  activeTab: TabType;
  onChangeTab: (tab: TabType) => void;
  pendingApprovalsCount: number;
  onOpenAddExpense?: () => void;
  onOpenReceiptScanner?: () => void;
}

export const TabsNavigation: React.FC<TabsNavigationProps> = ({
  activeTab,
  onChangeTab,
  pendingApprovalsCount,
  onOpenAddExpense,
  onOpenReceiptScanner,
}) => {
  const [isMobileActionMenuOpen, setIsMobileActionMenuOpen] = useState(false);

  const tabs = [
    {
      id: 'expenses' as TabType,
      label: 'Lekkalu',
      mobileLabel: 'Lekkalu',
      sub: 'Expenses',
      icon: ReceiptText,
    },
    {
      id: 'settlements' as TabType,
      label: 'Hisab Settle',
      mobileLabel: 'Hisab',
      sub: 'Clear Debts',
      icon: Handshake,
      badge: pendingApprovalsCount > 0 ? pendingApprovalsCount : undefined,
    },
    {
      id: 'analytics' as TabType,
      label: 'Kharchulu',
      mobileLabel: 'Stats',
      sub: 'Stats',
      icon: BarChart3,
    },
    {
      id: 'roommates' as TabType,
      label: 'Flat Gang',
      mobileLabel: 'Gang',
      sub: 'Members',
      icon: Users,
    },
  ];

  return (
    <>
      {/* 1. Desktop / Tablet Top Segmented Navigation (Hidden on mobile) */}
      <div className="hidden sm:block w-full max-w-3xl mx-auto px-4 py-2">
        <div className="flex items-center justify-between p-1.5 rounded-2xl glass-panel border border-white/10 shadow-lg">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;

            return (
              <button
                key={tab.id}
                onClick={() => onChangeTab(tab.id)}
                className={`relative flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl transition-all ${
                  isActive
                    ? 'bg-amber-500 text-slate-950 font-black shadow-lg shadow-amber-500/25 scale-[1.02]'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 font-semibold'
                }`}
              >
                <div className="relative">
                  <Icon className={`w-4 h-4 ${isActive ? 'stroke-[2.5]' : ''}`} />
                  {tab.badge && (
                    <span className="absolute -top-1.5 -right-2.5 w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center animate-bounce">
                      {tab.badge}
                    </span>
                  )}
                </div>
                <div className="text-left">
                  <div className="text-xs leading-none">{tab.label}</div>
                  <div
                    className={`text-[9px] leading-tight ${
                      isActive ? 'text-slate-900/80 font-bold' : 'text-slate-500'
                    }`}
                  >
                    {tab.sub}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Mobile Quick Actions Slide-Up Drawer (Root level, clean viewport backdrop) */}
      {isMobileActionMenuOpen && (
        <div className="sm:hidden fixed inset-0 z-50 flex flex-col justify-end">
          {/* Full Screen Dimmed Backdrop */}
          <div
            className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm animate-in fade-in duration-200"
            onClick={() => setIsMobileActionMenuOpen(false)}
          />

          {/* Slide-Up Bottom Sheet Card */}
          <div className="relative z-10 w-full max-w-md mx-auto bg-slate-900 border-t border-amber-500/30 rounded-t-3xl p-5 pb-8 space-y-4 shadow-2xl animate-in slide-in-from-bottom duration-200">
            {/* Top drag handle pill */}
            <div className="w-10 h-1 bg-white/20 rounded-full mx-auto mb-1" />

            {/* Header */}
            <div className="flex items-center justify-between pb-1">
              <div>
                <h3 className="text-base font-black text-white flex items-center gap-1.5">
                  <span>Kharchu Add Cheyyi</span>
                </h3>
                <p className="text-xs text-amber-400">Select how you want to record this expense</p>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileActionMenuOpen(false)}
                className="p-1.5 rounded-full bg-slate-800 text-slate-400 hover:text-white transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Actions */}
            <div className="space-y-2.5 pt-1">
              {onOpenReceiptScanner && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileActionMenuOpen(false);
                    onOpenReceiptScanner();
                  }}
                  className="w-full flex items-center gap-3.5 p-3.5 rounded-2xl bg-slate-800/90 hover:bg-slate-800 border border-amber-500/30 text-left active:scale-98 transition-all shadow-md group"
                >
                  <div className="w-11 h-11 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center text-xl shrink-0 border border-amber-500/30 shadow-inner group-hover:scale-105 transition-transform">
                    <Camera className="w-5 h-5 text-amber-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-extrabold text-white text-sm">Scan Supermarket Bill</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-mono font-bold">
                        AI Vision ⚡
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5 truncate">
                      Scan 30+ grocery bill items & auto-split
                    </p>
                  </div>
                </button>
              )}

              {onOpenAddExpense && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileActionMenuOpen(false);
                    onOpenAddExpense();
                  }}
                  className="w-full flex items-center gap-3.5 p-3.5 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-slate-950 font-black text-left active:scale-98 transition-all shadow-lg shadow-amber-500/25 group"
                >
                  <div className="w-11 h-11 rounded-2xl bg-slate-950/20 text-slate-950 flex items-center justify-center text-xl shrink-0 group-hover:scale-105 transition-transform">
                    <Plus className="w-6 h-6 stroke-[3]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-black text-slate-950">Add Kharchu Manually</div>
                    <p className="text-xs text-slate-900/80 font-medium mt-0.5 truncate">
                      Equal split or exact custom amounts
                    </p>
                  </div>
                </button>
              )}
            </div>

            {/* Cancel Button */}
            <button
              type="button"
              onClick={() => setIsMobileActionMenuOpen(false)}
              className="w-full py-2.5 rounded-xl bg-slate-800/80 text-xs font-bold text-slate-400 hover:text-white transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* 3. Mobile Fixed Bottom Navigation Bar (Hidden on sm and larger) */}
      <nav
        aria-label="Mobile Navigation"
        className="sm:hidden fixed bottom-0 inset-x-0 z-40 bg-slate-950/95 backdrop-blur-2xl border-t border-white/10 px-2 py-1 pb-[max(0.6rem,env(safe-area-inset-bottom))] shadow-[0_-8px_32px_rgba(0,0,0,0.6)]"
      >
        <div className="relative flex items-center justify-between max-w-md mx-auto">
          {/* Tab 1: Expenses */}
          <button
            onClick={() => {
              setIsMobileActionMenuOpen(false);
              onChangeTab('expenses');
            }}
            className={`flex-1 flex flex-col items-center justify-center py-1 transition-all ${
              activeTab === 'expenses' ? 'text-amber-400 font-bold' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <div className="relative p-1">
              <ReceiptText
                className={`w-5 h-5 transition-transform ${
                  activeTab === 'expenses' ? 'stroke-[2.5] scale-110' : ''
                }`}
              />
            </div>
            <span className="text-[10px] tracking-tight mt-0.5 leading-none">Lekkalu</span>
          </button>

          {/* Tab 2: Settlements */}
          <button
            onClick={() => {
              setIsMobileActionMenuOpen(false);
              onChangeTab('settlements');
            }}
            className={`flex-1 flex flex-col items-center justify-center py-1 transition-all ${
              activeTab === 'settlements'
                ? 'text-amber-400 font-bold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <div className="relative p-1">
              <Handshake
                className={`w-5 h-5 transition-transform ${
                  activeTab === 'settlements' ? 'stroke-[2.5] scale-110' : ''
                }`}
              />
              {pendingApprovalsCount > 0 && (
                <span className="absolute top-0 right-0 w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center animate-bounce shadow-md">
                  {pendingApprovalsCount}
                </span>
              )}
            </div>
            <span className="text-[10px] tracking-tight mt-0.5 leading-none">Hisab</span>
          </button>

          {/* Center Elevated Action Button */}
          <div className="flex-1 flex items-center justify-center -translate-y-3">
            <button
              type="button"
              onClick={() => {
                if (onOpenAddExpense || onOpenReceiptScanner) {
                  setIsMobileActionMenuOpen(true);
                }
              }}
              className="w-12 h-12 rounded-full flex items-center justify-center text-slate-950 font-black shadow-xl bg-gradient-to-tr from-amber-500 to-yellow-300 hover:scale-105 active:scale-90 transition-transform shadow-amber-500/40"
              title="Add Expense or Scan Bill"
              aria-label="Add Expense or Scan Bill"
            >
              <Plus className="w-6 h-6 stroke-[3]" />
            </button>
          </div>

          {/* Tab 3: Analytics */}
          <button
            onClick={() => {
              setIsMobileActionMenuOpen(false);
              onChangeTab('analytics');
            }}
            className={`flex-1 flex flex-col items-center justify-center py-1 transition-all ${
              activeTab === 'analytics'
                ? 'text-amber-400 font-bold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <div className="relative p-1">
              <BarChart3
                className={`w-5 h-5 transition-transform ${
                  activeTab === 'analytics' ? 'stroke-[2.5] scale-110' : ''
                }`}
              />
            </div>
            <span className="text-[10px] tracking-tight mt-0.5 leading-none">Stats</span>
          </button>

          {/* Tab 4: Roommates Gang */}
          <button
            onClick={() => {
              setIsMobileActionMenuOpen(false);
              onChangeTab('roommates');
            }}
            className={`flex-1 flex flex-col items-center justify-center py-1 transition-all ${
              activeTab === 'roommates'
                ? 'text-amber-400 font-bold'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <div className="relative p-1">
              <Users
                className={`w-5 h-5 transition-transform ${
                  activeTab === 'roommates' ? 'stroke-[2.5] scale-110' : ''
                }`}
              />
            </div>
            <span className="text-[10px] tracking-tight mt-0.5 leading-none">Gang</span>
          </button>
        </div>
      </nav>
    </>
  );
};
