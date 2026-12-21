-- =========================================================================
-- ChillaraLekka - Safe, Non-Destructive Production Schema
-- Safe to run on a fresh database or re-run idempotently without losing data.
--
-- WARNING: If you explicitly want to wipe all tables and users, use
--          `supabase_reset.sql` instead.
--          If your database already exists and you only want the latest
--          security & atomic RPC fixes, run `supabase_security_patch.sql`.
-- =========================================================================

-- Enable UUID / crypto extension
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- =========================================================================
-- STEP 1: TABLES (IF NOT EXISTS)
-- =========================================================================

-- 1. Profiles Table (linked to Supabase Auth)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    nickname TEXT DEFAULT 'Roomie',
    avatar TEXT DEFAULT '😎',
    upi_id TEXT,
    phone TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 2. Groups Table (Households / Flats)
CREATE TABLE IF NOT EXISTS public.groups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    invite_code TEXT UNIQUE NOT NULL,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 3. Group Members Table (Includes status column for Flat Admin Approval)
CREATE TABLE IF NOT EXISTS public.group_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'MEMBER', -- 'ADMIN' or 'MEMBER'
    status TEXT NOT NULL DEFAULT 'APPROVED', -- 'PENDING', 'APPROVED', 'REJECTED'
    joined_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(group_id, user_id)
);

-- 4. Expenses Table (Group Scoped with receipt items support)
CREATE TABLE IF NOT EXISTS public.expenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    amount NUMERIC(10, 2) NOT NULL,
    category TEXT NOT NULL DEFAULT 'other',
    paid_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    split_among JSONB NOT NULL DEFAULT '[]'::jsonb,
    split_type TEXT NOT NULL DEFAULT 'EQUAL',
    exact_amounts JSONB,
    items JSONB,
    date DATE NOT NULL DEFAULT CURRENT_DATE,
    note TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 5. Settlements Table (Two-Way Handshake)
CREATE TABLE IF NOT EXISTS public.settlements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
    payer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    receiver_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    amount NUMERIC(10, 2) NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING', -- 'PENDING', 'CONFIRMED', 'REJECTED'
    note TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    settled_at TIMESTAMP WITH TIME ZONE
);

