import { createClient, SupabaseClient, User } from '@supabase/supabase-js';
import { Group, GroupMember, Roommate } from '../types';

export const getSupabaseConfig = () => {
  const url = (import.meta.env.VITE_SUPABASE_URL || '').trim();
  const key = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
  return { url, key, isConfigured: Boolean(url && key) };
};

let clientInstance: SupabaseClient | null = null;

export const getSupabaseClient = (): SupabaseClient | null => {
  const { url, key, isConfigured } = getSupabaseConfig();
  if (!isConfigured) return null;

  if (!clientInstance) {
    try {
      clientInstance = createClient(url, key, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      });
    } catch (err) {
      console.error('Supabase initialization error:', err);
      return null;
    }
  }

  return clientInstance;
};

// ==========================================
// AUTH & PROFILE HELPERS
// ==========================================

export async function getCurrentUserProfile(user: User): Promise<Roommate | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', user.id)
    .single();

  if (error || !data) {
    // Fallback: create profile if trigger missed
    const newProfile: Roommate = {
      id: user.id,
      name: user.user_metadata?.name || user.email?.split('@')[0] || 'Roomie',
      nickname: user.user_metadata?.nickname || 'Roomie',
      avatar: user.user_metadata?.avatar || '😎',
      upi_id: user.user_metadata?.upi_id || '',
      phone: user.user_metadata?.phone || '',
    };
    await supabase.from('profiles').upsert(newProfile);
    return newProfile;
  }

  return data as Roommate;
}

export async function updateProfile(userId: string, updates: Partial<Roommate>): Promise<boolean> {
  const supabase = getSupabaseClient();
  if (!supabase) return false;

  const { error } = await supabase
    .from('profiles')
    .update(updates)
    .eq('id', userId);

  return !error;
}

// ==========================================
// GROUP & INVITE HELPERS
// ==========================================

function generateInviteCode(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const array = new Uint8Array(8);
  crypto.getRandomValues(array);
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += chars[array[i] % chars.length];
  }
  return `FLAT-${code}`;
}

export async function createGroup(name: string, userId: string): Promise<{ group: Group | null; error?: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { group: null, error: 'Database client not connected' };

  const inviteCode = generateInviteCode();

  // 1. Insert group
  const { data: groupData, error: groupErr } = await supabase
    .from('groups')
    .insert({
      name: name.trim(),
      invite_code: inviteCode,
      created_by: userId,
    })
    .select()
    .single();

  if (groupErr || !groupData) {
    console.error('Error creating group:', groupErr);
    return { group: null, error: groupErr?.message || 'Could not create group' };
  }

  // 2. Add creator as APPROVED ADMIN in group_members
  const { error: memberErr } = await supabase
    .from('group_members')
    .insert({
      group_id: groupData.id,
      user_id: userId,
      role: 'ADMIN',
      status: 'APPROVED',
    });

  if (memberErr) {
    console.error('Error adding admin to group_members:', memberErr);
    // Clean up orphaned group best-effort
    await supabase.from('groups').delete().eq('id', groupData.id);
    return { group: null, error: memberErr.message || 'Could not add you as admin of the new flat.' };
  }

  return { group: groupData as Group };
}

