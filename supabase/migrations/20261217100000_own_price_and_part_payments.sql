-- One price, and payments in parts (owner, 17 Dec 2026).
--
-- 1. A client's own price a month ("Special price" > "Fixed price a month", from the client's
--    page or ticked rows). Kept on each enrolment (engagements.own_monthly_minor) and written
--    through to the places that already hold what is due, so every screen, email and monthly
--    plan shows the same number:
--      - the saved term price (engagements.term_price): monthly payment, and the up-front price
--        = own price x months less the studio's up-front %, rounded DOWN (₪190 x 5 = ₪950,
--        5% off = ₪902.50, so ₪900);
--      - the monthly plan (billing_schedules.amount_minor);
--    and it replaces the client's % or amount off (class_discount_clients and the 'client'
--    discount line), so the two never stack. Payments already made never change.
--
-- 2. Paying a month (or the whole term) in parts: each class payment says which month it pays
--    (payments.paid_for_period, YYYY-MM or 'term') and what that month cost when it was
--    recorded (payments.period_due_minor). enrolment_month_balances adds them up, so what is
--    still to pay for a month stays on Owed to you until it is paid. Like the photographers'
--    "what is left of the package". Older payments have no month and are left as they are.

-- 1. Own price a month ----------------------------------------------------------
ALTER TABLE public.engagements
  ADD COLUMN IF NOT EXISTS own_monthly_minor INT
    CONSTRAINT engagements_own_monthly_positive CHECK (own_monthly_minor IS NULL OR own_monthly_minor > 0),
  ADD COLUMN IF NOT EXISTS own_price_note TEXT;

COMMENT ON COLUMN public.engagements.own_monthly_minor IS
  'The client''s own price a month for this class (a fixed special price), minor units. Null = the usual price.';

