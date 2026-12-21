-- =========================================================================
-- ChillaraLekka - Features Patch (Activity Log + OCR Rate Limiting)
-- Safe to run on an EXISTING database (does NOT drop tables or wipe data).
-- Run this in Supabase Dashboard -> SQL Editor -> New Query.
-- =========================================================================

-- =========================================================================
-- 1. ACTIVITY / AUDIT LOG TABLE (Append-Only for Flat Members)
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.activity_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    summary TEXT NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_group_created
    ON public.activity_logs(group_id, created_at DESC);

ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

-- Only approved members of the flat can read activity logs.
-- No INSERT/UPDATE/DELETE policies are granted to authenticated/anon:
-- only SECURITY DEFINER triggers & RPCs write to this table.
DROP POLICY IF EXISTS "Group members can view activity logs" ON public.activity_logs;
CREATE POLICY "Group members can view activity logs"
ON public.activity_logs FOR SELECT TO authenticated
USING (public.is_member_of_group(group_id));

REVOKE ALL ON TABLE public.activity_logs FROM anon;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.activity_logs FROM authenticated;
GRANT SELECT ON TABLE public.activity_logs TO authenticated;
GRANT ALL ON TABLE public.activity_logs TO postgres, service_role;

ALTER TABLE public.activity_logs REPLICA IDENTITY FULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'activity_logs'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.activity_logs;
    END IF;
END $$;

-- Helper to get a display name safely
CREATE OR REPLACE FUNCTION public.get_profile_display_name(target_user_id UUID)
RETURNS TEXT AS $$
DECLARE
    found_name TEXT;
BEGIN
    IF target_user_id IS NULL THEN
        RETURN 'Flatmate';
    END IF;
    SELECT name INTO found_name FROM public.profiles WHERE id = target_user_id;
    RETURN COALESCE(NULLIF(trim(found_name), ''), 'Flatmate');
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE SET search_path = public, pg_temp;

REVOKE ALL ON FUNCTION public.get_profile_display_name(UUID) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_profile_display_name(UUID) TO authenticated, service_role;

-- Trigger: Expenses activity
CREATE OR REPLACE FUNCTION public.log_expense_activity()
RETURNS TRIGGER AS $$
DECLARE
    actor UUID := COALESCE(auth.uid(), CASE WHEN TG_OP = 'DELETE' THEN OLD.paid_by ELSE NEW.paid_by END);
BEGIN
    IF current_setting('app.skip_activity_log', true) = 'true' THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    IF TG_OP = 'INSERT' THEN
        INSERT INTO public.activity_logs (group_id, actor_id, action, entity_type, summary, metadata)
        VALUES (
            NEW.group_id,
            actor,
            'EXPENSE_ADDED',
            'expense',
            format('Added "%s" (₹%s)', NEW.title, NEW.amount),
            jsonb_build_object('expense_id', NEW.id, 'title', NEW.title, 'amount', NEW.amount, 'category', NEW.category)
        );
    ELSIF TG_OP = 'UPDATE' THEN
        INSERT INTO public.activity_logs (group_id, actor_id, action, entity_type, summary, metadata)
        VALUES (
            NEW.group_id,
            actor,
            'EXPENSE_UPDATED',
            'expense',
            format('Updated "%s" (₹%s → ₹%s)', NEW.title, OLD.amount, NEW.amount),
            jsonb_build_object('expense_id', NEW.id, 'title', NEW.title, 'old_amount', OLD.amount, 'new_amount', NEW.amount)
        );
    ELSIF TG_OP = 'DELETE' THEN
        INSERT INTO public.activity_logs (group_id, actor_id, action, entity_type, summary, metadata)
        VALUES (
            OLD.group_id,
            actor,
            'EXPENSE_DELETED',
            'expense',
            format('Deleted "%s" (₹%s)', OLD.title, OLD.amount),
            jsonb_build_object('expense_id', OLD.id, 'title', OLD.title, 'amount', OLD.amount)
        );
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_log_expense_activity ON public.expenses;
CREATE TRIGGER trg_log_expense_activity
    AFTER INSERT OR UPDATE OR DELETE ON public.expenses
    FOR EACH ROW EXECUTE FUNCTION public.log_expense_activity();

-- Trigger: Settlements activity
CREATE OR REPLACE FUNCTION public.log_settlement_activity()
RETURNS TRIGGER AS $$
DECLARE
    actor UUID;
    payer_name TEXT;
    receiver_name TEXT;
