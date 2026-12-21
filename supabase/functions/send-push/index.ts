// Supabase Edge Function: send-push
// Dispatches encrypted Web Push notifications (Clean English + Deep Links)
// Triggered server-to-server by Supabase Database Webhooks using `x-webhook-secret`.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

type PreferenceKey = "payments_enabled" | "approvals_enabled" | "expenses_enabled";

interface PushMessage {
  recipientIds: string[];
  preferenceKey: PreferenceKey;
  title: string;
  body: string;
  url: string;
  tag: string;
}

interface WebhookPayload {
  type: "INSERT" | "UPDATE" | "DELETE";
  table: string;
  schema?: string;
  record: Record<string, any> | null;
  old_record?: Record<string, any> | null;
}

function formatINRShort(value: unknown): string {
  const num = Number(value) || 0;
  return `₹${Math.round(num).toLocaleString("en-IN")}`;
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function getProfileName(adminClient: any, userId: string | null | undefined): Promise<string> {
  if (!userId) return "Someone";
  const { data } = await adminClient
    .from("profiles")
    .select("name")
    .eq("id", userId)
    .maybeSingle();
  return data?.name?.trim() || "Someone";
}

async function getGroupInfo(
  adminClient: any,
  groupId: string | null | undefined
): Promise<{ name: string; createdBy: string | null }> {
  if (!groupId) return { name: "your flat", createdBy: null };
  const { data } = await adminClient
    .from("groups")
    .select("name, created_by")
    .eq("id", groupId)
    .maybeSingle();
  return {
    name: data?.name?.trim() || "your flat",
    createdBy: data?.created_by || null,
  };
}

function calculateUserShare(expense: Record<string, any>, userId: string): number {
  const amount = Number(expense.amount) || 0;
  const participants: string[] =
    Array.isArray(expense.split_among) && expense.split_among.length > 0
      ? expense.split_among
      : [];

  if (
    (expense.split_type === "CUSTOM" || expense.split_type === "EXACT") &&
    expense.exact_amounts &&
    expense.exact_amounts[userId] !== undefined
  ) {
    return Number(expense.exact_amounts[userId]) || 0;
  }

  return participants.length > 0 ? amount / participants.length : amount;
}

async function buildPushMessages(
  adminClient: any,
  payload: WebhookPayload
): Promise<PushMessage[]> {
  const { type, table, record, old_record } = payload;
  if (!record) return [];

  // 1. group_members: Join Request (PENDING) & Request Approved (PENDING -> APPROVED)
  if (table === "group_members") {
    const groupId = record.group_id as string;
    const memberId = record.user_id as string;
    const status = record.status as string;
    const oldStatus = old_record?.status as string | undefined;

    if (type === "INSERT" && status === "PENDING") {
      const [memberName, groupInfo, adminRowsRes] = await Promise.all([
        getProfileName(adminClient, memberId),
        getGroupInfo(adminClient, groupId),
        adminClient
          .from("group_members")
          .select("user_id")
          .eq("group_id", groupId)
          .eq("role", "ADMIN")
          .eq("status", "APPROVED"),
      ]);

      const adminIds = new Set<string>();
      if (groupInfo.createdBy) adminIds.add(groupInfo.createdBy);
      for (const row of adminRowsRes.data || []) {
        if (row.user_id) adminIds.add(row.user_id);
      }
      adminIds.delete(memberId);

      if (adminIds.size === 0) return [];
      return [
        {
          recipientIds: Array.from(adminIds),
          preferenceKey: "approvals_enabled",
          title: "Join Request",
          body: `${memberName} wants to join ${groupInfo.name}.`,
          url: `/?group=${encodeURIComponent(groupId)}&tab=expenses`,
          tag: `join-req-${groupId}-${memberId}`,
        },
      ];
    }

    if (type === "UPDATE" && oldStatus === "PENDING" && status === "APPROVED") {
      const groupInfo = await getGroupInfo(adminClient, groupId);
      return [
        {
          recipientIds: [memberId],
          preferenceKey: "approvals_enabled",
          title: "Request Approved",
          body: `Welcome to ${groupInfo.name}!`,
          url: `/?group=${encodeURIComponent(groupId)}&tab=expenses`,
          tag: `join-ok-${groupId}`,
        },
      ];
    }

    return [];
  }

  // 2. settlements: Marked Paid (PENDING), Confirmed, Rejected
  if (table === "settlements") {
    const groupId = record.group_id as string;
    const payerId = record.payer_id as string;
    const receiverId = record.receiver_id as string;
    const status = record.status as string;
    const oldStatus = old_record?.status as string | undefined;
    const amountText = formatINRShort(record.amount);
    const url = `/?group=${encodeURIComponent(groupId)}&tab=settlements`;

    if (type === "INSERT" && status === "PENDING") {
      const payerName = await getProfileName(adminClient, payerId);
      return [
        {
          recipientIds: [receiverId],
          preferenceKey: "payments_enabled",
          title: "Payment Confirmation Needed",
          body: `${payerName} marked ${amountText} paid. Tap to confirm.`,
          url,
          tag: `settlement-${record.id}`,
        },
      ];
    }

    if (type === "UPDATE" && oldStatus !== status) {
      if (status === "CONFIRMED") {
        const receiverName = await getProfileName(adminClient, receiverId);
        return [
          {
            recipientIds: [payerId],
            preferenceKey: "payments_enabled",
            title: "Payment Confirmed",
            body: `${receiverName} confirmed your ${amountText} payment.`,
            url,
            tag: `settlement-${record.id}`,
          },
        ];
      }

      if (status === "REJECTED") {
        const receiverName = await getProfileName(adminClient, receiverId);
        return [
          {
            recipientIds: [payerId],
            preferenceKey: "payments_enabled",
            title: "Payment Not Received",
            body: `${receiverName} marked your ${amountText} payment as not received.`,
            url,
            tag: `settlement-${record.id}`,
          },
        ];
      }
    }

    return [];
  }

  // 3. expenses: New Expense Added (skips Consolidate carry-forward entries)
  if (table === "expenses" && type === "INSERT") {
    const note = String(record.note || "");
    if (note.startsWith("Consolidated opening balance carried forward")) {
      return [];
    }

    const groupId = record.group_id as string;
    const paidBy = record.paid_by as string;
    const title = String(record.title || "Expense").slice(0, 60);
    const totalText = formatINRShort(record.amount);
    const participants: string[] = Array.isArray(record.split_among)
      ? record.split_among.filter((id: unknown): id is string => typeof id === "string" && id !== paidBy)
      : [];

    if (participants.length === 0) return [];

    const payerName = await getProfileName(adminClient, paidBy);
    const url = `/?group=${encodeURIComponent(groupId)}&tab=expenses`;

    // Individualized message so each flatmate sees their exact share
    return participants.map((uid) => {
      const shareText = formatINRShort(calculateUserShare(record, uid));
      return {
        recipientIds: [uid],
        preferenceKey: "expenses_enabled" as PreferenceKey,
        title: `New Expense: ${title}`,
        body: `${payerName} added ${totalText}. Your share: ${shareText}.`,
        url,
        tag: `expense-${record.id}`,
      };
    });
  }

  // 4. groups: Admin Transferred (`created_by` changed)
  if (table === "groups" && type === "UPDATE") {
    const oldAdminId = old_record?.created_by as string | undefined;
    const newAdminId = record.created_by as string | undefined;
    if (!newAdminId || oldAdminId === newAdminId) return [];

    const oldAdminName = await getProfileName(adminClient, oldAdminId);
    const groupName = String(record.name || "your flat");
    return [
      {
        recipientIds: [newAdminId],
        preferenceKey: "approvals_enabled",
        title: "You Are Now Flat Admin",
        body: `${oldAdminName} made you Admin of ${groupName}.`,
        url: `/?group=${encodeURIComponent(record.id)}&tab=roommates`,
        tag: `admin-transfer-${record.id}`,
      },
    ];
  }

  return [];
}

serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed." }), {
      status: 405,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Enforce server-to-server webhook secret
  const expectedSecret = (Deno.env.get("PUSH_WEBHOOK_SECRET") ?? "").trim();
  const providedSecret = (req.headers.get("x-webhook-secret") ?? "").trim();
  if (!expectedSecret || !providedSecret || !constantTimeEquals(expectedSecret, providedSecret)) {
    return new Response(JSON.stringify({ error: "Unauthorized webhook caller." }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const vapidPublicKey = (Deno.env.get("VAPID_PUBLIC_KEY") ?? "").trim();
  const vapidPrivateKey = (Deno.env.get("VAPID_PRIVATE_KEY") ?? "").trim();
  const vapidSubject = (Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@chillaralekka.app").trim();

  if (!supabaseUrl || !serviceRoleKey || !vapidPublicKey || !vapidPrivateKey) {
    return new Response(
      JSON.stringify({ error: "Push notification secrets are not fully configured." }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }

  webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

  try {
    const payload = (await req.json()) as WebhookPayload;
    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const messages = await buildPushMessages(adminClient, payload);
    if (messages.length === 0) {
      return new Response(JSON.stringify({ sent: 0, skipped: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Collect unique recipients across all messages
    const allRecipientIds = Array.from(new Set(messages.flatMap((m) => m.recipientIds)));

    // Fetch preferences & active subscriptions in parallel
    const [{ data: prefsData }, { data: subsData }] = await Promise.all([
      adminClient
        .from("notification_preferences")
        .select("user_id, payments_enabled, approvals_enabled, expenses_enabled")
        .in("user_id", allRecipientIds),
      adminClient
        .from("push_subscriptions")
        .select("id, user_id, endpoint, p256dh, auth")
        .in("user_id", allRecipientIds),
    ]);

    const prefsMap = new Map<string, Record<PreferenceKey, boolean>>();
    for (const row of prefsData || []) {
      prefsMap.set(row.user_id, {
        payments_enabled: row.payments_enabled ?? true,
        approvals_enabled: row.approvals_enabled ?? true,
        expenses_enabled: row.expenses_enabled ?? true,
      });
    }

    const subsByUser = new Map<string, any[]>();
    for (const sub of subsData || []) {
      const list = subsByUser.get(sub.user_id) || [];
      list.push(sub);
      subsByUser.set(sub.user_id, list);
    }

    let sentCount = 0;
    const deadSubIds: string[] = [];

    for (const msg of messages) {
      const notificationBody = JSON.stringify({
        title: msg.title,
        body: msg.body,
        url: msg.url,
        tag: msg.tag,
        icon: "/icon-192.png",
        badge: "/icon-192.png",
      });

      for (const userId of msg.recipientIds) {
        const userPrefs = prefsMap.get(userId);
        // Default to true if user hasn't explicitly turned a toggle off
        const isAllowed = userPrefs ? userPrefs[msg.preferenceKey] !== false : true;
        if (!isAllowed) continue;

        const userSubs = subsByUser.get(userId) || [];
        for (const sub of userSubs) {
          try {
            await webpush.sendNotification(
              {
                endpoint: sub.endpoint,
                keys: {
                  p256dh: sub.p256dh,
                  auth: sub.auth,
                },
              },
              notificationBody
            );
            sentCount++;
          } catch (pushErr: any) {
            const statusCode = pushErr?.statusCode;
            if (statusCode === 404 || statusCode === 410) {
              deadSubIds.push(sub.id);
            } else {
              console.warn("[send-push] Delivery error:", statusCode, pushErr?.message);
            }
          }
        }
      }
    }

    // Remove expired/unsubscribed device tokens
    if (deadSubIds.length > 0) {
      await adminClient.from("push_subscriptions").delete().in("id", deadSubIds);
    }

    return new Response(
      JSON.stringify({ sent: sentCount, cleaned: deadSubIds.length }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("[send-push] Handler error:", err?.message || err);
    return new Response(
      JSON.stringify({ error: err?.message || "Internal error dispatching push notifications." }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
});