-- =========================================================================
-- STEP 2: CONSTRAINTS & PERFORMANCE INDEXES
-- =========================================================================

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_expenses_amount_positive') THEN
        ALTER TABLE public.expenses ADD CONSTRAINT chk_expenses_amount_positive CHECK (amount > 0 AND amount <= 10000000);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_expenses_title_not_empty') THEN
        ALTER TABLE public.expenses ADD CONSTRAINT chk_expenses_title_not_empty CHECK (char_length(trim(title)) > 0 AND char_length(title) <= 200);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_settlements_amount_positive') THEN
        ALTER TABLE public.settlements ADD CONSTRAINT chk_settlements_amount_positive CHECK (amount > 0 AND amount <= 10000000);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_settlements_distinct_parties') THEN
        ALTER TABLE public.settlements ADD CONSTRAINT chk_settlements_distinct_parties CHECK (payer_id <> receiver_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_settlements_valid_status') THEN
        ALTER TABLE public.settlements ADD CONSTRAINT chk_settlements_valid_status CHECK (status IN ('PENDING', 'CONFIRMED', 'REJECTED'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_group_members_valid_status') THEN
        ALTER TABLE public.group_members ADD CONSTRAINT chk_group_members_valid_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED'));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_group_members_valid_role') THEN
        ALTER TABLE public.group_members ADD CONSTRAINT chk_group_members_valid_role CHECK (role IN ('ADMIN', 'MEMBER'));
    END IF;
END $$;

-- UNIQUE(group_id, user_id) already creates an index on (group_id, user_id)
CREATE INDEX IF NOT EXISTS idx_group_members_user_group ON public.group_members(user_id, group_id);
CREATE INDEX IF NOT EXISTS idx_groups_invite_code ON public.groups(invite_code);
CREATE INDEX IF NOT EXISTS idx_expenses_group_date ON public.expenses(group_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_settlements_group_status ON public.settlements(group_id, status);

-- =========================================================================
-- STEP 3: RLS HELPER FUNCTIONS (SECURITY DEFINER + pinned search_path)
-- =========================================================================

-- Check approved group membership without RLS recursion
CREATE OR REPLACE FUNCTION public.is_member_of_group(target_group_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.group_members
        WHERE group_id = target_group_id AND user_id = auth.uid() AND status = 'APPROVED'
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, pg_temp;

-- Check any active group membership (APPROVED or PENDING) without RLS recursion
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

-- Check if caller is an admin of the group without RLS recursion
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

-- Check if caller shares any group with target user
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

-- =========================================================================
-- STEP 4: TRIGGERS & SECURITY FUNCTIONS
-- =========================================================================

-- Automatically create profile on Auth signup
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

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Prevent altering financial details or finalized status of a settlement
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

DROP TRIGGER IF EXISTS trg_settlement_immutable_fields ON public.settlements;
CREATE TRIGGER trg_settlement_immutable_fields
    BEFORE UPDATE ON public.settlements
    FOR EACH ROW EXECUTE FUNCTION public.check_settlement_immutable_fields();

-- Helper: Compute a single user's net balance inside a group
CREATE OR REPLACE FUNCTION public.get_user_group_net_balance(target_group_id UUID, target_user_id UUID)
RETURNS NUMERIC AS $$
DECLARE
    total_delta NUMERIC := 0;
BEGIN
    WITH expense_credits AS (
        SELECT e.amount AS delta
        FROM public.expenses e
        WHERE e.group_id = target_group_id AND e.paid_by = target_user_id
    ),
    expense_debits AS (
        SELECT
            -CASE
                WHEN e.split_type IN ('CUSTOM', 'EXACT')
                     AND e.exact_amounts IS NOT NULL
                     AND e.exact_amounts ? target_user_id::text
                THEN (e.exact_amounts->>target_user_id::text)::numeric
                ELSE e.amount / GREATEST(jsonb_array_length(
                    CASE
                        WHEN jsonb_typeof(e.split_among) = 'array' AND jsonb_array_length(e.split_among) > 0
                        THEN e.split_among
                        ELSE jsonb_build_array(e.paid_by::text)
                    END
                ), 1)
            END AS delta
        FROM public.expenses e
        WHERE e.group_id = target_group_id
          AND (
              (jsonb_typeof(e.split_among) = 'array' AND jsonb_array_length(e.split_among) > 0 AND e.split_among ? target_user_id::text)
              OR ((jsonb_typeof(e.split_among) <> 'array' OR jsonb_array_length(e.split_among) = 0) AND e.paid_by = target_user_id)
          )
    ),
    settlement_deltas AS (
        SELECT s.amount AS delta
        FROM public.settlements s
        WHERE s.group_id = target_group_id AND s.status = 'CONFIRMED' AND s.payer_id = target_user_id
        UNION ALL
        SELECT -s.amount AS delta
        FROM public.settlements s
        WHERE s.group_id = target_group_id AND s.status = 'CONFIRMED' AND s.receiver_id = target_user_id
    )
    SELECT COALESCE(ROUND(SUM(delta), 2), 0) INTO total_delta
    FROM (
        SELECT * FROM expense_credits
        UNION ALL
        SELECT * FROM expense_debits
        UNION ALL
        SELECT * FROM settlement_deltas
    ) all_deltas;

    RETURN total_delta;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, pg_temp;

-- Prevent removing a flatmate if active pending settlements OR non-zero balance exist
CREATE OR REPLACE FUNCTION public.prevent_member_exit_with_pending()
RETURNS TRIGGER AS $$
DECLARE
    member_net NUMERIC := 0;
BEGIN
    IF EXISTS (
        SELECT 1 FROM public.settlements
        WHERE group_id = OLD.group_id
          AND (payer_id = OLD.user_id OR receiver_id = OLD.user_id)
          AND status = 'PENDING'
    ) THEN
        RAISE EXCEPTION 'Cannot exit or remove flatmate while pending settlements are awaiting confirmation.';
    END IF;

    member_net := public.get_user_group_net_balance(OLD.group_id, OLD.user_id);
    IF ABS(member_net) > 0.05 THEN
        RAISE EXCEPTION 'Cannot exit or remove flatmate with unsettled balance (₹%). Settle all dues to ₹0 first.', member_net;
    END IF;

    RETURN OLD;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_prevent_member_exit_with_pending ON public.group_members;
CREATE TRIGGER trg_prevent_member_exit_with_pending
    BEFORE DELETE ON public.group_members
    FOR EACH ROW EXECUTE FUNCTION public.prevent_member_exit_with_pending();

-- Prevent profile/account deletion while pending settlements OR non-zero balance exist
CREATE OR REPLACE FUNCTION public.prevent_profile_delete_with_pending()
RETURNS TRIGGER AS $$
DECLARE
    gm_row RECORD;
    member_net NUMERIC := 0;
BEGIN
    IF EXISTS (
        SELECT 1 FROM public.settlements
        WHERE (payer_id = OLD.id OR receiver_id = OLD.id)
          AND status = 'PENDING'
    ) THEN
        RAISE EXCEPTION 'Cannot delete account while pending settlements are awaiting confirmation.';
    END IF;

    FOR gm_row IN SELECT group_id FROM public.group_members WHERE user_id = OLD.id
    LOOP
        member_net := public.get_user_group_net_balance(gm_row.group_id, OLD.id);
        IF ABS(member_net) > 0.05 THEN
            RAISE EXCEPTION 'Cannot delete account with unsettled balance (₹%). Settle all dues to ₹0 first.', member_net;
        END IF;
    END LOOP;

    RETURN OLD;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_prevent_profile_delete_with_pending ON public.profiles;
CREATE TRIGGER trg_prevent_profile_delete_with_pending
    BEFORE DELETE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.prevent_profile_delete_with_pending();

-- =========================================================================
-- STEP 5: SECURE ATOMIC RPC FUNCTIONS
-- =========================================================================

-- Join group by invite code (always inserts as PENDING; never downgrades APPROVED)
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

-- Approve a flatmate join request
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

-- Reject / remove a flatmate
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

-- Atomic RPC: Reset group ledger (Admin only, requires ₹0 dues & no pending settlements)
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

    -- Verify every member's net balance is within ±0.05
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

-- Atomic RPC: Consolidate group ledger & insert carry-forward opening balances in one transaction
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

-- Atomic RPC: Transfer group admin role to another approved member
CREATE OR REPLACE FUNCTION public.transfer_group_admin(target_group_id UUID, new_admin_user_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    IF NOT public.is_group_admin(target_group_id) THEN
        RAISE EXCEPTION 'Only the current Flat Admin can transfer admin rights.';
    END IF;

    IF new_admin_user_id = auth.uid() THEN
        RAISE EXCEPTION 'Choose a different flatmate to transfer admin rights to.';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.group_members
        WHERE group_id = target_group_id
          AND user_id = new_admin_user_id
          AND status = 'APPROVED'
    ) THEN
        RAISE EXCEPTION 'New admin must be an approved member of this flat.';
    END IF;

    UPDATE public.groups
    SET created_by = new_admin_user_id
    WHERE id = target_group_id;

    UPDATE public.group_members
    SET role = 'ADMIN'
    WHERE group_id = target_group_id AND user_id = new_admin_user_id;

    UPDATE public.group_members
    SET role = 'MEMBER'
    WHERE group_id = target_group_id AND user_id = auth.uid();

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Atomic RPC: Delete a flat (Admin only, requires ₹0 dues & zero pending settlements)
CREATE OR REPLACE FUNCTION public.delete_group(target_group_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
    unsettled_count INTEGER;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required.';
    END IF;

    IF NOT public.is_group_admin(target_group_id) THEN
        RAISE EXCEPTION 'Only the Flat Admin can delete this flat.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.settlements
        WHERE group_id = target_group_id AND status = 'PENDING'
    ) THEN
        RAISE EXCEPTION 'Cannot delete flat while pending settlements are awaiting confirmation.';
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
        RAISE EXCEPTION 'All flat balances must be settled (₹0 dues) before deleting this flat.';
    END IF;

    DELETE FROM public.settlements WHERE group_id = target_group_id;
    DELETE FROM public.expenses WHERE group_id = target_group_id;
    DELETE FROM public.groups WHERE id = target_group_id;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- =========================================================================
-- STEP 6: ROW LEVEL SECURITY (RLS) POLICIES
-- =========================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settlements ENABLE ROW LEVEL SECURITY;

-- 1. Profiles Policies
DROP POLICY IF EXISTS "Users can only view their own profile and flatmates" ON public.profiles;
CREATE POLICY "Users can only view their own profile and flatmates"
ON public.profiles FOR SELECT TO authenticated
USING (
    id = auth.uid() OR public.shares_group_with(id)
);

DROP POLICY IF EXISTS "Users can insert their own profile" ON public.profiles;
CREATE POLICY "Users can insert their own profile"
ON public.profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
CREATE POLICY "Users can update their own profile"
ON public.profiles FOR UPDATE TO authenticated
USING (auth.uid() = id)
WITH CHECK (auth.uid() = id);

-- 2. Groups Policies
DROP POLICY IF EXISTS "Users can view groups they belong to" ON public.groups;
CREATE POLICY "Users can view groups they belong to"
ON public.groups FOR SELECT TO authenticated
USING (
    created_by = auth.uid() OR public.has_group_membership(id)
);

DROP POLICY IF EXISTS "Users can create groups" ON public.groups;
CREATE POLICY "Users can create groups"
ON public.groups FOR INSERT TO authenticated WITH CHECK (auth.uid() = created_by);

DROP POLICY IF EXISTS "Admins can update their groups" ON public.groups;
CREATE POLICY "Admins can update their groups"
ON public.groups FOR UPDATE TO authenticated
USING (public.is_group_admin(id))
WITH CHECK (public.is_group_admin(id));

-- 3. Group Members Policies
DROP POLICY IF EXISTS "Users can view group members" ON public.group_members;
CREATE POLICY "Users can view group members"
ON public.group_members FOR SELECT TO authenticated
USING (
    user_id = auth.uid() OR
    public.is_member_of_group(group_id) OR
    public.has_group_membership(group_id) OR
    public.is_group_admin(group_id)
);

-- HARDENED: Direct INSERT is only allowed for the group creator adding themselves as ADMIN/APPROVED.
-- Joining an existing flat MUST go through the `join_group_by_invite` RPC (which enforces invite code + PENDING status).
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

DROP POLICY IF EXISTS "Admins can update group members" ON public.group_members;
CREATE POLICY "Admins can update group members"
ON public.group_members FOR UPDATE TO authenticated
USING (public.is_group_admin(group_id))
WITH CHECK (public.is_group_admin(group_id));

DROP POLICY IF EXISTS "Admins can remove group members" ON public.group_members;
CREATE POLICY "Admins can remove group members"
ON public.group_members FOR DELETE TO authenticated
USING (
    user_id = auth.uid() OR public.is_group_admin(group_id)
);

-- 4. Expenses Policies
DROP POLICY IF EXISTS "Group members can view expenses" ON public.expenses;
CREATE POLICY "Group members can view expenses"
ON public.expenses FOR SELECT TO authenticated
USING (public.is_member_of_group(group_id));

DROP POLICY IF EXISTS "Group members can add expenses" ON public.expenses;
CREATE POLICY "Group members can add expenses"
ON public.expenses FOR INSERT TO authenticated
WITH CHECK (public.is_member_of_group(group_id));

DROP POLICY IF EXISTS "Payer or admin can update expenses" ON public.expenses;
CREATE POLICY "Payer or admin can update expenses"
ON public.expenses FOR UPDATE TO authenticated
USING (paid_by = auth.uid() OR public.is_group_admin(group_id))
WITH CHECK (paid_by = auth.uid() OR public.is_group_admin(group_id));

DROP POLICY IF EXISTS "Payer or admin can delete expenses" ON public.expenses;
CREATE POLICY "Payer or admin can delete expenses"
ON public.expenses FOR DELETE TO authenticated
USING (paid_by = auth.uid() OR public.is_group_admin(group_id));

-- 5. Settlements Policies (Zero-Trust Two-Way Handshake)
DROP POLICY IF EXISTS "Group members can view settlements" ON public.settlements;
CREATE POLICY "Group members can view settlements"
ON public.settlements FOR SELECT TO authenticated
USING (public.is_member_of_group(group_id));

DROP POLICY IF EXISTS "Authorized members can insert settlements" ON public.settlements;
CREATE POLICY "Authorized members can insert settlements"
ON public.settlements FOR INSERT TO authenticated
WITH CHECK (
    public.is_member_of_group(group_id) AND (
        (status = 'PENDING' AND auth.uid() = payer_id) OR
        (status = 'CONFIRMED' AND auth.uid() = receiver_id) OR
        public.is_group_admin(group_id)
    )
);

-- HARDENED: Receiver can only transition PENDING -> CONFIRMED or REJECTED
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

DROP POLICY IF EXISTS "Payers or admin can delete settlements" ON public.settlements;
CREATE POLICY "Payers or admin can delete settlements"
ON public.settlements FOR DELETE TO authenticated
USING (
    (payer_id = auth.uid() AND status = 'PENDING') OR public.is_group_admin(group_id)
);

-- =========================================================================
-- STEP 7: LEAST-PRIVILEGE PERMISSIONS & REALTIME
-- =========================================================================

-- Revoke excessive public/anon privileges
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL ROUTINES IN SCHEMA public FROM anon, PUBLIC;

GRANT USAGE ON SCHEMA public TO postgres, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO postgres, service_role;

-- Allow authenticated users to execute only RPCs and RLS helper functions
GRANT EXECUTE ON FUNCTION public.is_member_of_group(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_group_membership(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_group_admin(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.shares_group_with(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.join_group_by_invite(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_group_member(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_group_member(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_user_group_net_balance(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reset_group_ledger(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.consolidate_group_ledger(UUID, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.transfer_group_admin(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_group(UUID) TO authenticated, service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON ROUTINES FROM anon, PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO postgres, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres, service_role;

-- Set Replica Identity to FULL so Realtime receives complete row updates
ALTER TABLE public.profiles REPLICA IDENTITY FULL;
ALTER TABLE public.groups REPLICA IDENTITY FULL;
ALTER TABLE public.group_members REPLICA IDENTITY FULL;
ALTER TABLE public.expenses REPLICA IDENTITY FULL;
ALTER TABLE public.settlements REPLICA IDENTITY FULL;

-- Enable Realtime publication
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'profiles'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'groups'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.groups;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'group_members'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.group_members;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'expenses'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.expenses;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'settlements'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.settlements;
    END IF;
END $$;
