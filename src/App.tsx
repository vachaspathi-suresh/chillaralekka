import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
  lazy,
  Suspense,
} from "react";
import { ActivityLog, Roommate, Expense, Settlement, Group } from "./types";
import {
  calculateBalancesAndDebts,
  getMemberUnsettledStatus,
  checkExpenseModifiable,
} from "./utils/debtCalculator";
import { sanitizeNote, validateSettlementData } from "./utils/security";
import { parsePushDeepLink } from "./utils/pushNotifications";
import { Header } from "./components/Header";
import { HeroDuesBanner } from "./components/HeroDuesBanner";
import { PendingApprovalsBar } from "./components/PendingApprovalsBar";
import { TabsNavigation, TabType } from "./components/TabsNavigation";
import { ExpenseList } from "./components/ExpenseList";
import { SettlementsView } from "./components/SettlementsView";
import { RoommatesView } from "./components/RoommatesView";
import { AuthScreen } from "./components/AuthScreen";
import { GroupOnboardingScreen } from "./components/GroupOnboardingScreen";
import { useFeedback } from "./components/feedbackContext";

// Lazy-load secondary views & modals to keep the initial JS bundle small and fast
const AnalyticsView = lazy(() =>
  import("./components/AnalyticsView").then((m) => ({
    default: m.AnalyticsView,
  })),
);
const AddExpenseModal = lazy(() =>
  import("./components/AddExpenseModal").then((m) => ({
    default: m.AddExpenseModal,
  })),
);
const ReceiptScannerModal = lazy(() =>
  import("./components/ReceiptScannerModal").then((m) => ({
    default: m.ReceiptScannerModal,
  })),
);
const SettingsModal = lazy(() =>
  import("./components/SettingsModal").then((m) => ({
    default: m.SettingsModal,
  })),
);
const InviteModal = lazy(() =>
  import("./components/InviteModal").then((m) => ({
    default: m.InviteModal,
  })),
);
const ResetPasswordModal = lazy(() =>
  import("./components/ResetPasswordModal").then((m) => ({
    default: m.ResetPasswordModal,
  })),
);
import {
  getSupabaseClient,
  getSupabaseConfig,
  getCurrentUserProfile,
  fetchUserGroups,
  fetchGroupMembers,
  fetchActivityLogs,
  approveGroupMember,
  rejectGroupMember,
  removeMemberFromGroup,
  joinGroupByInviteCode,
  resetGroupLedger,
  consolidateGroupLedger,
  transferGroupAdmin,
  deleteGroup,
  deleteMyAccount,
} from "./lib/supabase";
import {
  Smartphone,
  Download,
  Loader2,
  Camera,
  RotateCcw,
  LogOut,
} from "lucide-react";
import type { User } from "@supabase/supabase-js";

