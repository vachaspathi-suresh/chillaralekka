import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Roommate, Expense, Settlement, Group } from './types';
import { calculateBalancesAndDebts, getMemberUnsettledStatus, checkExpenseModifiable } from './utils/debtCalculator';
import { sanitizeNote, validateSettlementData } from './utils/security';
import { Header } from './components/Header';
import { HeroDuesBanner } from './components/HeroDuesBanner';
import { PendingApprovalsBar } from './components/PendingApprovalsBar';
import { TabsNavigation, TabType } from './components/TabsNavigation';
import { ExpenseList } from './components/ExpenseList';
import { SettlementsView } from './components/SettlementsView';
import { AnalyticsView } from './components/AnalyticsView';
import { RoommatesView } from './components/RoommatesView';
import { AddExpenseModal } from './components/AddExpenseModal';
import { ReceiptScannerModal } from './components/ReceiptScannerModal';
import { SettingsModal } from './components/SettingsModal';
import { InviteModal } from './components/InviteModal';
import { AuthScreen } from './components/AuthScreen';
import { GroupOnboardingScreen } from './components/GroupOnboardingScreen';
import {
  getSupabaseClient,
  getSupabaseConfig,
  getCurrentUserProfile,
  fetchUserGroups,
  fetchGroupMembers,
  approveGroupMember,
  rejectGroupMember,
  removeMemberFromGroup,
  joinGroupByInviteCode,
  resetGroupLedger,
  consolidateGroupLedger,
} from './lib/supabase';
import { Smartphone, Download, Loader2, Camera, RotateCcw, Clock, LogOut } from 'lucide-react';
import type { User } from '@supabase/supabase-js';

