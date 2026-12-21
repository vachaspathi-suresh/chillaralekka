-- =========================================================================
-- ChillaraLekka - Lifecycle Patch (Transfer Admin, Delete Flat & ₹0 Guards)
-- Safe to run on an EXISTING database (does NOT drop tables or wipe data).
-- Run this in Supabase Dashboard -> SQL Editor -> New Query.
-- =========================================================================

-- 1. Helper: Compute a single user's net balance inside a group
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

-- 2. Upgrade exit trigger: block member exit/removal on pending settlements OR non-zero balance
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

-- 3. Upgrade profile delete trigger: block on pending settlements OR non-zero balance in any group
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

-- 4. Atomic RPC: Transfer group admin role to another approved member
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

-- 5. Atomic RPC: Delete a flat (Admin only, requires ₹0 dues & zero pending settlements)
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

    -- Delete settlements & expenses first so member exit trigger passes cleanly on cascade
    DELETE FROM public.settlements WHERE group_id = target_group_id;
    DELETE FROM public.expenses WHERE group_id = target_group_id;
    DELETE FROM public.groups WHERE id = target_group_id;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- 6. Least-privilege grants
REVOKE ALL ON FUNCTION public.get_user_group_net_balance(UUID, UUID) FROM anon, PUBLIC;
REVOKE ALL ON FUNCTION public.transfer_group_admin(UUID, UUID) FROM anon, PUBLIC;
REVOKE ALL ON FUNCTION public.delete_group(UUID) FROM anon, PUBLIC;

GRANT EXECUTE ON FUNCTION public.get_user_group_net_balance(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.transfer_group_admin(UUID, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_group(UUID) TO authenticated, service_role;