BEGIN
    IF current_setting('app.skip_activity_log', true) = 'true' THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    IF TG_OP = 'INSERT' THEN
        actor := COALESCE(auth.uid(), CASE WHEN NEW.status = 'CONFIRMED' THEN NEW.receiver_id ELSE NEW.payer_id END);
        payer_name := public.get_profile_display_name(NEW.payer_id);
        receiver_name := public.get_profile_display_name(NEW.receiver_id);

        IF NEW.status = 'CONFIRMED' THEN
            INSERT INTO public.activity_logs (group_id, actor_id, action, entity_type, summary, metadata)
            VALUES (
                NEW.group_id,
                actor,
                'SETTLEMENT_DIRECT',
                'settlement',
                format('Directly settled ₹%s (%s → %s)', NEW.amount, payer_name, receiver_name),
                jsonb_build_object('settlement_id', NEW.id, 'amount', NEW.amount, 'payer_id', NEW.payer_id, 'receiver_id', NEW.receiver_id)
            );
        ELSE
            INSERT INTO public.activity_logs (group_id, actor_id, action, entity_type, summary, metadata)
            VALUES (
                NEW.group_id,
                actor,
                'SETTLEMENT_REQUESTED',
                'settlement',
                format('Marked ₹%s paid to %s (pending confirmation)', NEW.amount, receiver_name),
                jsonb_build_object('settlement_id', NEW.id, 'amount', NEW.amount, 'payer_id', NEW.payer_id, 'receiver_id', NEW.receiver_id)
            );
        END IF;
    ELSIF TG_OP = 'UPDATE' AND OLD.status <> NEW.status THEN
        actor := COALESCE(auth.uid(), NEW.receiver_id);
        payer_name := public.get_profile_display_name(NEW.payer_id);

        IF NEW.status = 'CONFIRMED' THEN
            INSERT INTO public.activity_logs (group_id, actor_id, action, entity_type, summary, metadata)
            VALUES (
                NEW.group_id,
                actor,
                'SETTLEMENT_CONFIRMED',
                'settlement',
                format('Confirmed ₹%s received from %s', NEW.amount, payer_name),
                jsonb_build_object('settlement_id', NEW.id, 'amount', NEW.amount, 'payer_id', NEW.payer_id, 'receiver_id', NEW.receiver_id)
            );
        ELSIF NEW.status = 'REJECTED' THEN
            INSERT INTO public.activity_logs (group_id, actor_id, action, entity_type, summary, metadata)
            VALUES (
                NEW.group_id,
                actor,
                'SETTLEMENT_REJECTED',
                'settlement',
                format('Rejected ₹%s payment request from %s', NEW.amount, payer_name),
                jsonb_build_object('settlement_id', NEW.id, 'amount', NEW.amount, 'payer_id', NEW.payer_id, 'receiver_id', NEW.receiver_id)
            );
        END IF;
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_log_settlement_activity ON public.settlements;
CREATE TRIGGER trg_log_settlement_activity
    AFTER INSERT OR UPDATE ON public.settlements
    FOR EACH ROW EXECUTE FUNCTION public.log_settlement_activity();

-- Trigger: Membership activity
CREATE OR REPLACE FUNCTION public.log_member_activity()
RETURNS TRIGGER AS $$
DECLARE
    member_name TEXT;
    actor UUID;
