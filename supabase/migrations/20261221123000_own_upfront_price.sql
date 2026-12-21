-- A family's own up-front price for the term (owner, 21 Dec 2026: "she should somehow be
-- getting 940 upfront"). With a fixed price a month, paying the whole term up front was always
-- worked out (months x own price, less the up-front %, rounded down). The studio can now set it
-- instead; empty keeps working it out. Kept next to the own price a month.

ALTER TABLE public.engagements
  ADD COLUMN IF NOT EXISTS own_upfront_minor INT
    CONSTRAINT engagements_own_upfront_positive CHECK (own_upfront_minor IS NULL OR own_upfront_minor > 0);

COMMENT ON COLUMN public.engagements.own_upfront_minor IS
  'The studio''s own price for paying the whole term up front, set with own_monthly_minor. NULL: worked out from own_monthly_minor.';

-- One more argument (the up-front price), so the old forms go.
DROP FUNCTION IF EXISTS private.set_engagement_own_price(UUID, INT, TEXT);
DROP FUNCTION IF EXISTS public.set_own_monthly_price(UUID[], INT, TEXT);

CREATE OR REPLACE FUNCTION private.set_engagement_own_price(p_engagement UUID, p_monthly_minor INT, p_note TEXT, p_upfront_minor INT DEFAULT NULL)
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
  IF p_upfront_minor IS NOT NULL AND p_upfront_minor <= 0 THEN
    RAISE EXCEPTION 'own up-front price must be more than 0' USING ERRCODE = 'check_violation';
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
      -- The studio's own up-front price for this family when it set one (owner, 21 Dec 2026),
      -- else their months at the own price less the up-front %, rounded down.
      v_upfront := COALESCE(p_upfront_minor,
                            (floor(p_monthly_minor * v_months * (1 - v_pct / 100.0) / v_round) * v_round)::INT);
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
    own_upfront_minor = CASE WHEN p_monthly_minor IS NULL THEN NULL ELSE p_upfront_minor END,
    own_price_note = CASE WHEN p_monthly_minor IS NULL THEN NULL ELSE NULLIF(btrim(COALESCE(p_note, '')), '') END,
    term_price = v_tp,
    discount_lines = v_lines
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

REVOKE ALL ON FUNCTION private.set_engagement_own_price(UUID, INT, TEXT, INT) FROM PUBLIC, anon, authenticated;

-- Studio admin: the own price a month for these clients' classes with payments still to come
-- (waiting for payment, monthly plans, term plans). NULL takes it off. Returns how many
-- enrolments changed. The clients' own % or amount off is removed when a price is set.
CREATE OR REPLACE FUNCTION public.set_own_monthly_price(
  p_person_ids UUID[], p_monthly_minor INT, p_note TEXT DEFAULT NULL, p_upfront_minor INT DEFAULT NULL
)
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
    IF private.set_engagement_own_price(v_row.id, p_monthly_minor, p_note, p_upfront_minor) THEN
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
          jsonb_build_object('people', to_jsonb(p_person_ids), 'own_monthly_minor', p_monthly_minor,
                             'own_upfront_minor', p_upfront_minor, 'enrolments', v_count));

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.set_own_monthly_price(UUID[], INT, TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_own_monthly_price(UUID[], INT, TEXT, INT) TO authenticated;

