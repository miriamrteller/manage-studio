-- Studios that stop paying: nothing is emailed, closed or deleted until a real encrypted copy has
-- been opened with the backup key (docs/deployment/BACKUP-RESTORE-RUNBOOK.md, "Studio copies").
-- Deleting stays switched on; every studio is held as 'copy_not_opened' until the platform owner
-- records it. After that a studio still gets its first email a full 30 days before it closes
-- (deletionNextStep in _shared/studio-deletion.ts moves its timetable).

SET lock_timeout = '10s';

ALTER TABLE platform_billing_settings ADD COLUMN IF NOT EXISTS studio_copy_opened_at TIMESTAMPTZ;
COMMENT ON COLUMN platform_billing_settings.studio_copy_opened_at IS
  'When the platform owner recorded that a real studio copy was opened with the backup key. NULL: nothing is emailed, closed or deleted.';

CREATE OR REPLACE FUNCTION private.studio_stopped(p_tenant_id UUID, OUT stopped_at TIMESTAMPTZ, OUT reason TEXT, OUT paid_before BOOLEAN)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trial  TIMESTAMPTZ;
  v_ended  DATE := private.studio_plan_ended_on(p_tenant_id);
  v_plan   TIMESTAMPTZ;
  v_sub    studio_subscriptions%ROWTYPE;