BEGIN
    IF current_setting('app.skip_activity_log', true) = 'true' THEN
        RETURN COALESCE(NEW, OLD);
    END IF;

    IF TG_OP = 'INSERT' THEN
        member_name := public.get_profile_display_name(NEW.user_id);
        actor := COALESCE(auth.uid(), NEW.user_id);

        IF NEW.status = 'PENDING' THEN
            INSERT INTO public.activity_logs (group_id, actor_id, action, entity_type, summary, metadata)
            VALUES (
                NEW.group_id,
                actor,
                'MEMBER_JOIN_REQUESTED',
                'member',
                format('%s requested to join the flat', member_name),
                jsonb_build_object('user_id', NEW.user_id)
            );
        ELSE
            INSERT INTO public.activity_logs (group_id, actor_id, action, entity_type, summary, metadata)
            VALUES (
                NEW.group_id,
                actor,
                'MEMBER_CREATED_GROUP',
                'member',
                format('%s created this flat', member_name),
                jsonb_build_object('user_id', NEW.user_id)
            );
        END IF;
    ELSIF TG_OP = 'UPDATE' AND OLD.status <> NEW.status AND NEW.status = 'APPROVED' THEN
        member_name := public.get_profile_display_name(NEW.user_id);
        actor := auth.uid();

        INSERT INTO public.activity_logs (group_id, actor_id, action, entity_type, summary, metadata)
        VALUES (
            NEW.group_id,
            actor,
            'MEMBER_APPROVED',
            'member',
            format('Approved %s to join the flat', member_name),
            jsonb_build_object('user_id', NEW.user_id)
        );
    ELSIF TG_OP = 'DELETE' THEN
        member_name := public.get_profile_display_name(OLD.user_id);
        actor := auth.uid();

        INSERT INTO public.activity_logs (group_id, actor_id, action, entity_type, summary, metadata)
        VALUES (
            OLD.group_id,
            actor,
            CASE WHEN actor = OLD.user_id THEN 'MEMBER_LEFT' ELSE 'MEMBER_REMOVED' END,
            'member',
            CASE WHEN actor = OLD.user_id
                 THEN format('%s left the flat', member_name)
                 ELSE format('Removed %s from the flat', member_name)
            END,
            jsonb_build_object('user_id', OLD.user_id)
        );
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DROP TRIGGER IF EXISTS trg_log_member_activity ON public.group_members;
CREATE TRIGGER trg_log_member_activity
    AFTER INSERT OR UPDATE OR DELETE ON public.group_members
    FOR EACH ROW EXECUTE FUNCTION public.log_member_activity();

-- =========================================================================
-- 2. UPDATE RPCs:
--    - reset_group_ledger: CLEARS activity_logs for the group
--    - consolidate_group_ledger: KEEPS activity_logs & logs LEDGER_CONSOLIDATED
--    - transfer_group_admin: logs ADMIN_TRANSFERRED
--    - delete_group: skips per-row noise during cascade delete
-- =========================================================================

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

    -- Suppress per-row delete triggers and wipe the activity log as requested
    PERFORM set_config('app.skip_activity_log', 'true', true);
    DELETE FROM public.expenses WHERE group_id = target_group_id;
    DELETE FROM public.settlements WHERE group_id = target_group_id;
    DELETE FROM public.activity_logs WHERE group_id = target_group_id;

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

    -- Suppress per-row delete/insert spam; preserve existing activity_logs and append 1 summary entry
    PERFORM set_config('app.skip_activity_log', 'true', true);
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

    INSERT INTO public.activity_logs (group_id, actor_id, action, entity_type, summary, metadata)
    VALUES (
        target_group_id,
        auth.uid(),
        'LEDGER_CONSOLIDATED',
        'ledger',
        format('Consolidated ledger into %s carry-forward record(s)', inserted_count),
        jsonb_build_object('carry_forward_count', inserted_count)
    );

    RETURN inserted_count;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

CREATE OR REPLACE FUNCTION public.transfer_group_admin(target_group_id UUID, new_admin_user_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
    new_admin_name TEXT;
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

    new_admin_name := public.get_profile_display_name(new_admin_user_id);
    INSERT INTO public.activity_logs (group_id, actor_id, action, entity_type, summary, metadata)
    VALUES (
        target_group_id,
        auth.uid(),
        'ADMIN_TRANSFERRED',
        'group',
        format('Transferred Flat Admin rights to %s', new_admin_name),
        jsonb_build_object('new_admin_user_id', new_admin_user_id)
    );

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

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

    PERFORM set_config('app.skip_activity_log', 'true', true);
    DELETE FROM public.settlements WHERE group_id = target_group_id;
    DELETE FROM public.expenses WHERE group_id = target_group_id;
    DELETE FROM public.groups WHERE id = target_group_id;

    RETURN TRUE;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- =========================================================================
-- 3. OCR RATE LIMITING TABLE (21 scans / 24h / user — service_role only)
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.ocr_usage_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ocr_usage_logs_user_created
    ON public.ocr_usage_logs(user_id, created_at DESC);

ALTER TABLE public.ocr_usage_logs ENABLE ROW LEVEL SECURITY;

-- Lock down completely: only Edge Functions using SUPABASE_SERVICE_ROLE_KEY can access
REVOKE ALL ON TABLE public.ocr_usage_logs FROM anon, authenticated;
GRANT ALL ON TABLE public.ocr_usage_logs TO postgres, service_role;