-- Internal: set (or, with NULL, take off) the own price a month on one enrolment.
CREATE OR REPLACE FUNCTION private.set_engagement_own_price(p_engagement UUID, p_monthly_minor INT, p_note TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_e        RECORD;
  v_lines    JSONB;
  v_every    INT;
  v_first    INT;
  v_tp       JSONB;
  v_months   INT;
  v_round    INT := 500;
  v_pct      NUMERIC;
  v_credit   INT;
  v_term_m   INT;
  v_monthly  INT;
  v_upfront  INT;
  v_term_u   INT;
BEGIN
  IF p_monthly_minor IS NOT NULL AND p_monthly_minor <= 0 THEN
    RAISE EXCEPTION 'own price must be more than 0' USING ERRCODE = 'check_violation';
  END IF;

  SELECT e.id, e.tenant_id, e.term_price, e.discount_lines, e.own_monthly_minor
  INTO v_e
  FROM engagements e
  WHERE e.id = p_engagement
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  SELECT COALESCE(round_minor, 500) INTO v_round FROM tenant_term_pricing WHERE tenant_id = v_e.tenant_id;
  v_round := GREATEST(1, COALESCE(v_round, 500));

  -- The client's own % or amount off goes: an own price replaces it (never both).
  IF p_monthly_minor IS NOT NULL THEN
    SELECT COALESCE(jsonb_agg(l ORDER BY n), '[]'::jsonb) INTO v_lines
    FROM jsonb_array_elements(COALESCE(v_e.discount_lines, '[]'::jsonb)) WITH ORDINALITY AS t(l, n)
    WHERE l->>'kind' <> 'client';
  ELSE
    v_lines := COALESCE(v_e.discount_lines, '[]'::jsonb);
  END IF;
  SELECT COALESCE(sum((l->>'amount_minor')::INT) FILTER (WHERE COALESCE((l->>'first_only')::BOOLEAN, false) = false), 0),
         COALESCE(sum((l->>'amount_minor')::INT) FILTER (WHERE COALESCE((l->>'first_only')::BOOLEAN, false)), 0)
  INTO v_every, v_first
  FROM jsonb_array_elements(v_lines) l;

  -- The saved term price: the term's own figures are kept (termMonthlyMinor / termUpfrontMinor)
  -- so taking the own price off brings them back.
  v_tp := v_e.term_price;
  IF v_tp IS NOT NULL AND jsonb_typeof(v_tp) = 'object' AND v_tp ? 'monthlyMinor' THEN
    v_term_m := COALESCE((v_tp->>'termMonthlyMinor')::INT, (v_tp->>'monthlyMinor')::INT);
    v_term_u := COALESCE((v_tp->>'termUpfrontMinor')::INT, (v_tp->>'upfrontMinor')::INT);
    v_months := GREATEST(1, jsonb_array_length(COALESCE(v_tp->'months', '[]'::jsonb)));
    v_pct := GREATEST(0, COALESCE((v_tp->>'upfrontPct')::NUMERIC, 0));
    v_credit := GREATEST(0, COALESCE((v_tp->>'trialCreditMinor')::INT, 0));
    IF p_monthly_minor IS NOT NULL THEN
      v_monthly := p_monthly_minor;
      v_upfront := (floor(p_monthly_minor * v_months * (1 - v_pct / 100.0) / v_round) * v_round)::INT;
      v_tp := v_tp || jsonb_build_object('termMonthlyMinor', v_term_m, 'termUpfrontMinor', v_term_u,
                                         'ownMonthlyMinor', p_monthly_minor);
    ELSE
      v_monthly := v_term_m;
      v_upfront := v_term_u;
      v_tp := v_tp - 'termMonthlyMinor' - 'termUpfrontMinor' - 'ownMonthlyMinor';
    END IF;
    v_tp := v_tp || jsonb_build_object(
      'monthlyMinor', v_monthly,
      'upfrontMinor', v_upfront,
      'firstPaymentMinor', jsonb_build_object('monthly', GREATEST(0, v_monthly - v_credit),
                                              'upfront', GREATEST(0, v_upfront - v_credit)));
  END IF;

  PERFORM set_config('opalswift.applying_class_coupon', 'on', true);
  UPDATE engagements SET
    own_monthly_minor = p_monthly_minor,
    own_price_note = CASE WHEN p_monthly_minor IS NULL THEN NULL ELSE NULLIF(btrim(COALESCE(p_note, '')), '') END,
    term_price = v_tp,
    discount_lines = v_lines,
    discount_minor = v_every,
    first_discount_minor = v_first
  WHERE id = v_e.id;
  PERFORM set_config('opalswift.applying_class_coupon', 'off', true);

  -- The monthly plan (once the first payment is in): the same amount every month from now on.
  UPDATE billing_schedules SET
    amount_minor = CASE
      WHEN p_monthly_minor IS NOT NULL THEN p_monthly_minor
      WHEN v_tp IS NOT NULL AND v_term_m IS NOT NULL THEN GREATEST(0, v_term_m - v_every)
      ELSE NULL
    END,
    amount_note = CASE
      WHEN p_monthly_minor IS NOT NULL THEN COALESCE(NULLIF(btrim(COALESCE(p_note, '')), ''), 'Own price a month')
      WHEN v_tp IS NOT NULL AND v_term_m IS NOT NULL THEN 'Term price'
      ELSE NULL
    END,
    updated_at = now()
  WHERE engagement_id = v_e.id
    AND status IN ('active', 'paused', 'suspended');

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION private.set_engagement_own_price(UUID, INT, TEXT) FROM PUBLIC, anon, authenticated;

-- Studio admin: the own price a month for these clients' classes with payments still to come
-- (waiting for payment, monthly plans, term plans). NULL takes it off. Returns how many
-- enrolments changed. The clients' own % or amount off is removed when a price is set.
CREATE OR REPLACE FUNCTION public.set_own_monthly_price(p_person_ids UUID[], p_monthly_minor INT, p_note TEXT DEFAULT NULL)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant UUID := get_my_tenant_id();
  v_row    RECORD;
  v_count  INT := 0;
BEGIN
  PERFORM private.assert_studio_admin(v_tenant);
  IF p_monthly_minor IS NOT NULL AND p_monthly_minor <= 0 THEN
    RAISE EXCEPTION 'own price must be more than 0' USING ERRCODE = 'check_violation';
  END IF;

  FOR v_row IN
    SELECT e.id
    FROM engagements e
    JOIN offerings o ON o.id = e.offering_id
    JOIN people p ON p.id = e.person_id
    WHERE e.tenant_id = v_tenant
      AND p.tenant_id = v_tenant
      AND e.person_id = ANY(COALESCE(p_person_ids, '{}'))
      AND o.offering_type = 'class'
      AND (e.status IN ('pending_payment', 'pending_waiver')
           OR (e.status = 'active' AND (o.billing_mode = 'recurring' OR e.term_price IS NOT NULL)))
  LOOP
    IF private.set_engagement_own_price(v_row.id, p_monthly_minor, p_note) THEN
      v_count := v_count + 1;
    END IF;
  END LOOP;

  IF p_monthly_minor IS NOT NULL THEN
    DELETE FROM class_discount_clients c
    WHERE c.tenant_id = v_tenant
      AND c.email IN (
        SELECT unnest(private.person_contact_emails(pid))
        FROM unnest(COALESCE(p_person_ids, '{}')) pid
        WHERE EXISTS (SELECT 1 FROM people p WHERE p.id = pid AND p.tenant_id = v_tenant)
      );
  END IF;

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, after_state)
  VALUES (v_tenant, auth.uid(), 'admin.own_monthly_price_set', 'engagement',
          jsonb_build_object('people', to_jsonb(p_person_ids), 'own_monthly_minor', p_monthly_minor, 'enrolments', v_count));

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.set_own_monthly_price(UUID[], INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_own_monthly_price(UUID[], INT, TEXT) TO authenticated;

-- "This student's monthly amount" on the monthly plan is the same own price, so the two can
-- never disagree: it now sets the enrolment's own price (and through it the plan's amount).
CREATE OR REPLACE FUNCTION public.set_billing_schedule_amount(
  p_engagement_id UUID,
  p_amount_minor  INT,
  p_note          TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before billing_schedules%ROWTYPE;
  v_after  billing_schedules%ROWTYPE;
  v_note   TEXT := NULLIF(trim(p_note), '');
BEGIN
  v_before := private.admin_open_billing_schedule(p_engagement_id);
  IF p_amount_minor IS NOT NULL AND p_amount_minor <= 0 THEN
    RAISE EXCEPTION 'amount_must_be_positive';
  END IF;
  IF p_amount_minor IS NOT NULL AND v_note IS NULL THEN
    RAISE EXCEPTION 'note_required';
  END IF;

  PERFORM private.set_engagement_own_price(p_engagement_id, p_amount_minor, v_note);
  SELECT * INTO v_after FROM billing_schedules WHERE id = v_before.id;

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, before_state, after_state)
  VALUES (
    v_before.tenant_id, auth.uid(), 'billing_schedule.amount_set', 'billing_schedule', v_before.id,
    jsonb_build_object('amount_minor', v_before.amount_minor, 'amount_note', v_before.amount_note),
    jsonb_build_object('amount_minor', v_after.amount_minor, 'amount_note', v_after.amount_note,
                       'engagement_id', p_engagement_id)
  );

  RETURN jsonb_build_object('billing_schedule_id', v_after.id, 'amount_minor', v_after.amount_minor,
                            'amount_note', v_after.amount_note);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.set_billing_schedule_amount(UUID, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_billing_schedule_amount(UUID, INT, TEXT) TO authenticated;

-- A client's own % or amount off is never added on top of an own price.
CREATE OR REPLACE FUNCTION private.skip_client_line_with_own_price()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.own_monthly_minor IS NOT NULL
     AND EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(NEW.discount_lines, '[]'::jsonb)) l WHERE l->>'kind' = 'client') THEN
    SELECT COALESCE(jsonb_agg(l ORDER BY n), '[]'::jsonb) INTO NEW.discount_lines
    FROM jsonb_array_elements(NEW.discount_lines) WITH ORDINALITY AS t(l, n)
    WHERE l->>'kind' <> 'client';
    SELECT COALESCE(sum((l->>'amount_minor')::INT) FILTER (WHERE COALESCE((l->>'first_only')::BOOLEAN, false) = false), 0),
           COALESCE(sum((l->>'amount_minor')::INT) FILTER (WHERE COALESCE((l->>'first_only')::BOOLEAN, false)), 0)
    INTO NEW.discount_minor, NEW.first_discount_minor
    FROM jsonb_array_elements(NEW.discount_lines) l;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS engagements_zz_own_price_no_client_line ON public.engagements;