BEGIN
  SELECT trial_ends_at INTO v_trial FROM tenants WHERE id = p_tenant_id;
  SELECT * INTO v_sub FROM studio_subscriptions WHERE tenant_id = p_tenant_id;
  paid_before := EXISTS (SELECT 1 FROM platform_payments p WHERE p.tenant_id = p_tenant_id AND p.status = 'succeeded');
  IF v_ended IS NULL AND v_sub.card_last4 IS NOT NULL THEN
    RETURN;  -- a running plan
  END IF;
  IF v_sub.free_until IS NOT NULL AND v_sub.free_until >= (now() AT TIME ZONE 'Asia/Jerusalem')::date THEN
    RETURN;  -- free time OpalSwift gave
  END IF;
  IF v_ended IS NOT NULL THEN
    v_plan := ((v_ended + 1)::timestamp AT TIME ZONE 'Asia/Jerusalem');
    reason := CASE WHEN v_sub.cancel_at_period_end THEN 'cancelled' ELSE 'unpaid' END;
  ELSE
    reason := 'trial';
  END IF;
  IF v_trial IS NOT NULL AND v_trial > now() THEN
    stopped_at := NULL; reason := NULL;
    RETURN;  -- the trial is still running
  END IF;
  -- To the millisecond, as the daily job saves it: a finer time here would read as a later stop.
  stopped_at := date_trunc('milliseconds', GREATEST(v_trial, v_plan));
  IF stopped_at IS NULL THEN reason := NULL; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION private.studio_deletion_hold(p_tenant_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  t   tenants%ROWTYPE;
  s   RECORD;
  v_from TIMESTAMPTZ;
  v_opened TIMESTAMPTZ;
  v_checked TIMESTAMPTZ;
BEGIN
  SELECT * INTO t FROM tenants WHERE id = p_tenant_id;
  IF NOT FOUND OR t.deleted_at IS NOT NULL THEN RETURN 'hq'; END IF;
  IF t.subdomain = 'hq' THEN RETURN 'hq'; END IF;
  IF EXISTS (SELECT 1 FROM studio_deletion_keep k WHERE k.tenant_id = p_tenant_id) THEN RETURN 'kept'; END IF;
  IF t.signup_source IS DISTINCT FROM 'self_serve' THEN RETURN 'set_up_by_opalswift'; END IF;
  s := private.studio_stopped(p_tenant_id);
  IF s.stopped_at IS NULL THEN RETURN 'running_plan'; END IF;
  -- A payment to OpalSwift with no final answer, however old, or a new card not tried yet: it may
  -- have gone through, so nothing is closed or deleted until it is known, or until the platform
  -- owner says nothing was paid. That covers payments at least 2 hours old when they checked: a
  -- newer one had no result yet to check.
  SELECT d.payment_checked_at - interval '2 hours' INTO v_checked
    FROM studio_deletion_steps d WHERE d.tenant_id = p_tenant_id;
  v_checked := coalesce(v_checked, '-infinity');
  IF EXISTS (
    SELECT 1 FROM platform_payments p
     WHERE p.tenant_id = p_tenant_id AND p.status = 'pending' AND p.created_at > v_checked
  ) OR EXISTS (
    SELECT 1 FROM platform_setup_purchases q
     WHERE q.tenant_id = p_tenant_id AND q.status = 'pending' AND q.created_at > v_checked
  ) OR EXISTS (
    SELECT 1 FROM platform_setup_offers o
     WHERE o.tenant_id = p_tenant_id AND o.charge_status = 'pending' AND o.updated_at > v_checked
  ) OR EXISTS (
    SELECT 1 FROM platform_card_checks c
     WHERE c.tenant_id = p_tenant_id
       AND ((c.status = 'pending' AND c.created_at > v_checked)
            OR (c.status = 'succeeded' AND c.updated_at > now() - interval '2 hours'))
  ) OR EXISTS (
    SELECT 1 FROM studio_subscriptions u
     WHERE u.tenant_id = p_tenant_id AND u.card_token_enc IS NOT NULL
       AND u.card_saved_at > GREATEST(coalesce(u.last_failed_at, s.stopped_at), v_checked)
  ) THEN RETURN 'payment_waiting'; END IF;
  -- A payment that must be kept (a legal hold, or its keeping time isn't over).
  IF EXISTS (
    SELECT 1 FROM payments p WHERE p.tenant_id = p_tenant_id AND (p.legal_hold OR p.retention_expires_at > now())
  ) THEN RETURN 'must_keep'; END IF;
  -- A real receipt or a real card payment: the platform owner decides.
  IF EXISTS (
    SELECT 1 FROM payments p
     WHERE p.tenant_id = p_tenant_id
       AND (p.external_document_id IS NOT NULL OR p.invoice_issued_at IS NOT NULL OR p.document_pdf_path IS NOT NULL
            OR (p.provider_transaction_id IS NOT NULL AND NOT coalesce(t.payment_provider_sandbox, false)))
  ) THEN RETURN 'took_money'; END IF;
  SELECT studio_deletion_from, studio_copy_opened_at INTO v_from, v_opened FROM platform_billing_settings WHERE id;  -- one row, by its key
  -- A studio that existed before deleting was switched on is never deleted on its own (owner,
  -- 31 Dec 2026: no notice is sent, so the platform owner decides for each one).
  IF t.created_at < coalesce(v_from, now()) THEN
    RETURN 'existing';
  END IF;
  -- Nothing is emailed, closed or deleted until a real copy has been opened with the backup key.
  IF v_opened IS NULL THEN RETURN 'copy_not_opened'; END IF;
  IF EXISTS (SELECT 1 FROM studio_deletion_steps d WHERE d.tenant_id = p_tenant_id AND d.held = 'not_delivered') THEN
    RETURN 'not_delivered';
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.platform_studio_deletions()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM private.platform_owner_only();
  RETURN jsonb_build_object(
    'switched_on', coalesce((SELECT studio_deletion_on FROM platform_billing_settings LIMIT 1), false),
    'copy_opened_at', (SELECT studio_copy_opened_at FROM platform_billing_settings WHERE id),
    'studios', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'tenant_id', x.tenant_id, 'name', x.name,
               -- The day its timetable counts from: later than the stop when its first email went late.
               'stopped_at', GREATEST(x.stopped_at, (x.steps ->> 'stopped_at')::timestamptz), 'reason', x.reason,
               'paid_before', x.paid_before,
               'hold', x.hold, 'closed_at', x.steps ->> 'closed_at', 'sent', coalesce(x.steps -> 'sent', '{}'::jsonb),
               'files', x.files) ORDER BY x.stopped_at NULLS LAST)
        FROM public.studio_deletion_due() x), '[]'::jsonb),
    'kept', coalesce((
      SELECT jsonb_agg(jsonb_build_object('tenant_id', t.id, 'name', t.name) ORDER BY t.name)
        FROM studio_deletion_keep k JOIN tenants t ON t.id = k.tenant_id), '[]'::jsonb),
    'deleted', coalesce((
      SELECT jsonb_agg(jsonb_build_object('subdomain', d.subdomain, 'reason', d.reason, 'deleted_at', d.deleted_at) ORDER BY d.deleted_at DESC)
        FROM studio_deletions d), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.my_studio_deletion()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant UUID := private.my_admin_tenant();
  v_hold   TEXT := private.studio_deletion_hold(v_tenant);
  s        RECORD;
  d        studio_deletion_steps%ROWTYPE;
BEGIN
  IF v_hold IS NOT NULL OR NOT coalesce((SELECT studio_deletion_on FROM platform_billing_settings LIMIT 1), false) THEN
    RETURN NULL;
  END IF;
  s := private.studio_stopped(v_tenant);
  SELECT * INTO d FROM studio_deletion_steps WHERE tenant_id = v_tenant;
  -- Its first email is still to come and is late: the closing day isn't known until it goes.
  IF coalesce(d.sent, '{}'::jsonb) = '{}'::jsonb
     AND now() >= s.stopped_at + make_interval(days => private.studio_deletion_close_days(s.reason, s.paid_before) - 29) THEN
    RETURN NULL;
  END IF;
  RETURN jsonb_build_object(
    'stopped_at', GREATEST(s.stopped_at, d.stopped_at), 'reason', s.reason, 'paid_before', s.paid_before,
    'closed_at', d.closed_at,
    'closing_email_at', d.sent -> 'email4' ->> 'at');
END;
$$;

-- The platform owner opened a real copy. Kept once: a second press keeps the first day.
CREATE OR REPLACE FUNCTION public.platform_studio_copy_opened()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM private.platform_owner_only();
  UPDATE platform_billing_settings SET studio_copy_opened_at = now(), updated_at = now()
   WHERE id AND studio_copy_opened_at IS NULL;
  IF NOT EXISTS (SELECT 1 FROM platform_billing_settings WHERE id AND studio_copy_opened_at IS NOT NULL) THEN
    RAISE EXCEPTION 'the billing settings are missing';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_studio_copy_opened() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_studio_copy_opened() TO authenticated;