export function App() {
  const { toast, confirmDialog } = useFeedback();

  // 1. Supabase Config State
  const [isDbConfigured] = useState(() => getSupabaseConfig().isConfigured);

  // 2. Auth State
  const [user, setUser] = useState<User | null>(null);
  const [currentUserProfile, setCurrentUserProfile] = useState<Roommate | null>(
    null,
  );
  const currentUserProfileRef = useRef<Roommate | null>(null);
  useEffect(() => {
    currentUserProfileRef.current = currentUserProfile;
  }, [currentUserProfile]);
  const [authLoading, setAuthLoading] = useState(() => isDbConfigured);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(false);

  // 3. Group State
  const [userGroups, setUserGroups] = useState<Group[]>([]);
  const userGroupsRef = useRef<Group[]>([]);
  useEffect(() => {
    userGroupsRef.current = userGroups;
  }, [userGroups]);
  const [activeGroup, setActiveGroup] = useState<Group | null>(null);
  const [groupsLoading, setGroupsLoading] = useState(true);
  const [groupMembers, setGroupMembers] = useState<Roommate[]>([]);
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [isGroupOnboardingOpen, setIsGroupOnboardingOpen] = useState(false);

  // 4. Data State
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [dataLoading, setDataLoading] = useState(false);

  // 5. Navigation & UI State (supports deep-link ?tab= from push notifications)
  const [activeTab, setActiveTab] = useState<TabType>(() => {
    const { tab } = parsePushDeepLink(window.location.search);
    return tab || "expenses";
  });
  const [isAddExpenseModalOpen, setIsAddExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [isReceiptScannerOpen, setIsReceiptScannerOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);

  // 6. Invite code from URL (e.g. ?invite=FLAT-4029) & Push deep-link cleanup
  const [urlInviteCode, setUrlInviteCode] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("invite");
  });

  // Apply initial ?group=<id>&tab=<tab> push deep-link once and clean URL
  useEffect(() => {
    const { groupId, tab } = parsePushDeepLink(window.location.search);
    if (!groupId && !tab) return;

    if (groupId) {
      localStorage.setItem("chillara_active_group_id", groupId);
    }

    const params = new URLSearchParams(window.location.search);
    params.delete("group");
    params.delete("tab");
    const nextSearch = params.toString();
    window.history.replaceState(
      {},
      "",
      `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`,
    );
  }, []);

  // Handle push notification clicks while the app is already open
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type !== "NAVIGATE_FROM_PUSH" || !event.data?.url) return;
      try {
        const targetUrl = new URL(event.data.url, window.location.origin);
        const { groupId, tab } = parsePushDeepLink(targetUrl.search);
        if (tab) {
          setActiveTab(tab);
        }
        if (groupId) {
          localStorage.setItem("chillara_active_group_id", groupId);
          const matching = userGroupsRef.current.find((g) => g.id === groupId);
          if (matching) {
            setActiveGroup(matching);
            setIsGroupOnboardingOpen(false);
          }
        }
      } catch {
        // Ignore malformed URLs
      }
    };
    navigator.serviceWorker.addEventListener("message", handleSwMessage);
    return () =>
      navigator.serviceWorker.removeEventListener("message", handleSwMessage);
  }, []);

  // PWA Install Prompt
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [showPwaBanner, setShowPwaBanner] = useState(false);

  useEffect(() => {
    const handler = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setShowPwaBanner(true);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const handleInstallPwa = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") setShowPwaBanner(false);
    setDeferredPrompt(null);
  };

  // 7. Initialize Auth Listener
  useEffect(() => {
    if (!isDbConfigured) return;

    const supabase = getSupabaseClient();
    if (!supabase) return;

    // Check active session
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user || null);
      if (session?.user) {
        getCurrentUserProfile(session.user).then((p) =>
          setCurrentUserProfile(p),
        );
      }
      setAuthLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === "TOKEN_REFRESHED") {
        // Just token refresh, user hasn't changed! Keep existing state intact.
        return;
      }
      if (event === "PASSWORD_RECOVERY") {
        setIsPasswordRecovery(true);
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
        setIsPasswordRecovery(false);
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
          window.history.replaceState({}, "", newUrl);
          setUrlInviteCode(null);
          localStorage.setItem("chillara_active_group_id", joinRes.group.id);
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
                role: joinRes.isPending === false ? "ADMIN" : "MEMBER",
                status: joinRes.isPending === false ? "APPROVED" : "PENDING",
              },
            ]);
          }
        }
      }

      const groups = await fetchUserGroups(user.id);
      setUserGroups(groups);

      if (groups.length > 0) {
        // Pick stored or first group
        const savedGroupId = localStorage.getItem("chillara_active_group_id");
        const found = groups.find((g) => g.id === savedGroupId) || groups[0];
        setActiveGroup((prev) => {
          if (prev?.id === found?.id) return prev;
          return found;
        });
        localStorage.setItem("chillara_active_group_id", found.id);
      } else {
        setActiveGroup(null);
      }
    } catch (err) {
      console.error("Error in loadUserGroups:", err);
    } finally {
      setGroupsLoading(false);
    }
  }, [user, urlInviteCode]);

  useEffect(() => {
    if (!user || !isDbConfigured) return;
    const timer = window.setTimeout(() => {
      void loadUserGroups();
    }, 0);
    return () => window.clearTimeout(timer);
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
      .from("expenses")
      .select(
        "id, group_id, title, amount, category, paid_by, split_among, split_type, exact_amounts, items, date, note, created_at",
      )
      .eq("group_id", activeGroup.id)
      .order("date", { ascending: false });

    if (expData) {
      const mapped = expData.map((e: any) => ({
        id: e.id,
        groupId: e.group_id,
        title: e.title,
        amount: parseFloat(e.amount),
        category: e.category,
        paidBy: e.paid_by,
        splitAmong: e.split_among || [],
        splitType: e.split_type || "EQUAL",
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
      .from("settlements")
      .select(
        "id, group_id, payer_id, receiver_id, amount, status, note, created_at, settled_at",
      )
      .eq("group_id", activeGroup.id)
      .order("created_at", { ascending: false });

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

  const refreshActivityLogs = useCallback(async () => {
    if (!activeGroup) return;
    const logs = await fetchActivityLogs(activeGroup.id, 100);
    setActivityLogs(logs);
  }, [activeGroup]);

  const loadGroupData = useCallback(async () => {
    if (!activeGroup) return;
    setDataLoading(true);

    try {
      await Promise.all([
        refreshMembers(),
        refreshExpenses(),
        refreshSettlements(),
        refreshActivityLogs(),
      ]);
    } catch (err) {
      console.error("Error loading group data:", err);
    } finally {
      setDataLoading(false);
    }
  }, [
    activeGroup,
    refreshMembers,
    refreshExpenses,
    refreshSettlements,
    refreshActivityLogs,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadGroupData();
    }, 0);

    if (!activeGroup) {
      return () => window.clearTimeout(timer);
    }
    const supabase = getSupabaseClient();
    if (!supabase) {
      return () => window.clearTimeout(timer);
    }

    // Granular Realtime subscriptions: each event only refetches its own table
    const channel = supabase
      .channel(`group_${activeGroup.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "expenses",
          filter: `group_id=eq.${activeGroup.id}`,
        },
        () => refreshExpenses(),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "settlements",
          filter: `group_id=eq.${activeGroup.id}`,
        },
        () => refreshSettlements(),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "group_members",
          filter: `group_id=eq.${activeGroup.id}`,
        },
        () => loadGroupData(),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "activity_logs",
          filter: `group_id=eq.${activeGroup.id}`,
        },
        () => refreshActivityLogs(),
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "groups",
          filter: `id=eq.${activeGroup.id}`,
        },
        (payload) => {
          const updated = payload.new as Group;
          if (updated?.id) {
            setActiveGroup((prev) =>
              prev?.id === updated.id ? { ...prev, ...updated } : prev,
            );
            setUserGroups((prev) =>
              prev.map((g) => (g.id === updated.id ? { ...g, ...updated } : g)),
            );
          }
        },
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "groups",
          filter: `id=eq.${activeGroup.id}`,
        },
        () => {
          localStorage.removeItem("chillara_active_group_id");
          setActiveGroup(null);
          loadUserGroups();
        },
      )
      // Realtime listener for member profile changes (name, avatar, upi_id, phone)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "profiles" },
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
                      upi_id:
                        updated.upi_id !== undefined
                          ? updated.upi_id
                          : m.upi_id,
                      phone:
                        updated.phone !== undefined ? updated.phone : m.phone,
                    }
                  : m,
              ),
            );
            setCurrentUserProfile((prev) =>
              prev && prev.id === updated.id
                ? {
                    ...prev,
                    name: updated.name || prev.name,
                    nickname: updated.nickname || prev.nickname,
                    avatar: updated.avatar || prev.avatar,
                    upi_id:
                      updated.upi_id !== undefined
                        ? updated.upi_id
                        : prev.upi_id,
                    phone:
                      updated.phone !== undefined ? updated.phone : prev.phone,
                  }
                : prev,
            );
          }
        },
      )
      .subscribe();

    return () => {
      window.clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [
    activeGroup,
    loadGroupData,
    loadUserGroups,
    refreshExpenses,
    refreshSettlements,
    refreshActivityLogs,
  ]);

  // 10. Calculations & Active Members
  const approvedMembers = useMemo(() => {
    return groupMembers.filter((m) => m.status !== "PENDING");
  }, [groupMembers]);

  const pendingMembers = useMemo(() => {
    return groupMembers.filter((m) => m.status === "PENDING");
  }, [groupMembers]);

  const isGroupAdmin = useMemo(() => {
    if (!activeGroup || !currentUserProfile) return false;
    if (activeGroup.created_by === currentUserProfile.id) return true;
    const myRecord = groupMembers.find((m) => m.id === currentUserProfile.id);
    return myRecord?.role === "ADMIN";
  }, [activeGroup, currentUserProfile, groupMembers]);

  const memberIds = useMemo(
    () => approvedMembers.map((m) => m.id),
    [approvedMembers],
  );

  const { balances, simplifiedDebts } = useMemo(() => {
    return calculateBalancesAndDebts(memberIds, expenses, settlements);
  }, [memberIds, expenses, settlements]);

  const activeUserBalance = currentUserProfile
    ? balances[currentUserProfile.id]
    : undefined;

  const pendingApprovalsCount = useMemo(() => {
    return settlements.filter((s) => s.status === "PENDING").length;
  }, [settlements]);

  // Member Approval Handlers for Admin
  const handleApproveMember = async (memberId: string) => {
    if (!activeGroup) return;
    const res = await approveGroupMember(activeGroup.id, memberId);
    if (res.success) {
      toast.success("Flatmate approved and added to the ledger!");
      await loadGroupData();
    } else {
      toast.error(
        res.error || "Please check admin permissions.",
        "Failed to approve flatmate",
      );
    }
  };

  const handleRejectMember = async (memberId: string) => {
    if (!activeGroup) return;
    const ok = await confirmDialog({
      title: "Decline Join Request?",
      message: "Are you sure you want to decline this flatmate join request?",
      confirmLabel: "Decline",
      tone: "danger",
    });
    if (!ok) return;

    const res = await rejectGroupMember(activeGroup.id, memberId);
    if (res.success) {
      toast.info("Join request declined.");
      await loadGroupData();
    } else {
      toast.error(
        res.error || "Please check admin permissions.",
        "Failed to decline join request",
      );
    }
  };

  // 11. Actions
  const handleAddExpense = async (
    newExpenseData: Omit<Expense, "id" | "createdAt">,
  ) => {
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

    let { error } = await supabase.from("expenses").insert(payload);

    // If database table doesn't have the "items" column yet, retry without items
    if (
      error &&
      error.message?.toLowerCase().includes('column "items" does not exist') &&
      payload.items
    ) {
      delete payload.items;
      const retry = await supabase.from("expenses").insert(payload);
      error = retry.error;
    }

    if (error) {
      toast.error(error.message, "Could not save expense");
    } else {
      toast.success("Expense added!");
      loadGroupData();
    }
  };

  const handleUpdateExpense = async (
    id: string,
    updatedData: Omit<Expense, "id" | "createdAt">,
  ) => {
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
      isGroupAdmin,
    );

    if (!check.canModify) {
      toast.warning(
        check.reason || "This expense is locked.",
        "Cannot edit expense",
      );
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
      .from("expenses")
      .update(payload)
      .eq("id", id);

    if (
      error &&
      error.message?.toLowerCase().includes('column "items" does not exist') &&
      payload.items
    ) {
      delete payload.items;
      const retry = await supabase
        .from("expenses")
        .update(payload)
        .eq("id", id);
      error = retry.error;
    }

    if (error) {
      toast.error(error.message, "Failed to update expense");
    } else {
      toast.success("Expense updated!");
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
      isGroupAdmin,
    );

    if (!check.canModify) {
      toast.warning(
        `${check.reason}\n\nTo clean old records, use 'Reset Ledger' or 'Consolidate & Carry Forward' in Flat Settings.`,
        "Cannot delete expense",
      );
      return;
    }

    // Save current state for rollback
    const previousExpenses = [...expenses];

    // Optimistic UI update
    setExpenses((prev) => prev.filter((e) => e.id !== id));

    try {
      const { data, error } = await supabase
        .from("expenses")
        .delete()
        .eq("id", id)
        .select();

      if (error) {
        throw error;
      }

      if (!data || data.length === 0) {
        throw new Error(
          "Expense could not be deleted. You might not have permission to delete this expense.",
        );
      }

      // Sync all group data & balances
      await loadGroupData();
    } catch (err: any) {
      console.error("Failed to delete expense:", err);
      toast.error(err.message || "Unknown error", "Could not delete expense");
      // Rollback optimistic removal
      setExpenses(previousExpenses);
      await loadGroupData();
    }
  };

  const handleResetLedger = async () => {
    if (!activeGroup || !currentUserProfile) return;

    if (!isGroupAdmin) {
      throw new Error("Only the Flat Admin can reset the ledger.");
    }

    const res = await resetGroupLedger(activeGroup.id);
    if (!res.success) {
      throw new Error(res.error || "Failed to reset ledger.");
    }

    await loadGroupData();
    toast.success(
      `Ledger for "${activeGroup.name}" reset! Everyone starts clean at ₹0.`,
      "Clean Slate Complete",
    );
  };

  const handleConsolidateLedger = async () => {
    if (!activeGroup || !currentUserProfile) return;

    if (!isGroupAdmin) {
      throw new Error("Only the Flat Admin can consolidate the ledger.");
    }

    const todayStr = new Date().toISOString().split("T")[0];
    const carryForwards = simplifiedDebts.map((debt) => {
      const debtor = groupMembers.find((m) => m.id === debt.from);
      const creditor = groupMembers.find((m) => m.id === debt.to);
      return {
        title: `Carry Forward: ${debtor?.name || "Flatmate"} owes ${creditor?.name || "Flatmate"}`,
        amount: Math.round(debt.amount * 100) / 100,
        category: "other",
        paid_by: debt.to,
        split_among: [debt.from],
        date: todayStr,
        note: "Consolidated opening balance carried forward from previous cycle",
      };
    });

    const res = await consolidateGroupLedger(activeGroup.id, carryForwards);
    if (!res.success) {
      throw new Error(res.error || "Failed to consolidate ledger.");
    }

    await loadGroupData();
    toast.success(
      `Past history archived and ${res.insertedCount ?? carryForwards.length} carry-forward records created.`,
      "Ledger Consolidated",
    );
  };

  const handleTransferAdmin = async (newAdminUserId: string) => {
    if (!activeGroup || !currentUserProfile) return;
    if (!isGroupAdmin) {
      throw new Error("Only the current Flat Admin can transfer admin rights.");
    }

    const res = await transferGroupAdmin(activeGroup.id, newAdminUserId);
    if (!res.success) {
      throw new Error(res.error || "Failed to transfer admin rights.");
    }

    const newAdmin = groupMembers.find((m) => m.id === newAdminUserId);
    setActiveGroup((prev) =>
      prev ? { ...prev, created_by: newAdminUserId } : prev,
    );
    await loadUserGroups();
    await loadGroupData();
    toast.success(
      `${newAdmin?.name || "Flatmate"} is now the Flat Admin.`,
      "Admin Transferred",
    );
  };

  const handleDeleteFlat = async () => {
    if (!activeGroup || !currentUserProfile) return;
    if (!isGroupAdmin) {
      throw new Error("Only the Flat Admin can delete this flat.");
    }

    const deletedName = activeGroup.name;
    const res = await deleteGroup(activeGroup.id);
    if (!res.success) {
      throw new Error(res.error || "Failed to delete flat.");
    }

    localStorage.removeItem("chillara_active_group_id");
    setActiveGroup(null);
    setExpenses([]);
    setSettlements([]);
    setGroupMembers([]);
    await loadUserGroups();
    toast.success(
      `"${deletedName}" has been permanently deleted.`,
      "Flat Deleted",
    );
  };

  const handleDeleteAccount = async () => {
    const res = await deleteMyAccount();
    if (!res.success) {
      throw new Error(res.error || "Failed to delete account.");
    }

    const supabase = getSupabaseClient();
    if (supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
    localStorage.removeItem("chillara_active_group_id");
    setUser(null);
    setCurrentUserProfile(null);
    setActiveGroup(null);
    setUserGroups([]);
    setGroupMembers([]);
    setExpenses([]);
    setSettlements([]);
    setIsSettingsModalOpen(false);
    toast.success("Your account has been permanently deleted.");
  };

  const handleRequestSettlement = async (
    payerId: string,
    receiverId: string,
    amount: number,
    note?: string,
  ) => {
    if (!activeGroup || !currentUserProfile) return;

    const check = validateSettlementData({
      payerId,
      receiverId,
      amount,
      currentUserId: currentUserProfile.id,
      mode: "REQUEST",
    });

    if (!check.valid) {
      toast.warning(check.error || "Invalid settlement parameters.");
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) return;

    const { error } = await supabase.from("settlements").insert({
      group_id: activeGroup.id,
      payer_id: payerId,
      receiver_id: receiverId,
      amount: check.cleanAmount,
      status: "PENDING",
      note: sanitizeNote(note),
    });

    if (error) {
      toast.error(error.message, "Could not request settlement");
    } else {
      toast.success("Payment confirmation request sent!");
      loadGroupData();
    }
  };

  const handleDirectSettle = async (
    payerId: string,
    receiverId: string,
    amount: number,
    note?: string,
  ) => {
    if (!activeGroup || !currentUserProfile) return;

    const check = validateSettlementData({
      payerId,
      receiverId,
      amount,
      currentUserId: currentUserProfile.id,
      mode: "DIRECT",
    });

    if (!check.valid) {
      toast.warning(check.error || "Invalid settlement parameters.");
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) return;

    const { error } = await supabase.from("settlements").insert({
      group_id: activeGroup.id,
      payer_id: payerId,
      receiver_id: receiverId,
      amount: check.cleanAmount,
      status: "CONFIRMED",
      note: sanitizeNote(note),
      settled_at: new Date().toISOString(),
    });

    if (error) {
      toast.error(error.message, "Could not confirm settlement");
    } else {
      toast.success("Settlement recorded as confirmed!");
      loadGroupData();
    }
  };

  const handleConfirmSettlement = async (settlementId: string) => {
    if (!currentUserProfile) return;
    const target = settlements.find((s) => s.id === settlementId);
    if (target && target.receiverId !== currentUserProfile.id) {
      toast.warning("Only the receiver can confirm this payment.");
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) return;

    const { error } = await supabase
      .from("settlements")
      .update({
        status: "CONFIRMED",
        settled_at: new Date().toISOString(),
      })
      .eq("id", settlementId);

    if (error) {
      toast.error(error.message, "Could not confirm settlement");
    } else {
      toast.success("Payment confirmed! Balance updated.");
      loadGroupData();
    }
  };

  const handleRejectSettlement = async (settlementId: string) => {
    if (!currentUserProfile) return;
    const target = settlements.find((s) => s.id === settlementId);
    if (target && target.receiverId !== currentUserProfile.id) {
      toast.warning("Only the receiver can reject this payment.");
      return;
    }

    const supabase = getSupabaseClient();
    if (!supabase) return;

    const { error } = await supabase
      .from("settlements")
      .update({ status: "REJECTED" })
      .eq("id", settlementId);

    if (error) {
      toast.error(error.message, "Could not reject settlement");
    } else {
      toast.info("Payment marked as not received.");
      loadGroupData();
    }
  };

  const handleRemoveMember = async (memberId: string, memberName: string) => {
    if (!activeGroup) return;

    // Restriction: Cannot remove member if debts/credits remain or pending approvals exist
    const status = getMemberUnsettledStatus(memberId, balances, settlements);
    if (!status.canLeave) {
      toast.warning(
        status.reason || "Settle all dues first.",
        `Cannot remove ${memberName}`,
      );
      return;
    }

    const ok = await confirmDialog({
      title: `Remove ${memberName}?`,
      message: `Are you sure you want to remove ${memberName} from "${activeGroup.name}"? Their account has ₹0 dues.`,
      confirmLabel: "Remove Member",
      tone: "danger",
    });
    if (!ok) return;

    const res = await removeMemberFromGroup(activeGroup.id, memberId);
    if (res.success) {
      toast.success(`${memberName} removed from "${activeGroup.name}".`);
      loadGroupData();
    } else {
      toast.error(res.error || "Please try again.", "Failed to remove member");
    }
  };

  const handleLeaveGroup = async () => {
    if (!activeGroup || !currentUserProfile) return;

    // Creator / Admin logic
    if (isGroupAdmin) {
      if (approvedMembers.length <= 1) {
        // Enforce debts check even for sole member
        const status = getMemberUnsettledStatus(
          currentUserProfile.id,
          balances,
          settlements,
        );
        if (!status.canLeave) {
          toast.warning(
            status.reason || "Settle all dues first.",
            "Cannot exit flat",
          );
          return;
        }

        const ok = await confirmDialog({
          title: `Delete "${activeGroup.name}"?`,
          message: `You are the admin and sole member in "${activeGroup.name}". Do you want to leave and permanently delete this flat?`,
          confirmLabel: "Leave & Delete Flat",
          tone: "danger",
        });
        if (!ok) return;

        const res = await deleteGroup(activeGroup.id);
        if (res.success) {
          localStorage.removeItem("chillara_active_group_id");
          setActiveGroup(null);
          await loadUserGroups();
          setIsSettingsModalOpen(false);
          toast.success(`"${activeGroup.name}" deleted.`);
        } else {
          toast.error(
            res.error || "Please try again.",
            "Failed to delete flat",
          );
        }
        return;
      } else {
        toast.warning(
          "Transfer admin rights to another flatmate in Flat Management before exiting.",
        );
        return;
      }
    }

    // Restriction: Cannot exit flat if debts/credits remain
    const status = getMemberUnsettledStatus(
      currentUserProfile.id,
      balances,
      settlements,
    );
    if (!status.canLeave) {
      toast.warning(
        status.reason || "Settle all dues first.",
        "Cannot exit flat",
      );
      return;
    }

    const ok = await confirmDialog({
      title: `Exit "${activeGroup.name}"?`,
      message:
        "Your dues are 100% settled. Are you sure you want to leave this flat?",
      confirmLabel: "Exit Flat",
      tone: "danger",
    });
    if (!ok) return;

    const res = await removeMemberFromGroup(
      activeGroup.id,
      currentUserProfile.id,
    );
    if (res.success) {
      localStorage.removeItem("chillara_active_group_id");
      setActiveGroup(null);
      await loadUserGroups();
      setIsSettingsModalOpen(false);
      toast.success(`You left "${activeGroup.name}".`);
    } else {
      toast.error(res.error || "Please try again.", "Failed to exit group");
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
          <h2 className="text-lg font-bold text-white">
            Database Not Configured
          </h2>
          <p className="text-xs text-slate-400">
            Please configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in
            your environment (.env).
          </p>
        </div>
      </div>
    );
  }

  // 2. Loading Auth & Group State (Only during initial bootstrap when no group is loaded yet)
  if (
    authLoading ||
    (user && groupsLoading && !activeGroup && userGroups.length === 0)
  ) {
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

  // 2.5 Password Recovery Mode (from email reset link)
  if (isPasswordRecovery) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#0B0F19] flex items-center justify-center">
            <Loader2 className="w-7 h-7 animate-spin text-amber-400" />
          </div>
        }
      >
        <ResetPasswordModal
          onComplete={() => {
            setIsPasswordRecovery(false);
            toast.success("Password updated successfully!");
          }}
          onCancel={async () => {
            window.history.replaceState({}, "", window.location.pathname);
            setIsPasswordRecovery(false);
            await handleSignOut();
          }}
        />
      </Suspense>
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
        onCancel={
          activeGroup ? () => setIsGroupOnboardingOpen(false) : undefined
        }
        onGroupSelected={(group, isPendingJoin = false) => {
          setActiveGroup(group);
          localStorage.setItem("chillara_active_group_id", group.id);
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
                role: isPendingJoin ? "MEMBER" : "ADMIN",
                status: isPendingJoin ? "PENDING" : "APPROVED",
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
  const activeUserMembership = groupMembers.find(
    (m) => m.id === currentUserProfile.id,
  );
  const isAwaitingApproval = activeUserMembership?.status === "PENDING";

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
            <h2 className="text-xl font-bold text-white mt-2">
              Waiting for Flat Admin
            </h2>
            <p className="text-xs text-slate-300 mt-1">
              You joined{" "}
              <strong className="text-amber-300">{activeGroup.name}</strong>{" "}
              using an invite link. The flat admin needs to approve your join
              request before you can access the flat ledger.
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
                const ok = await confirmDialog({
                  title: "Cancel Join Request?",
                  message: "Cancel this pending request to join the flat?",
                  confirmLabel: "Cancel Request",
                  tone: "danger",
                });
                if (!ok) return;

                const res = await removeMemberFromGroup(
                  activeGroup.id,
                  currentUserProfile.id,
                );
                if (res.success) {
                  setActiveGroup(null);
                  localStorage.removeItem("chillara_active_group_id");
                  setIsGroupOnboardingOpen(true);
                  loadUserGroups();
                  toast.info("Join request cancelled.");
                } else {
                  toast.error(
                    res.error || "Please try again.",
                    "Could not cancel join request",
                  );
                }
              }}
              className="w-full py-2.5 px-4 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 font-bold text-xs transition-all border border-rose-500/20 active:scale-95"
            >
              Cancel Join Request
            </button>

            <button
              onClick={() => {
                setActiveGroup(null);
                localStorage.removeItem("chillara_active_group_id");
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
          localStorage.setItem("chillara_active_group_id", group.id);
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
                role: isPendingJoin ? "MEMBER" : "ADMIN",
                status: isPendingJoin ? "PENDING" : "APPROVED",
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
            <span>
              Install ChillaraLekka on your home screen for quick daily access!
            </span>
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
        isAdmin={isGroupAdmin}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
        onOpenInvite={() => setIsInviteModalOpen(true)}
        onSwitchGroup={() => setIsGroupOnboardingOpen(true)}
      />

      {/* Hero Dues Banner (Personalized for logged in user) */}
      <HeroDuesBanner
        activeUser={currentUserProfile}
        balance={activeUserBalance}
        onGoToSettle={() => setActiveTab("settlements")}
        onAddExpense={() => {
          setEditingExpense(null);
          setIsAddExpenseModalOpen(true);
        }}
      />

      {/* Two-Way Handshake & Admin Join Approvals Bar */}
      <PendingApprovalsBar
        pendingSettlements={settlements.filter((s) => s.status === "PENDING")}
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
            {activeTab === "expenses" && (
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

            {activeTab === "settlements" && (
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

            {activeTab === "analytics" && (
              <Suspense
                fallback={
                  <div className="py-12 flex items-center justify-center">
                    <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
                  </div>
                }
              >
                <AnalyticsView
                  groupName={activeGroup.name}
                  expenses={expenses}
                  roommates={approvedMembers}
                  balances={balances}
                  activityLogs={activityLogs}
                />
              </Suspense>
            )}

            {activeTab === "roommates" && (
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

      {/* Lazy-Loaded Modals */}
      <Suspense fallback={null}>
        {isAddExpenseModalOpen && (
          <AddExpenseModal
            key={editingExpense?.id ?? "new-expense"}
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
        )}

        {isReceiptScannerOpen && (
          <ReceiptScannerModal
            isOpen={isReceiptScannerOpen}
            onClose={() => setIsReceiptScannerOpen(false)}
            roommates={approvedMembers}
            activeUserId={currentUserProfile.id}
            onSaveExpense={handleAddExpense}
          />
        )}

        {isSettingsModalOpen && (
          <SettingsModal
            isOpen={isSettingsModalOpen}
            onClose={() => setIsSettingsModalOpen(false)}
            currentUser={currentUserProfile}
            currentUserEmail={user.email}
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
            onTransferAdmin={handleTransferAdmin}
            onDeleteFlat={handleDeleteFlat}
            onDeleteAccount={handleDeleteAccount}
          />
        )}

        {isInviteModalOpen && (
          <InviteModal
            isOpen={isInviteModalOpen}
            onClose={() => setIsInviteModalOpen(false)}
            group={activeGroup}
          />
        )}
      </Suspense>
    </div>
  );
}

export default App;