CREATE TRIGGER engagements_zz_own_price_no_client_line
  BEFORE INSERT OR UPDATE OF discount_lines, own_monthly_minor ON public.engagements
  FOR EACH ROW EXECUTE FUNCTION private.skip_client_line_with_own_price();

-- 2. Payments in parts ----------------------------------------------------------
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS paid_for_period TEXT
    CONSTRAINT payments_paid_for_period_format CHECK (paid_for_period IS NULL OR paid_for_period ~ '^([0-9]{4}-[0-9]{2}|term)$'),
  ADD COLUMN IF NOT EXISTS period_due_minor INT
    CONSTRAINT payments_period_due_not_negative CHECK (period_due_minor IS NULL OR period_due_minor >= 0);

COMMENT ON COLUMN public.payments.paid_for_period IS
  'Class payments: the month this pays (YYYY-MM), or ''term'' for the whole term up front.';
COMMENT ON COLUMN public.payments.period_due_minor IS
  'Class payments: what that month (or term) cost when this payment was recorded.';

CREATE INDEX IF NOT EXISTS payments_engagement_period_idx
  ON public.payments (engagement_id, paid_for_period)
  WHERE paid_for_period IS NOT NULL;

-- What each month of each enrolment cost, what has been paid towards it, and what is left.
-- Runs as the caller (payments RLS: the studio's admins only).
CREATE OR REPLACE VIEW public.enrolment_month_balances
WITH (security_invoker = on) AS
SELECT
  p.tenant_id,
  p.engagement_id,
  p.paid_for_period AS period,
  max(p.period_due_minor)::INT AS due_minor,
  sum(p.total_amount_minor - COALESCE(p.refund_amount_minor, 0))::INT AS paid_minor,
  GREATEST(0, max(p.period_due_minor) - sum(p.total_amount_minor - COALESCE(p.refund_amount_minor, 0)))::INT AS left_minor,
  min(p.paid_at) AS first_paid_at,
  max(p.paid_at) AS last_paid_at
FROM public.payments p
WHERE p.status = 'succeeded'
  AND p.engagement_id IS NOT NULL
  AND p.paid_for_period IS NOT NULL
  AND p.period_due_minor IS NOT NULL
  AND p.charge_type IN ('initial', 'renewal')
GROUP BY p.tenant_id, p.engagement_id, p.paid_for_period;

REVOKE ALL ON public.enrolment_month_balances FROM anon;
GRANT SELECT ON public.enrolment_month_balances TO authenticated, service_role;