export async function joinGroupByInviteCode(
  inviteCode: string,
  userId: string
): Promise<{ success: boolean; group?: Group; isPending?: boolean; error?: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { success: false, error: 'Database not connected' };

  const cleanCode = inviteCode.trim().toUpperCase();

  // Strategy 1: Secure atomic RPC (enforces invite code + PENDING status without exposing groups table)
  try {
    const { data: rpcData, error: rpcErr } = await supabase.rpc('join_group_by_invite', {
      invite_code_input: cleanCode,
    });

    if (!rpcErr && rpcData) {
      const joinedGroup = rpcData as Group;
      // Check actual membership status so already-approved members aren't optimistically marked PENDING
      const { data: membership } = await supabase
        .from('group_members')
        .select('status')
        .eq('group_id', joinedGroup.id)
        .eq('user_id', userId)
        .maybeSingle();

      return {
        success: true,
        group: joinedGroup,
        isPending: membership?.status !== 'APPROVED',
      };
    }
    if (rpcErr) {
      console.warn('join_group_by_invite RPC notice:', rpcErr);
      // Return application error message directly unless RPC function itself is missing
      if (!rpcErr.message.includes('function') && rpcErr.code !== 'PGRST202') {
        return { success: false, error: rpcErr.message };
      }
    }
  } catch (err: any) {
    console.warn('join_group_by_invite RPC exception:', err);
    if (err?.message && !err.message.includes('function') && err?.code !== 'PGRST202') {
      return { success: false, error: err.message };
    }
  }

  // Strategy 2: Direct query fallback (only if RPC isn't deployed yet).
  // Never downgrades an already-APPROVED member back to PENDING.
  const { data: group, error: findErr } = await supabase
    .from('groups')
    .select('*')
    .eq('invite_code', cleanCode)
    .single();

  if (findErr || !group) {
    return { success: false, error: 'Invalid invite code. Ask your admin for the correct link!' };
  }

  const { data: existingMember } = await supabase
    .from('group_members')
    .select('status')
    .eq('group_id', group.id)
    .eq('user_id', userId)
    .maybeSingle();

  if (existingMember) {
    if (existingMember.status === 'REJECTED') {
      const { error: reapplyErr } = await supabase
        .from('group_members')
        .update({ status: 'PENDING' })
        .eq('group_id', group.id)
        .eq('user_id', userId)
        .eq('status', 'REJECTED');
      if (reapplyErr) {
        return { success: false, error: reapplyErr.message };
      }
      return { success: true, group: group as Group, isPending: true };
    }
    return {
      success: true,
      group: group as Group,
      isPending: existingMember.status !== 'APPROVED',
    };
  }

  // No existing membership row -> insert as PENDING awaiting Admin approval
  const { error: joinErr } = await supabase
    .from('group_members')
    .insert({
      group_id: group.id,
      user_id: userId,
      role: 'MEMBER',
      status: 'PENDING',
    });

  if (joinErr) {
    return { success: false, error: joinErr.message };
  }

  return { success: true, group: group as Group, isPending: true };
}

export async function fetchUserGroups(userId: string): Promise<Group[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];

  // Strategy 1: Direct query on groups table (RLS allows groups created by or joined by the user)
  try {
    const { data: directGroups, error: directErr } = await supabase
      .from('groups')
      .select('*')
      .order('created_at', { ascending: false });

    if (!directErr && directGroups && directGroups.length > 0) {
      return directGroups as Group[];
    }
    if (directErr) {
      console.warn('Direct groups query notice:', directErr.message);
    }
  } catch (e) {
    console.warn('Direct groups query exception:', e);
  }

  // Strategy 2: Join through group_members
  const { data, error } = await supabase
    .from('group_members')
    .select('group_id, status, groups (*)')
    .eq('user_id', userId)
    .neq('status', 'REJECTED');

  if (error) {
    console.error('fetchUserGroups error:', error.message);
    return [];
  }

  if (!data) return [];

  return data
    .map((item: any) => item.groups)
    .filter(Boolean) as Group[];
}

export async function fetchGroupMembers(groupId: string): Promise<Roommate[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from('group_members')
    .select('role, status, user_id, profiles (*)')
    .eq('group_id', groupId);

  if (error || !data) return [];

  return data.map((item: any) => {
    const p = item.profiles;
    return {
      id: item.user_id,
      name: p?.name || 'Roomie',
      nickname: p?.nickname || 'Roomie',
      avatar: p?.avatar || '😎',
      upi_id: p?.upi_id || '',
      phone: p?.phone || '',
      role: item.role as 'ADMIN' | 'MEMBER',
      status: (item.status as 'PENDING' | 'APPROVED') || 'APPROVED',
    };
  });
}

