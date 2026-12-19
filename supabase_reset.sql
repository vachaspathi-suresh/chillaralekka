-- =========================================================================
-- ChillaraLekka - DANGEROUS FACTORY RESET SCRIPT (OPT-IN ONLY)
--
-- WARNING: THIS PERMANENTLY DELETES ALL TABLES, DATA, AND ALL AUTH USERS!
-- Only run this when you intentionally want to wipe everything from scratch.
-- After running this, run `supabase_schema.sql` to recreate the schema.
-- =========================================================================

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP TRIGGER IF EXISTS trg_settlement_immutable_fields ON public.settlements;
DROP TRIGGER IF EXISTS trg_prevent_member_exit_with_pending ON public.group_members;
DROP TRIGGER IF EXISTS trg_prevent_profile_delete_with_pending ON public.profiles;

DROP FUNCTION IF EXISTS public.handle_new_user() CASCADE;
DROP FUNCTION IF EXISTS public.check_settlement_immutable_fields() CASCADE;
DROP FUNCTION IF EXISTS public.prevent_member_exit_with_pending() CASCADE;
DROP FUNCTION IF EXISTS public.prevent_profile_delete_with_pending() CASCADE;
DROP FUNCTION IF EXISTS public.join_group_by_invite(TEXT) CASCADE;
DROP FUNCTION IF EXISTS public.approve_group_member(UUID, UUID) CASCADE;
DROP FUNCTION IF EXISTS public.reject_group_member(UUID, UUID) CASCADE;
DROP FUNCTION IF EXISTS public.reset_group_ledger(UUID) CASCADE;
DROP FUNCTION IF EXISTS public.consolidate_group_ledger(UUID, JSONB) CASCADE;
DROP FUNCTION IF EXISTS public.is_group_admin(UUID) CASCADE;
DROP FUNCTION IF EXISTS public.is_member_of_group(UUID) CASCADE;
DROP FUNCTION IF EXISTS public.has_group_membership(UUID) CASCADE;
DROP FUNCTION IF EXISTS public.shares_group_with(UUID) CASCADE;

DROP TABLE IF EXISTS public.settlements CASCADE;
DROP TABLE IF EXISTS public.expenses CASCADE;
DROP TABLE IF EXISTS public.group_members CASCADE;
DROP TABLE IF EXISTS public.groups CASCADE;
DROP TABLE IF EXISTS public.profiles CASCADE;

-- Wipe all auth user logins & sessions
DELETE FROM auth.users;