export function App() {
  // 1. Supabase Config State
  const [isDbConfigured, setIsDbConfigured] = useState(() => getSupabaseConfig().isConfigured);

  // 2. Auth State
  const [user, setUser] = useState<User | null>(null);
  const [currentUserProfile, setCurrentUserProfile] = useState<Roommate | null>(null);
  const currentUserProfileRef = useRef<Roommate | null>(null);
  useEffect(() => {
    currentUserProfileRef.current = currentUserProfile;
  }, [currentUserProfile]);
  const [authLoading, setAuthLoading] = useState(true);

  // 3. Group State
  const [userGroups, setUserGroups] = useState<Group[]>([]);
  const [activeGroup, setActiveGroup] = useState<Group | null>(null);
  const [groupsLoading, setGroupsLoading] = useState(true);
  const [groupMembers, setGroupMembers] = useState<Roommate[]>([]);
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [isGroupOnboardingOpen, setIsGroupOnboardingOpen] = useState(false);

  // 4. Data State
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [dataLoading, setDataLoading] = useState(false);

  // 5. Navigation & UI State
  const [activeTab, setActiveTab] = useState<TabType>('expenses');
  const [isAddExpenseModalOpen, setIsAddExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [isReceiptScannerOpen, setIsReceiptScannerOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);

  // 6. Invite code from URL (e.g. ?invite=FLAT-4029)
  const [urlInviteCode, setUrlInviteCode] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('invite');
  });

  // PWA Install Prompt
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [showPwaBanner, setShowPwaBanner] = useState(false);

  useEffect(() => {
    const handler = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setShowPwaBanner(true);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const handleInstallPwa = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') setShowPwaBanner(false);
    setDeferredPrompt(null);
  };

  // 7. Initialize Auth Listener
  useEffect(() => {
    if (!isDbConfigured) {
      setAuthLoading(false);
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      setAuthLoading(false);
      return;
    }

    // Check active session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user || null);
      if (session?.user) {
        getCurrentUserProfile(session.user).then((p) => setCurrentUserProfile(p));
      }
      setAuthLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === 'TOKEN_REFRESHED') {
        // Just token refresh, user hasn't changed! Keep existing state intact.
        return;
      }
      const newUserId = session?.user?.id;
      setUser((prevUser) => {
        if (prevUser?.id === newUserId) return prevUser;
        return session?.user || null;
      });

      if (session?.user) {
        const p = await getCurrentUserProfile(session.user);
        setCurrentUserProfile((prev) => {
          if (prev?.id === p?.id && prev?.name === p?.name) return prev;
          return p;
        });
      } else {
        setCurrentUserProfile(null);
        setActiveGroup(null);
        setUserGroups([]);
        setExpenses([]);
        setSettlements([]);
        setGroupsLoading(false);
      }
      setAuthLoading(false);
    });

    return () => subscription.unsubscribe();
  }, [isDbConfigured]);

  // 8. Fetch user's groups & handle invite link joining
  const loadUserGroups = useCallback(async () => {
    if (!user) {
      setGroupsLoading(false);
      return;
    }
    const supabase = getSupabaseClient();
    if (!supabase) {
      setGroupsLoading(false);
      return;
    }

    // Only show full loader if user has no groups loaded yet
    setUserGroups((currentGroups) => {
      if (currentGroups.length === 0) {
        setGroupsLoading(true);
      }
      return currentGroups;
    });

    try {
      // If an invite code was in the URL, attempt automatic join
      if (urlInviteCode) {
        const joinRes = await joinGroupByInviteCode(urlInviteCode, user.id);
        if (joinRes.success && joinRes.group) {
          // Clear invite param from URL without reload
          const newUrl = window.location.pathname;
          window.history.replaceState({}, '', newUrl);
          setUrlInviteCode(null);
          localStorage.setItem('chillara_active_group_id', joinRes.group.id);
          setActiveGroup(joinRes.group);
          const profile = currentUserProfileRef.current;
          if (profile) {
            setGroupMembers([
              {
                id: profile.id,
                name: profile.name,
                nickname: profile.nickname,
                avatar: profile.avatar,
                upi_id: profile.upi_id,
                phone: profile.phone,
                role: joinRes.isPending === false ? 'ADMIN' : 'MEMBER',
                status: joinRes.isPending === false ? 'APPROVED' : 'PENDING',
              },
            ]);
          }
        }
      }

      const groups = await fetchUserGroups(user.id);
      setUserGroups(groups);

      if (groups.length > 0) {
        // Pick stored or first group
        const savedGroupId = localStorage.getItem('chillara_active_group_id');
        const found = groups.find((g) => g.id === savedGroupId) || groups[0];
        setActiveGroup((prev) => {
          if (prev?.id === found?.id) return prev;
          return found;
        });
        localStorage.setItem('chillara_active_group_id', found.id);
      } else {
        setActiveGroup(null);
      }
    } catch (err) {
      console.error('Error in loadUserGroups:', err);
    } finally {
      setGroupsLoading(false);
    }
  }, [user, urlInviteCode]);

  useEffect(() => {
    if (user && isDbConfigured) {
      loadUserGroups();
    }
  }, [user, isDbConfigured, loadUserGroups]);

  // 9. Fetch Group Data with granular table refreshers (Flaws 3.1 & 3.2)
  const refreshMembers = useCallback(async () => {
    if (!activeGroup) return;
    const members = await fetchGroupMembers(activeGroup.id);
    setGroupMembers(members);
  }, [activeGroup]);

  const refreshExpenses = useCallback(async () => {
    if (!activeGroup) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;

    const { data: expData } = await supabase
      .from('expenses')
      .select('id, group_id, title, amount, category, paid_by, split_among, split_type, exact_amounts, items, date, note, created_at')
      .eq('group_id', activeGroup.id)
      .order('date', { ascending: false });

    if (expData) {
      const mapped = expData.map((e: any) => ({
        id: e.id,
        groupId: e.group_id,
        title: e.title,
        amount: parseFloat(e.amount),
        category: e.category,
        paidBy: e.paid_by,
        splitAmong: e.split_among || [],
        splitType: e.split_type || 'EQUAL',
        exactAmounts: e.exact_amounts,
        items: e.items || undefined,
        date: e.date,
        note: e.note,
        createdAt: e.created_at,
      }));
      setExpenses(mapped);
    }
  }, [activeGroup]);

  const refreshSettlements = useCallback(async () => {
    if (!activeGroup) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;

    const { data: setData } = await supabase
      .from('settlements')
      .select('id, group_id, payer_id, receiver_id, amount, status, note, created_at, settled_at')
      .eq('group_id', activeGroup.id)
      .order('created_at', { ascending: false });

    if (setData) {
      const mapped = setData.map((s: any) => ({
        id: s.id,
        groupId: s.group_id,
        payerId: s.payer_id,
        receiverId: s.receiver_id,
        amount: parseFloat(s.amount),
        status: s.status,
        note: s.note,
        createdAt: s.created_at,
        settledAt: s.settled_at,
      }));
      setSettlements(mapped);
    }
  }, [activeGroup]);

  const loadGroupData = useCallback(async () => {
    if (!activeGroup) return;
    setDataLoading(true);

    try {
      await Promise.all([refreshMembers(), refreshExpenses(), refreshSettlements()]);
    } catch (err) {
      console.error('Error loading group data:', err);
    } finally {
      setDataLoading(false);
    }
  }, [activeGroup, refreshMembers, refreshExpenses, refreshSettlements]);

  useEffect(() => {
    loadGroupData();

    if (!activeGroup) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;

    // Granular Realtime subscriptions: each event only refetches its own table
    const channel = supabase
      .channel(`group_${activeGroup.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'expenses', filter: `group_id=eq.${activeGroup.id}` },
        () => refreshExpenses()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'settlements', filter: `group_id=eq.${activeGroup.id}` },
        () => refreshSettlements()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'group_members', filter: `group_id=eq.${activeGroup.id}` },
        () => loadGroupData()
      )
      // Realtime listener for member profile changes (name, avatar, upi_id, phone)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles' },
        (payload) => {
          const updated = payload.new as any;
          if (updated && updated.id) {
            setGroupMembers((prev) =>
              prev.map((m) =>
                m.id === updated.id
                  ? {
                      ...m,
                      name: updated.name || m.name,
                      nickname: updated.nickname || m.nickname,
                      avatar: updated.avatar || m.avatar,
                      upi_id: updated.upi_id !== undefined ? updated.upi_id : m.upi_id,
                      phone: updated.phone !== undefined ? updated.phone : m.phone,
                    }
                  : m
              )
            );
            setCurrentUserProfile((prev) =>
              prev && prev.id === updated.id
                ? {
                    ...prev,
                    name: updated.name || prev.name,
                    nickname: updated.nickname || prev.nickname,
                    avatar: updated.avatar || prev.avatar,
                    upi_id: updated.upi_id !== undefined ? updated.upi_id : prev.upi_id,
                    phone: updated.phone !== undefined ? updated.phone : prev.phone,
                  }
                : prev
            );
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeGroup, loadGroupData, refreshExpenses, refreshSettlements]);

  // 10. Calculations & Active Members
  const approvedMembers = useMemo(() => {
    return groupMembers.filter((m) => m.status !== 'PENDING');
  }, [groupMembers]);

  const pendingMembers = useMemo(() => {
    return groupMembers.filter((m) => m.status === 'PENDING');
  }, [groupMembers]);

  const isGroupAdmin = useMemo(() => {
    if (!activeGroup || !currentUserProfile) return false;
    if (activeGroup.created_by === currentUserProfile.id) return true;
    const myRecord = groupMembers.find((m) => m.id === currentUserProfile.id);
    return myRecord?.role === 'ADMIN';
  }, [activeGroup, currentUserProfile, groupMembers]);

  const memberIds = useMemo(() => approvedMembers.map((m) => m.id), [approvedMembers]);

  const { balances, simplifiedDebts, totalHouseholdSpend, categoryTotals } = useMemo(() => {
    return calculateBalancesAndDebts(memberIds, expenses, settlements);
  }, [memberIds, expenses, settlements]);

  const activeUserBalance = currentUserProfile ? balances[currentUserProfile.id] : undefined;

  const pendingApprovalsCount = useMemo(() => {
    return settlements.filter((s) => s.status === 'PENDING').length;
  }, [settlements]);

  // Member Approval Handlers for Admin
  const handleApproveMember = async (memberId: string) => {
    if (!activeGroup) return;
    const res = await approveGroupMember(activeGroup.id, memberId);
    if (res.success) {
      await loadGroupData();
    } else {
      alert(`Failed to approve flatmate: ${res.error || 'Please check admin permissions'}`);
    }
  };

  const handleRejectMember = async (memberId: string) => {
    if (!activeGroup) return;
    if (confirm('Are you sure you want to decline this flatmate join request?')) {
      const res = await rejectGroupMember(activeGroup.id, memberId);
      if (res.success) {
        await loadGroupData();
      } else {
        alert(`Failed to decline join request: ${res.error || 'Please check admin permissions'}`);
      }
    }
  };

  // 11. Actions
  const handleAddExpense = async (newExpenseData: Omit<Expense, 'id' | 'createdAt'>) => {
    if (!activeGroup || !user) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;

    const payload: any = {
      group_id: activeGroup.id,
      title: newExpenseData.title,
      amount: newExpenseData.amount,
      category: newExpenseData.category,
      paid_by: newExpenseData.paidBy,
      split_among: newExpenseData.splitAmong,
      split_type: newExpenseData.splitType,
      exact_amounts: newExpenseData.exactAmounts,
      date: newExpenseData.date,
      note: newExpenseData.note,
    };

    if (newExpenseData.items && newExpenseData.items.length > 0) {
      payload.items = newExpenseData.items;
    }

    let { error } = await supabase.from('expenses').insert(payload);

    // If database table doesn't have the "items" column yet, retry without items
    if (error && error.message?.toLowerCase().includes('column "items" does not exist') && payload.items) {
      delete payload.items;
      const retry = await supabase.from('expenses').insert(payload);
      error = retry.error;
    }

    if (error) {
      alert(`Could not save expense: ${error.message}`);
    } else {
      loadGroupData();
    }
  };

  const handleUpdateExpense = async (id: string, updatedData: Omit<Expense, 'id' | 'createdAt'>) => {
    if (!activeGroup || !currentUserProfile) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;

    const targetExpense = expenses.find((e) => e.id === id);
    if (!targetExpense) return;

    // Strict modifiable check
    const check = checkExpenseModifiable(
      targetExpense,
      settlements,
      currentUserProfile.id,
      activeGroup.created_by,
      isGroupAdmin
    );

    if (!check.canModify) {
      alert(`Cannot edit expense!\n\n${check.reason}`);
      return;
    }

    const payload: any = {
      title: updatedData.title,
      amount: updatedData.amount,
      category: updatedData.category,
      paid_by: updatedData.paidBy,
      split_among: updatedData.splitAmong,
      split_type: updatedData.splitType,
      exact_amounts: updatedData.exactAmounts,
      date: updatedData.date,
      note: updatedData.note,
    };

    if (updatedData.items) {
      payload.items = updatedData.items;
    }

    let { error } = await supabase
      .from('expenses')
      .update(payload)
      .eq('id', id);

    if (error && error.message?.toLowerCase().includes('column "items" does not exist') && payload.items) {
      delete payload.items;
      const retry = await supabase.from('expenses').update(payload).eq('id', id);
      error = retry.error;
    }

    if (error) {
      alert(`Failed to update expense: ${error.message}`);
    } else {
      setEditingExpense(null);
      setIsAddExpenseModalOpen(false);
      loadGroupData();
    }
  };

  const handleDeleteExpense = async (id: string) => {
    const supabase = getSupabaseClient();
    if (!supabase) return;

    const targetExpense = expenses.find((e) => e.id === id);
    if (!targetExpense) return;

    // Strict modifiable check
    const check = checkExpenseModifiable(
      targetExpense,
      settlements,
      currentUserProfile?.id,
      activeGroup?.created_by,
      isGroupAdmin
    );

    if (!check.canModify) {
      alert(`Cannot delete expense!\n\n${check.reason}\n\nTo clean old records, use 'Reset Ledger' or 'Consolidate & Carry Forward' in Flat Settings.`);
      return;
    }

    // Save current state for rollback
    const previousExpenses = [...expenses];

    // Optimistic UI update
    setExpenses((prev) => prev.filter((e) => e.id !== id));

    try {
      const { data, error } = await supabase
        .from('expenses')
        .delete()
        .eq('id', id)
        .select();

      if (error) {
        throw error;
      }

      if (!data || data.length === 0) {
        throw new Error('Expense could not be deleted. You might not have permission to delete this expense.');
      }

      // Sync all group data & balances
      await loadGroupData();
    } catch (err: any) {
      console.error('Failed to delete expense:', err);
      alert(`Could not delete expense: ${err.message || 'Unknown error'}`);
      // Rollback optimistic removal
      setExpenses(previousExpenses);
      await loadGroupData();
    }
  };

  const handleResetLedger = async () => {
    if (!activeGroup || !currentUserProfile) return;

    if (!isGroupAdmin) {
      throw new Error('Only the Flat Admin can reset the ledger.');
    }

    const res = await resetGroupLedger(activeGroup.id);
    if (!res.success) {
      throw new Error(res.error || 'Failed to reset ledger.');
    }

    await loadGroupData();
    alert(`Ledger for "${activeGroup.name}" has been reset! All flatmates start clean at ₹0.`);
  };

  const handleConsolidateLedger = async () => {
    if (!activeGroup || !currentUserProfile) return;

    if (!isGroupAdmin) {
      throw new Error('Only the Flat Admin can consolidate the ledger.');
    }

    const todayStr = new Date().toISOString().split('T')[0];
    const carryForwards = simplifiedDebts.map((debt) => {
      const debtor = groupMembers.find((m) => m.id === debt.from);
      const creditor = groupMembers.find((m) => m.id === debt.to);
      return {
        title: `Carry Forward: ${debtor?.name || 'Flatmate'} owes ${creditor?.name || 'Flatmate'}`,
        amount: Math.round(debt.amount * 100) / 100,
        category: 'other',
        paid_by: debt.to,
        split_among: [debt.from],
        date: todayStr,
        note: 'Consolidated opening balance carried forward from previous cycle',
      };
    });

    const res = await consolidateGroupLedger(activeGroup.id, carryForwards);
    if (!res.success) {
      throw new Error(res.error || 'Failed to consolidate ledger.');
    }

    await loadGroupData();
    alert(
      `Ledger consolidated successfully!\n\nPast history archived and ${res.insertedCount ?? carryForwards.length} carry-forward records created.`
    );
  };

  const handleRequestSettlement = async (
    payerId: string,
    receiverId: string,
    amount: number,
    note?: string
  ) => {
    if (!activeGroup || !currentUserProfile) return;

    const check = validateSettlementData({
      payerId,
      receiverId,
      amount,
      currentUserId: currentUserProfile.id,
      mode: 'REQUEST',
    });

    if (!check.valid) {
      alert(check.error || 'Invalid settlement parameters.');
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) return;

    const { error } = await supabase.from('settlements').insert({
      group_id: activeGroup.id,
      payer_id: payerId,
      receiver_id: receiverId,
      amount: check.cleanAmount,
      status: 'PENDING',
      note: sanitizeNote(note),
    });

    if (error) {
      alert(`Could not request settlement: ${error.message}`);
    } else {
      loadGroupData();
    }
  };

  const handleDirectSettle = async (
    payerId: string,
    receiverId: string,
    amount: number,
    note?: string
  ) => {
    if (!activeGroup || !currentUserProfile) return;

    const check = validateSettlementData({
      payerId,
      receiverId,
      amount,
      currentUserId: currentUserProfile.id,
      mode: 'DIRECT',
    });

    if (!check.valid) {
      alert(check.error || 'Invalid settlement parameters.');
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) return;

    const { error } = await supabase.from('settlements').insert({
      group_id: activeGroup.id,
      payer_id: payerId,
      receiver_id: receiverId,
      amount: check.cleanAmount,
      status: 'CONFIRMED',
      note: sanitizeNote(note),
      settled_at: new Date().toISOString(),
    });

    if (error) {
      alert(`Could not confirm settlement: ${error.message}`);
    } else {
      loadGroupData();
    }
  };

  const handleConfirmSettlement = async (settlementId: string) => {
    if (!currentUserProfile) return;
    const target = settlements.find((s) => s.id === settlementId);
    if (target && target.receiverId !== currentUserProfile.id) {
      alert('Only the receiver can confirm this payment.');
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) return;

    const { error } = await supabase
      .from('settlements')
      .update({
        status: 'CONFIRMED',
        settled_at: new Date().toISOString(),
      })
      .eq('id', settlementId);

    if (error) {
      alert(`Could not confirm settlement: ${error.message}`);
    } else {
      loadGroupData();
    }
  };

  const handleRejectSettlement = async (settlementId: string) => {
    if (!currentUserProfile) return;
    const target = settlements.find((s) => s.id === settlementId);
    if (target && target.receiverId !== currentUserProfile.id) {
      alert('Only the receiver can reject this payment.');
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) return;

    const { error } = await supabase
      .from('settlements')
      .update({ status: 'REJECTED' })
      .eq('id', settlementId);

    if (error) {
      alert(`Could not reject settlement: ${error.message}`);
    } else {
      loadGroupData();
    }
  };

  const handleRemoveMember = async (memberId: string, memberName: string) => {
    if (!activeGroup) return;

    // Restriction: Cannot remove member if debts/credits remain or pending approvals exist
    const status = getMemberUnsettledStatus(memberId, balances, settlements);
    if (!status.canLeave) {
      alert(`Cannot remove ${memberName}!\n\n${status.reason}`);
      return;
    }

    if (confirm(`Are you sure you want to remove ${memberName} from "${activeGroup.name}"? Their account has ₹0 dues.`)) {
      const res = await removeMemberFromGroup(activeGroup.id, memberId);
      if (res.success) {
        loadGroupData();
      } else {
        alert(`Failed to remove member: ${res.error || 'Please try again.'}`);
      }
    }
  };

  const handleLeaveGroup = async () => {
    if (!activeGroup || !currentUserProfile) return;

    // Creator / Admin logic
    if (isGroupAdmin) {
      if (groupMembers.length === 1) {
        // Enforce debts check even for sole member
        const status = getMemberUnsettledStatus(currentUserProfile.id, balances, settlements);
        if (!status.canLeave) {
          alert(`Cannot exit flat!\n\n${status.reason}`);
          return;
        }

        if (confirm(`You are the admin and sole member in "${activeGroup.name}". Do you want to leave and remove this group?`)) {
          const res = await removeMemberFromGroup(activeGroup.id, currentUserProfile.id);
          if (res.success) {
            await loadUserGroups();
            setIsSettingsModalOpen(false);
          } else {
            alert(`Failed to leave flat: ${res.error || 'Please try again.'}`);
          }
        }
        return;
      } else {
        alert('As the group creator/admin, you cannot exit the flat while other flatmates are still in it.');
        return;
      }
    }

    // Restriction: Cannot exit flat if debts/credits remain
    const status = getMemberUnsettledStatus(currentUserProfile.id, balances, settlements);
    if (!status.canLeave) {
      alert(`Cannot exit flat!\n\n${status.reason}`);
      return;
    }

    if (confirm(`Are you sure you want to exit "${activeGroup.name}"? Your dues are 100% settled.`)) {
      const res = await removeMemberFromGroup(activeGroup.id, currentUserProfile.id);
      if (res.success) {
        await loadUserGroups();
        setIsSettingsModalOpen(false);
      } else {
        alert(`Failed to exit group: ${res.error || 'Please try again.'}`);
      }
    }
  };

  const handleSignOut = async () => {
    const supabase = getSupabaseClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    setUser(null);
    setCurrentUserProfile(null);
    setActiveGroup(null);
    setIsSettingsModalOpen(false);
  };

  // =========================================================================
  // RENDER CONDITIONAL STATES
  // =========================================================================

  // 1. Supabase credentials missing
  if (!isDbConfigured) {
    return (
      <div className="min-h-screen bg-[#0B0F19] text-white flex items-center justify-center p-4">
        <div className="max-w-md p-6 bg-slate-900 border border-amber-500/30 rounded-3xl text-center space-y-3">
          <div className="text-3xl">⚠️</div>
          <h2 className="text-lg font-bold text-white">Database Not Configured</h2>
          <p className="text-xs text-slate-400">
            Please configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment (.env).
          </p>
        </div>
      </div>
    );
  }

  // 2. Loading Auth & Group State (Only during initial bootstrap when no group is loaded yet)
  if (authLoading || (user && groupsLoading && !activeGroup && userGroups.length === 0)) {
    return (
      <div className="min-h-screen bg-[#0B0F19] text-white flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-8 h-8 text-amber-400 animate-spin" />
          <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
            Loading ChillaraLekka...
          </span>
        </div>
      </div>
    );
  }

  // 3. User Not Logged In -> Show Auth Screen
  if (!user || !currentUserProfile) {
    return (
      <AuthScreen
        onSuccess={() => {
          // auth listener handles setting state
        }}
        pendingInviteCode={urlInviteCode}
      />
    );
  }

  // 4. User Logged In, but No Group Joined/Created yet -> Show Group Onboarding
  if (!activeGroup || isGroupOnboardingOpen) {
    return (
      <GroupOnboardingScreen
        currentUser={currentUserProfile}
        initialInviteCode={urlInviteCode}
        existingGroups={userGroups}
        activeGroupId={activeGroup?.id}
        onCancel={activeGroup ? () => setIsGroupOnboardingOpen(false) : undefined}
        onGroupSelected={(group, isPendingJoin = false) => {
          setActiveGroup(group);
          localStorage.setItem('chillara_active_group_id', group.id);
          setIsGroupOnboardingOpen(false);
          if (currentUserProfile) {
            setGroupMembers([
              {
                id: currentUserProfile.id,
                name: currentUserProfile.name,
                nickname: currentUserProfile.nickname,
                avatar: currentUserProfile.avatar,
                upi_id: currentUserProfile.upi_id,
                phone: currentUserProfile.phone,
                role: isPendingJoin ? 'MEMBER' : 'ADMIN',
                status: isPendingJoin ? 'PENDING' : 'APPROVED',
              },
            ]);
          }
          loadUserGroups();
        }}
        onSignOut={handleSignOut}
      />
    );
  }

  // 5. User joined via invite link but is awaiting Flat Admin approval
  const activeUserMembership = groupMembers.find((m) => m.id === currentUserProfile.id);
  const isAwaitingApproval = activeUserMembership?.status === 'PENDING';

  if (isAwaitingApproval) {
    return (
      <div className="min-h-screen bg-[#0B0F19] text-white flex items-center justify-center p-4">
        <div className="max-w-md w-full p-6 bg-slate-900 border border-amber-500/30 rounded-3xl text-center space-y-4 shadow-2xl animate-in fade-in zoom-in-95 duration-200">
          <div className="w-16 h-16 mx-auto rounded-3xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-3xl">
            ⏳
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
              Admin Approval Required
            </span>
            <h2 className="text-xl font-bold text-white mt-2">Waiting for Flat Admin</h2>
            <p className="text-xs text-slate-300 mt-1">
              You joined <strong className="text-amber-300">{activeGroup.name}</strong> using an invite link. The flat admin needs to approve your join request before you can access the flat ledger.
            </p>
          </div>

          <div className="pt-2 space-y-2">
            <button
              onClick={() => loadGroupData()}
              className="w-full py-3 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs flex items-center justify-center gap-2 transition-all shadow-lg shadow-amber-500/20 active:scale-95"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Check Approval Status</span>
            </button>

            <button
              onClick={async () => {
                if (confirm('Cancel this pending join request?')) {
                  const res = await removeMemberFromGroup(activeGroup.id, currentUserProfile.id);
                  if (res.success) {
                    setActiveGroup(null);
                    localStorage.removeItem('chillara_active_group_id');
                    setIsGroupOnboardingOpen(true);
                    loadUserGroups();
                  } else {
                    alert(`Could not cancel join request: ${res.error || 'Please try again.'}`);
                  }
                }
              }}
              className="w-full py-2.5 px-4 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 font-bold text-xs transition-all border border-rose-500/20 active:scale-95"
            >
              Cancel Join Request
            </button>

            <button
              onClick={() => {
                setActiveGroup(null);
                localStorage.removeItem('chillara_active_group_id');
                setIsGroupOnboardingOpen(true);
              }}
              className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs transition-all border border-white/5 active:scale-95"
            >
              Switch or Create Another Flat
            </button>

            <button
              onClick={handleSignOut}
              className="w-full py-2 text-slate-500 hover:text-slate-300 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 5.5 If activeGroup exists but membership hasn't loaded yet -> Show loading screen (prevents main dashboard flash)
  if (!activeUserMembership) {
    if (dataLoading) {
      return (
        <div className="min-h-screen bg-[#0B0F19] text-white flex items-center justify-center p-4">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="w-8 h-8 text-amber-400 animate-spin" />
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Connecting to Flat...
            </span>
          </div>
        </div>
      );
    }
    // If not loading and user is not in group members -> redirect to onboarding
    return (
      <GroupOnboardingScreen
        currentUser={currentUserProfile}
        initialInviteCode={urlInviteCode}
        existingGroups={userGroups}
        activeGroupId={activeGroup?.id}
        onGroupSelected={(group, isPendingJoin = false) => {
          setActiveGroup(group);
          localStorage.setItem('chillara_active_group_id', group.id);
          setIsGroupOnboardingOpen(false);
          if (currentUserProfile) {
            setGroupMembers([
              {
                id: currentUserProfile.id,
                name: currentUserProfile.name,
                nickname: currentUserProfile.nickname,
                avatar: currentUserProfile.avatar,
                upi_id: currentUserProfile.upi_id,
                phone: currentUserProfile.phone,
                role: isPendingJoin ? 'MEMBER' : 'ADMIN',
                status: isPendingJoin ? 'PENDING' : 'APPROVED',
              },
            ]);
          }
          loadUserGroups();
        }}
        onSignOut={handleSignOut}
      />
    );
  }

  // 6. Main Production App View (Logged In + Approved in Flat Group)
  return (
    <div className="min-h-screen bg-[#0B0F19] text-slate-100 flex flex-col pb-24 sm:pb-12 selection:bg-amber-500/30 selection:text-amber-200">
      {/* PWA Install Banner */}
      {showPwaBanner && (
        <div className="bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 px-4 py-2.5 flex items-center justify-between gap-3 text-xs font-bold shadow-md">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 shrink-0" />
            <span>Install ChillaraLekka on your home screen for quick daily access!</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleInstallPwa}
              className="px-3 py-1 bg-slate-950 text-white rounded-xl text-xs font-black shadow-sm flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Install App</span>
            </button>
            <button
              onClick={() => setShowPwaBanner(false)}
              className="text-slate-800 hover:text-slate-950 text-base font-black px-1"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* Top Header */}
      <Header
        currentUser={currentUserProfile}
        currentGroup={activeGroup}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
        onOpenInvite={() => setIsInviteModalOpen(true)}
        onSwitchGroup={() => setIsGroupOnboardingOpen(true)}
      />

      {/* Hero Dues Banner (Personalized for logged in user) */}
      <HeroDuesBanner
        activeUser={currentUserProfile}
        balance={activeUserBalance}
        onGoToSettle={() => setActiveTab('settlements')}
        onAddExpense={() => {
          setEditingExpense(null);
          setIsAddExpenseModalOpen(true);
        }}
      />

      {/* Two-Way Handshake & Admin Join Approvals Bar */}
      <PendingApprovalsBar
        pendingSettlements={settlements.filter((s) => s.status === 'PENDING')}
        roommates={approvedMembers}
        activeUser={currentUserProfile}
        isAdmin={isGroupAdmin}
        pendingMembers={pendingMembers}
        onConfirmSettlement={handleConfirmSettlement}
        onRejectSettlement={handleRejectSettlement}
        onApproveMember={handleApproveMember}
        onRejectMember={handleRejectMember}
      />

      {/* Tabs Navigation */}
      <TabsNavigation
        activeTab={activeTab}
        onChangeTab={(t) => setActiveTab(t)}
        pendingApprovalsCount={pendingApprovalsCount}
        onOpenAddExpense={() => {
          setEditingExpense(null);
          setIsAddExpenseModalOpen(true);
        }}
        onOpenReceiptScanner={() => setIsReceiptScannerOpen(true)}
      />

      {/* Main Tab Content */}
      <main className="flex-1 w-full pb-6">
        {dataLoading && expenses.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500">
            <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
            <span className="text-xs font-bold">Syncing flat data...</span>
          </div>
        ) : (
          <>
            {activeTab === 'expenses' && (
              <ExpenseList
                expenses={expenses}
                roommates={approvedMembers}
                currentUser={currentUserProfile}
                currentGroup={activeGroup}
                isAdmin={isGroupAdmin}
                settlements={settlements}
                onDeleteExpense={handleDeleteExpense}
                onEditExpense={(expense) => {
                  setEditingExpense(expense);
                  setIsAddExpenseModalOpen(true);
                }}
                onOpenAddModal={() => {
                  setEditingExpense(null);
                  setIsAddExpenseModalOpen(true);
                }}
                onOpenReceiptScanner={() => setIsReceiptScannerOpen(true)}
              />
            )}

            {activeTab === 'settlements' && (
              <SettlementsView
                simplifiedDebts={simplifiedDebts}
                settlements={settlements}
                roommates={approvedMembers}
                activeUser={currentUserProfile}
                onRequestSettlement={handleRequestSettlement}
                onDirectSettle={handleDirectSettle}
                onConfirmSettlement={handleConfirmSettlement}
                onRejectSettlement={handleRejectSettlement}
              />
            )}

            {activeTab === 'analytics' && (
              <AnalyticsView
                expenses={expenses}
                roommates={approvedMembers}
                balances={balances}
                totalSpend={totalHouseholdSpend}
                categoryTotals={categoryTotals}
              />
            )}

            {activeTab === 'roommates' && (
              <RoommatesView
                currentGroup={activeGroup}
                roommates={approvedMembers}
                currentUser={currentUserProfile}
                isAdmin={isGroupAdmin}
                balances={balances}
                settlements={settlements}
                onOpenInviteModal={() => setIsInviteModalOpen(true)}
                onRemoveMember={handleRemoveMember}
              />
            )}
          </>
        )}
      </main>

      {/* Floating Action Buttons (Desktop / Tablet only; mobile uses bottom navigation bar) */}
      <div className="hidden sm:flex fixed bottom-5 right-5 z-40 items-center gap-2.5">
        <button
          onClick={() => setIsReceiptScannerOpen(true)}
          className="flex items-center gap-2 px-4 py-3.5 rounded-full bg-slate-900/95 hover:bg-slate-800 text-amber-300 font-bold text-xs tracking-wide shadow-2xl border border-amber-500/40 backdrop-blur-md active:scale-95 transition-all"
          title="Scan Supermarket Bill (Free Gemini Flash AI)"
        >
          <Camera className="w-4 h-4 text-amber-400" />
          <span className="hidden sm:inline">Scan Bill ⚡</span>
        </button>

        <button
          onClick={() => {
            setEditingExpense(null);
            setIsAddExpenseModalOpen(true);
          }}
          className="flex items-center gap-2 px-5 py-3.5 rounded-full bg-gradient-to-r from-amber-500 to-yellow-400 hover:from-amber-400 hover:to-yellow-300 text-slate-950 font-black text-sm tracking-wide shadow-2xl shadow-amber-500/40 active:scale-95 transition-all"
        >
          <span className="text-xl leading-none">+</span>
          <span>Kharchu Add Cheyyi</span>
        </button>
      </div>

      {/* Add / Edit Expense Modal */}
      <AddExpenseModal
        isOpen={isAddExpenseModalOpen}
        onClose={() => {
          setEditingExpense(null);
          setIsAddExpenseModalOpen(false);
        }}
        roommates={approvedMembers}
        activeUserId={currentUserProfile.id}
        initialExpense={editingExpense}
        onSaveExpense={(data) => {
          if (editingExpense) {
            handleUpdateExpense(editingExpense.id, data);
          } else {
            handleAddExpense(data);
          }
        }}
        onOpenReceiptScanner={() => {
          setIsAddExpenseModalOpen(false);
          setIsReceiptScannerOpen(true);
        }}
      />

      {/* Supermarket Receipt Scanner Modal (Gemini 1.5 Flash Vision) */}
      <ReceiptScannerModal
        isOpen={isReceiptScannerOpen}
        onClose={() => setIsReceiptScannerOpen(false)}
        roommates={approvedMembers}
        activeUserId={currentUserProfile.id}
        onSaveExpense={handleAddExpense}
      />

      {/* Settings & Profile Modal */}
      <SettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        currentUser={currentUserProfile}
        currentGroup={activeGroup}
        isAdmin={isGroupAdmin}
        members={approvedMembers}
        balances={balances}
        settlements={settlements}
        simplifiedDebts={simplifiedDebts}
        totalExpensesCount={expenses.length}
        onUpdateCurrentUser={(updated) => setCurrentUserProfile(updated)}
        onRefreshGroupMembers={loadGroupData}
        onOpenInviteModal={() => {
          setIsSettingsModalOpen(false);
          setIsInviteModalOpen(true);
        }}
        onSignOut={handleSignOut}
        onOpenCreateOrJoinGroup={() => {
          setIsSettingsModalOpen(false);
          setIsGroupOnboardingOpen(true);
        }}
        onRemoveMember={handleRemoveMember}
        onLeaveGroup={handleLeaveGroup}
        onResetLedger={handleResetLedger}
        onConsolidateLedger={handleConsolidateLedger}
      />

      {/* Invite Modal */}
      <InviteModal
        isOpen={isInviteModalOpen}
        onClose={() => setIsInviteModalOpen(false)}
        group={activeGroup}
      />
    </div>
  );
}

export default App;
