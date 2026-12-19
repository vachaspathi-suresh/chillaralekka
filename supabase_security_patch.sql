-- =========================================================================
-- ChillaraLekka - Incremental Security & Atomic RPC Patch
-- Safe to run on an EXISTING database (does NOT drop tables or delete data).
-- Run this in Supabase Dashboard -> SQL Editor -> New Query.
-- =========================================================================

-- 1. Remove duplicate index (UNIQUE(group_id, user_id) already indexes it)
DROP INDEX IF EXISTS public.idx_group_members_group_user;

-- Ensure valid role constraint exists
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_group_members_valid_role') THEN
        ALTER TABLE public.group_members ADD CONSTRAINT chk_group_members_valid_role CHECK (role IN ('ADMIN', 'MEMBER'));
    END IF;
END $$;

-- 2. Pin search_path on all SECURITY DEFINER & trigger functions
CREATE OR REPLACE FUNCTION public.is_member_of_group(target_group_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.group_members
        WHERE group_id = target_group_id AND user_id = auth.uid() AND status = 'APPROVED'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.has_group_membership(target_group_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.group_members
        WHERE group_id = target_group_id
          AND user_id = auth.uid()
          AND status IN ('APPROVED', 'PENDING')
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.is_group_admin(target_group_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.groups
        WHERE id = target_group_id AND created_by = auth.uid()
    ) OR EXISTS (
        SELECT 1 FROM public.group_members
        WHERE group_id = target_group_id AND user_id = auth.uid() AND role = 'ADMIN' AND status = 'APPROVED'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.shares_group_with(target_user_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.group_members gm1
        JOIN public.group_members gm2 ON gm1.group_id = gm2.group_id
        WHERE gm1.user_id = auth.uid()
          AND gm2.user_id = target_user_id
          AND gm1.status IN ('APPROVED', 'PENDING')
          AND gm2.status IN ('APPROVED', 'PENDING')
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.profiles (id, name, nickname, avatar, upi_id, phone)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
        COALESCE(NEW.raw_user_meta_data->>'nickname', 'Roomie'),
        COALESCE(NEW.raw_user_meta_data->>'avatar', '😎'),
        COALESCE(NEW.raw_user_meta_data->>'upi_id', ''),
        COALESCE(NEW.raw_user_meta_data->>'phone', '')
    )
    ON CONFLICT (id) DO UPDATE
    SET name = EXCLUDED.name;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Prevent changing status after a settlement is CONFIRMED or REJECTED
CREATE OR REPLACE FUNCTION public.check_settlement_immutable_fields()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.amount <> NEW.amount
       OR OLD.payer_id <> NEW.payer_id
       OR OLD.receiver_id <> NEW.receiver_id
       OR OLD.group_id <> NEW.group_id THEN
        RAISE EXCEPTION 'Financial properties (amount, payer, receiver, group) of a settlement cannot be altered.';
    END IF;

    IF OLD.status IN ('CONFIRMED', 'REJECTED') AND NEW.status <> OLD.status THEN
        RAISE EXCEPTION 'Confirmed or rejected settlements cannot change status.';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.prevent_member_exit_with_pending()
RETURNS TRIGGER AS $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM public.settlements
        WHERE group_id = OLD.group_id
          AND (payer_id = OLD.user_id OR receiver_id = OLD.user_id)
          AND status = 'PENDING'
    ) THEN
        RAISE EXCEPTION 'Cannot exit or remove flatmate while pending settlements are awaiting confirmation.';
    END IF;
    RETURN OLD;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.prevent_profile_delete_with_pending()
RETURNS TRIGGER AS $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM public.settlements
        WHERE (payer_id = OLD.id OR receiver_id = OLD.id)
          AND status = 'PENDING'
    ) THEN
        RAISE EXCEPTION 'Cannot delete account while pending settlements are awaiting confirmation.';
    END IF;
    RETURN OLD;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

-- 3. Harden RPC functions with auth.uid() checks & pinned search_path
CREATE OR REPLACE FUNCTION public.join_group_by_invite(invite_code_input TEXT)
RETURNS jsonb AS $$
DECLARE
    target_group public.groups%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    SELECT * INTO target_group
    FROM public.groups
    WHERE upper(trim(invite_code)) = upper(trim(invite_code_input))
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invalid invite code. Flat not found.';
    END IF;

    INSERT INTO public.group_members (group_id, user_id, role, status)
    VALUES (target_group.id, auth.uid(), 'MEMBER', 'PENDING')
    ON CONFLICT (group_id, user_id) DO UPDATE
    SET status = 'PENDING'
    WHERE public.group_members.status = 'REJECTED';

    RETURN to_jsonb(target_group);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.approve_group_member(target_group_id UUID, target_user_id UUID)
RETURNS jsonb AS $$
DECLARE
    updated_member public.group_members%ROWTYPE;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    IF NOT public.is_group_admin(target_group_id) THEN
        RAISE EXCEPTION 'Only flat admins can approve members.';
    END IF;

    UPDATE public.group_members
    SET status = 'APPROVED'
    WHERE group_id = target_group_id AND user_id = target_user_id
    RETURNING * INTO updated_member;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Member join request not found.';
    END IF;

    RETURN to_jsonb(updated_member);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.reject_group_member(target_group_id UUID, target_user_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    IF NOT (public.is_group_admin(target_group_id) OR auth.uid() = target_user_id) THEN
        RAISE EXCEPTION 'Permission denied to remove member.';
    END IF;

    DELETE FROM public.group_members
    WHERE group_id = target_group_id AND user_id = target_user_id;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- 4. Atomic Ledger Reset & Consolidate RPCs
CREATE OR REPLACE FUNCTION public.reset_group_ledger(target_group_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
    unsettled_count INTEGER;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    IF NOT public.is_group_admin(target_group_id) THEN
        RAISE EXCEPTION 'Only the Flat Admin can reset the ledger.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.settlements
        WHERE group_id = target_group_id AND status = 'PENDING'
    ) THEN
        RAISE EXCEPTION 'Cannot reset ledger while pending settlements are awaiting confirmation.';
    END IF;

    WITH expense_credits AS (
        SELECT e.paid_by AS user_id, e.amount AS delta
        FROM public.expenses e
        WHERE e.group_id = target_group_id
    ),
    expense_debits AS (
        SELECT
            participant.user_id,
            -CASE
                WHEN e.split_type IN ('CUSTOM', 'EXACT')
                     AND e.exact_amounts IS NOT NULL
                     AND e.exact_amounts ? participant.user_id::text
                THEN (e.exact_amounts->>participant.user_id::text)::numeric
                ELSE e.amount / participant.participant_count
            END AS delta
        FROM public.expenses e
        CROSS JOIN LATERAL (
            SELECT
                (elem #>> '{}')::uuid AS user_id,
                GREATEST(jsonb_array_length(
                    CASE
                        WHEN jsonb_typeof(e.split_among) = 'array' AND jsonb_array_length(e.split_among) > 0
                        THEN e.split_among
                        ELSE jsonb_build_array(e.paid_by::text)
                    END
                ), 1) AS participant_count
            FROM jsonb_array_elements(
                CASE
                    WHEN jsonb_typeof(e.split_among) = 'array' AND jsonb_array_length(e.split_among) > 0
                    THEN e.split_among
                    ELSE jsonb_build_array(e.paid_by::text)
                END
            ) AS elem
        ) AS participant
        WHERE e.group_id = target_group_id
    ),
    settlement_deltas AS (
        SELECT s.payer_id AS user_id, s.amount AS delta
        FROM public.settlements s
        WHERE s.group_id = target_group_id AND s.status = 'CONFIRMED'
        UNION ALL
        SELECT s.receiver_id AS user_id, -s.amount AS delta
        FROM public.settlements s
        WHERE s.group_id = target_group_id AND s.status = 'CONFIRMED'
    ),
    net_balances AS (
        SELECT user_id, ROUND(SUM(delta), 2) AS net_balance
        FROM (
            SELECT * FROM expense_credits
            UNION ALL
            SELECT * FROM expense_debits
            UNION ALL
            SELECT * FROM settlement_deltas
        ) all_deltas
        GROUP BY user_id
    )
    SELECT COUNT(*) INTO unsettled_count
    FROM net_balances
    WHERE ABS(net_balance) > 0.05;

    IF unsettled_count > 0 THEN
        RAISE EXCEPTION 'All flat balances must be settled (₹0 dues) before resetting the ledger.';
    END IF;

    DELETE FROM public.expenses WHERE group_id = target_group_id;
    DELETE FROM public.settlements WHERE group_id = target_group_id;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.consolidate_group_ledger(target_group_id UUID, carry_forwards JSONB DEFAULT '[]'::jsonb)
RETURNS INTEGER AS $$
DECLARE
    entry JSONB;
    inserted_count INTEGER := 0;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    IF NOT public.is_group_admin(target_group_id) THEN
        RAISE EXCEPTION 'Only the Flat Admin can consolidate the ledger.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.settlements
        WHERE group_id = target_group_id AND status = 'PENDING'
    ) THEN
        RAISE EXCEPTION 'Please confirm or reject pending settlements before consolidating the ledger.';
    END IF;

    IF carry_forwards IS NOT NULL AND jsonb_typeof(carry_forwards) <> 'array' THEN
        RAISE EXCEPTION 'carry_forwards must be a JSON array.';
    END IF;

    DELETE FROM public.expenses WHERE group_id = target_group_id;
    DELETE FROM public.settlements WHERE group_id = target_group_id;

    IF carry_forwards IS NOT NULL AND jsonb_array_length(carry_forwards) > 0 THEN
        FOR entry IN SELECT * FROM jsonb_array_elements(carry_forwards)
        LOOP
            INSERT INTO public.expenses (
                group_id,
                title,
                amount,
                category,
                paid_by,
                split_among,
                split_type,
                date,
                note
            )
            VALUES (
                target_group_id,
                COALESCE(NULLIF(trim(entry->>'title'), ''), 'Carry Forward Balance'),
                ROUND((entry->>'amount')::numeric, 2),
                COALESCE(NULLIF(trim(entry->>'category'), ''), 'other'),
                (entry->>'paid_by')::uuid,
                COALESCE(entry->'split_among', '[]'::jsonb),
                'EQUAL',
                COALESCE((entry->>'date')::date, CURRENT_DATE),
                COALESCE(entry->>'note', 'Consolidated opening balance carried forward from previous cycle')
            );
            inserted_count := inserted_count + 1;
        END LOOP;
    END IF;

    RETURN inserted_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- 5. Tighten RLS Policies
DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
CREATE POLICY "Users can update their own profile"
ON public.profiles FOR UPDATE TO authenticated
USING (auth.uid() = id)
WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Admins can update their groups" ON public.groups;
CREATE POLICY "Admins can update their groups"
ON public.groups FOR UPDATE TO authenticated
USING (public.is_group_admin(id))
WITH CHECK (public.is_group_admin(id));

-- Block direct self-joining as ADMIN/APPROVED; only group creator can insert self as ADMIN/APPROVED
DROP POLICY IF EXISTS "Users can join groups" ON public.group_members;
DROP POLICY IF EXISTS "Group creator can add self as admin" ON public.group_members;
CREATE POLICY "Group creator can add self as admin"
ON public.group_members FOR INSERT TO authenticated
WITH CHECK (
    auth.uid() = user_id
    AND role = 'ADMIN'
    AND status = 'APPROVED'
    AND EXISTS (
        SELECT 1 FROM public.groups g
        WHERE g.id = group_id AND g.created_by = auth.uid()
    )
);

DROP POLICY IF EXISTS "Payer or admin can update expenses" ON public.expenses;
CREATE POLICY "Payer or admin can update expenses"
ON public.expenses FOR UPDATE TO authenticated
USING (paid_by = auth.uid() OR public.is_group_admin(group_id))
WITH CHECK (paid_by = auth.uid() OR public.is_group_admin(group_id));

-- Restrict settlement updates to PENDING -> CONFIRMED/REJECTED only
DROP POLICY IF EXISTS "Receivers can update settlements" ON public.settlements;
DROP POLICY IF EXISTS "Receivers can update pending settlements" ON public.settlements;
CREATE POLICY "Receivers can update pending settlements"
ON public.settlements FOR UPDATE TO authenticated
USING (
    auth.uid() = receiver_id
    AND public.is_member_of_group(group_id)
    AND status = 'PENDING'
)
WITH CHECK (
    auth.uid() = receiver_id
    AND public.is_member_of_group(group_id)
    AND status IN ('CONFIRMED', 'REJECTED')
);

-- 6. Revoke excessive anon/public grants
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL ROUTINES IN SCHEMA public FROM anon, PUBLIC;

GRANT USAGE ON SCHEMA public TO postgres, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO postgres, service_role;

GRANT EXECUTE ON FUNCTION public.is_member_of_group(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_group_membership(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_group_admin(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.shares_group_with(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.join_group_by_invite(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_group_member(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_group_member(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reset_group_ledger(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.consolidate_group_ledger(UUID, JSONB) TO authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON ROUTINES FROM anon, PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO postgres, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres, service_role;