export async function approveGroupMember(
  groupId: string,
  memberUserId: string
): Promise<{ success: boolean; error?: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { success: false, error: 'Database not connected' };

  // Strategy 1: Secure atomic RPC (bypasses RLS recursion)
  try {
    const { data, error } = await supabase.rpc('approve_group_member', {
      target_group_id: groupId,
      target_user_id: memberUserId,
    });

    if (!error && data) {
      return { success: true };
    }
    if (error && error.code !== 'PGRST202' && !error.message.includes('function')) {
      console.error('approve_group_member RPC error:', error);
      return { success: false, error: error.message };
    }
  } catch (err: any) {
    if (err?.code !== 'PGRST202' && !err?.message?.includes('function')) {
      console.error('approve_group_member RPC exception:', err);
      return { success: false, error: err.message };
    }
  }

  // Strategy 2: Direct update fallback
  const { error } = await supabase
    .from('group_members')
    .update({ status: 'APPROVED' })
    .eq('group_id', groupId)
    .eq('user_id', memberUserId);

  if (error) {
    console.error('Error approving member in group_members:', error);
    return { success: false, error: error.message };
  }

  return { success: true };
}

export async function rejectGroupMember(
  groupId: string,
  memberUserId: string
): Promise<{ success: boolean; error?: string }> {
  return removeMemberFromGroup(groupId, memberUserId);
}

export async function removeMemberFromGroup(
  groupId: string,
  memberUserId: string
): Promise<{ success: boolean; error?: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { success: false, error: 'Database not connected' };

  // Strategy 1: Secure atomic RPC
  try {
    const { data, error } = await supabase.rpc('reject_group_member', {
      target_group_id: groupId,
      target_user_id: memberUserId,
    });

    if (!error && data) {
      return { success: true };
    }
    if (error && error.code !== 'PGRST202' && !error.message.includes('function')) {
      console.error('reject_group_member RPC error:', error);
      return { success: false, error: error.message };
    }
  } catch (err: any) {
    if (err?.code !== 'PGRST202' && !err?.message?.includes('function')) {
      console.error('reject_group_member RPC exception:', err);
      return { success: false, error: err.message };
    }
  }

  // Strategy 2: Direct delete fallback
  const { error } = await supabase
    .from('group_members')
    .delete()
    .eq('group_id', groupId)
    .eq('user_id', memberUserId);

  if (error) {
    console.error('Error removing group member:', error);
    return { success: false, error: error.message };
  }

  return { success: true };
}

// ==========================================
// ATOMIC LEDGER MAINTENANCE RPCS
// ==========================================

export async function resetGroupLedger(
  groupId: string
): Promise<{ success: boolean; error?: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { success: false, error: 'Database not connected' };

  const { error } = await supabase.rpc('reset_group_ledger', {
    target_group_id: groupId,
  });

  if (error) {
    if (error.code === 'PGRST202' || error.message.includes('function')) {
      return {
        success: false,
        error: 'Atomic reset RPC is not installed yet. Please run supabase_security_patch.sql in Supabase SQL Editor.',
      };
    }
    return { success: false, error: error.message };
  }

  return { success: true };
}

export interface CarryForwardEntry {
  title: string;
  amount: number;
  category: string;
  paid_by: string;
  split_among: string[];
  date: string;
  note: string;
}

export async function consolidateGroupLedger(
  groupId: string,
  carryForwards: CarryForwardEntry[]
): Promise<{ success: boolean; insertedCount?: number; error?: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { success: false, error: 'Database not connected' };

  const { data, error } = await supabase.rpc('consolidate_group_ledger', {
    target_group_id: groupId,
    carry_forwards: carryForwards,
  });

  if (error) {
    if (error.code === 'PGRST202' || error.message.includes('function')) {
      return {
        success: false,
        error: 'Atomic consolidate RPC is not installed yet. Please run supabase_security_patch.sql in Supabase SQL Editor.',
      };
    }
    return { success: false, error: error.message };
  }

  return { success: true, insertedCount: typeof data === 'number' ? data : carryForwards.length };
}
