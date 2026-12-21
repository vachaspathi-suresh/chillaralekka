// Supabase Edge Function: delete-account
// Securely deletes the authenticated user's account after enforcing:
// 1. No pending settlement requests involving the user
// 2. ₹0 net balance across every flat the user belongs to
// 3. Not the admin of any flat that still has other approved flatmates

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

function getCorsHeaders(req: Request): Record<string, string> {
  const allowedEnv = Deno.env.get("ALLOWED_ORIGIN")?.trim();
  const reqOrigin = (req.headers.get("Origin") || "").trim().replace(/\/+$/, "");

  let allowOrigin = "*";
  if (allowedEnv) {
    const allowedList = allowedEnv
      .split(",")
      .map((o) => o.trim().replace(/\/+$/, ""))
      .filter(Boolean);
    allowOrigin = allowedList.includes(reqOrigin) ? reqOrigin : allowedList[0];
  }

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function computeUserNetBalance(
  userId: string,
  expenses: any[],
  settlements: any[]
): number {
  let net = 0;

  for (const exp of expenses) {
    const amount = Number(exp.amount) || 0;
    if (exp.paid_by === userId) {
      net += amount;
    }

    const participants: string[] =
      Array.isArray(exp.split_among) && exp.split_among.length > 0
        ? exp.split_among
        : [exp.paid_by];

    if (participants.includes(userId)) {
      const isCustom =
        (exp.split_type === "CUSTOM" || exp.split_type === "EXACT") &&
        exp.exact_amounts &&
        exp.exact_amounts[userId] !== undefined;

      const share = isCustom
        ? Number(exp.exact_amounts[userId]) || 0
        : amount / participants.length;

      net -= share;
    }
  }

  for (const s of settlements) {
    if (s.status !== "CONFIRMED") continue;
    const amount = Number(s.amount) || 0;
    if (s.payer_id === userId) net += amount;
    if (s.receiver_id === userId) net -= amount;
  }

  return Math.round(net * 100) / 100;
}

serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed." }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: "Missing authorization header. Please log in first." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
      return new Response(
        JSON.stringify({ error: "Server configuration is incomplete." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Verify caller identity with user JWT
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const jwt = authHeader.replace(/^Bearer\s+/i, "");
    const { data: { user }, error: authError } = await userClient.auth.getUser(jwt);

    if (authError || !user) {
      return new Response(
        JSON.stringify({ error: "Unauthorized: invalid session token." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 1. Block if any PENDING settlement involves this user
    const { data: pendingSettlements, error: pendingErr } = await adminClient
      .from("settlements")
      .select("id")
      .eq("status", "PENDING")
      .or(`payer_id.eq.${user.id},receiver_id.eq.${user.id}`)
      .limit(1);

    if (pendingErr) throw pendingErr;
    if (pendingSettlements && pendingSettlements.length > 0) {
      return new Response(
        JSON.stringify({
          error: "Cannot delete account while pending payment approvals exist. Confirm or reject them first.",
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 2. Inspect all groups this user belongs to or created
    const { data: memberships, error: memErr } = await adminClient
      .from("group_members")
      .select("group_id, role, status, groups ( id, name, created_by )")
      .eq("user_id", user.id);

    if (memErr) throw memErr;

    const soleAdminGroupIds: string[] = [];

    for (const m of memberships || []) {
      const group = m.groups as any;
      if (!group?.id) continue;

      const isAdmin = group.created_by === user.id || (m.role === "ADMIN" && m.status === "APPROVED");

      // Check other approved members
      const { data: groupMembers, error: gmErr } = await adminClient
        .from("group_members")
        .select("user_id, status")
        .eq("group_id", group.id);

      if (gmErr) throw gmErr;

      const otherApproved = (groupMembers || []).filter(
        (gm: any) => gm.user_id !== user.id && gm.status === "APPROVED"
      );

      if (isAdmin && otherApproved.length > 0) {
        return new Response(
          JSON.stringify({
            error: `Transfer admin rights in "${group.name}" to another flatmate before deleting your account.`,
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Check net balance inside this group
      const [{ data: expenses, error: expErr }, { data: settlements, error: setErr }] = await Promise.all([
        adminClient
          .from("expenses")
          .select("amount, paid_by, split_among, split_type, exact_amounts")
          .eq("group_id", group.id),
        adminClient
          .from("settlements")
          .select("amount, payer_id, receiver_id, status")
          .eq("group_id", group.id),
      ]);

      if (expErr) throw expErr;
      if (setErr) throw setErr;

      const net = computeUserNetBalance(user.id, expenses || [], settlements || []);
      if (Math.abs(net) > 0.05) {
        const desc =
          net < 0
            ? `you still owe ₹${Math.abs(net).toFixed(2)}`
            : `you are still owed ₹${net.toFixed(2)}`;
        return new Response(
          JSON.stringify({
            error: `Cannot delete account: in "${group.name}", ${desc}. Settle all dues to ₹0 first.`,
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (isAdmin && otherApproved.length === 0) {
        soleAdminGroupIds.push(group.id);
      }
    }

    // 3. Clean up sole-member groups before deleting auth user
    for (const groupId of soleAdminGroupIds) {
      await adminClient.from("settlements").delete().eq("group_id", groupId);
      await adminClient.from("expenses").delete().eq("group_id", groupId);
      await adminClient.from("groups").delete().eq("id", groupId);
    }

    // 4. Permanently delete auth user (cascades profile & remaining memberships)
    const { error: deleteErr } = await adminClient.auth.admin.deleteUser(user.id);
    if (deleteErr) throw deleteErr;

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("[delete-account] Error:", err?.message || err);
    return new Response(
      JSON.stringify({ error: err?.message || "Failed to delete account." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
