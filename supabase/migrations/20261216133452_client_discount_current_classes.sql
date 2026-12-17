-- Special price for the classes a client is already in (owner, 16 Dec 2026: "a way for me to
-- change the price just for them, e.g. the 2 families that signed up first get the discounted
-- price"). A client's own discount (class_discount_clients) was only worked out when an
-- enrolment was made. This lets the studio apply it, or take it off, on the enrolments that
-- still have payments to come: places waiting for payment, monthly classes and term plans.
-- Payments already made are never changed. The other discount lines stay as they are; the
-- studio's "biggest only" choice and maximum still apply, and a coupon keeps its place on top.

CREATE OR REPLACE FUNCTION public.apply_client_discount_now(p_emails TEXT[])
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant   UUID := get_my_tenant_id();
  v_emails   TEXT[];
  v_settings class_discount_settings%ROWTYPE;
  v_mode     TEXT := 'add_up';
  v_max_pct  INT := 30;
  v_row      RECORD;
  v_base     INT;
  v_client   INT;
  v_auto     JSONB;
  v_coupon   JSONB;
  v_biggest  INT;
  v_cap      INT;
  v_total    INT;
  v_c_amount INT;
  v_first    BOOLEAN;
  v_count    INT := 0;
BEGIN
  PERFORM private.assert_studio_admin(v_tenant);
  SELECT COALESCE(array_agg(DISTINCT lower(btrim(e))), '{}') INTO v_emails
  FROM unnest(COALESCE(p_emails, '{}')) e WHERE btrim(e) <> '';
  IF cardinality(v_emails) = 0 OR NOT private.discounts_on(v_tenant) THEN
    RETURN 0;
  END IF;

  SELECT * INTO v_settings FROM class_discount_settings WHERE tenant_id = v_tenant;
  IF FOUND THEN
    v_mode := v_settings.combine_mode;
    v_max_pct := v_settings.max_total_percent;
  END IF;

  FOR v_row IN
    SELECT e.id, e.person_id, e.discount_lines, o.price_minor
    FROM engagements e
    JOIN offerings o ON o.id = e.offering_id
    WHERE e.tenant_id = v_tenant
      AND o.offering_type IN ('class', 'appointment')
      AND o.price_minor > 0
      AND (e.status = 'pending_payment'
           OR (e.status = 'active' AND (o.billing_mode = 'recurring' OR e.term_price IS NOT NULL)))
      AND private.person_contact_emails(e.person_id) && v_emails
    FOR UPDATE OF e
  LOOP
    v_base := v_row.price_minor;

    -- The client's own discount now on file (any of their emails; the biggest counts).
    SELECT COALESCE(max(private.class_discount_amount(v_base, c.unit, c.value)), 0) INTO v_client
    FROM class_discount_clients c
    WHERE c.tenant_id = v_tenant AND c.email = ANY(private.person_contact_emails(v_row.person_id));

    -- The automatic lines without the old client line; the coupon is set aside.
    SELECT COALESCE(jsonb_agg(l ORDER BY n), '[]'::jsonb) INTO v_auto
    FROM jsonb_array_elements(COALESCE(v_row.discount_lines, '[]'::jsonb)) WITH ORDINALITY AS t(l, n)
    WHERE l->>'kind' NOT IN ('client', 'coupon');
    SELECT l INTO v_coupon
    FROM jsonb_array_elements(COALESCE(v_row.discount_lines, '[]'::jsonb)) l
    WHERE l->>'kind' = 'coupon' LIMIT 1;

    IF v_client > 0 THEN
      v_auto := v_auto || jsonb_build_object('kind', 'client', 'amount_minor', v_client);
    END IF;

    -- Only the biggest one counts: keep that line alone.
    IF v_mode = 'biggest' AND jsonb_array_length(v_auto) > 1 THEN
      SELECT max((l->>'amount_minor')::INT) INTO v_biggest FROM jsonb_array_elements(v_auto) l;
      SELECT jsonb_build_array(l) INTO v_auto
      FROM jsonb_array_elements(v_auto) WITH ORDINALITY AS t(l, n)
      WHERE (l->>'amount_minor')::INT = v_biggest
      ORDER BY n LIMIT 1;
    END IF;

    -- The studio's maximum; the last lines are reduced so the lines still add up.
    v_cap := floor(v_base * v_max_pct / 100.0)::INT;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', kind, 'amount_minor', capped) ORDER BY n), '[]'::jsonb),
           COALESCE(sum(capped), 0)
    INTO v_auto, v_total
    FROM (
      SELECT n, l->>'kind' AS kind,
             greatest(0, least((l->>'amount_minor')::INT,
               v_cap - COALESCE(sum((l->>'amount_minor')::INT) OVER (ORDER BY n ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)
             ))::INT AS capped
      FROM jsonb_array_elements(v_auto) WITH ORDINALITY AS t(l, n)
    ) c
    WHERE capped > 0;

    -- A coupon stays on top, within what is left of the maximum.
    v_c_amount := 0;
    v_first := false;
    IF v_coupon IS NOT NULL THEN
      v_c_amount := least((v_coupon->>'amount_minor')::INT, greatest(0, v_cap - v_total));
      v_first := COALESCE((v_coupon->>'first_only')::BOOLEAN, false);
      IF v_c_amount > 0 THEN
        v_auto := v_auto || (v_coupon || jsonb_build_object('amount_minor', v_c_amount));
      END IF;
    END IF;

    PERFORM set_config('opalswift.applying_class_coupon', 'on', true);
    UPDATE engagements SET
      discount_lines = v_auto,
      discount_minor = v_total + CASE WHEN v_first THEN 0 ELSE v_c_amount END,
      first_discount_minor = CASE WHEN v_first THEN v_c_amount ELSE 0 END
    WHERE id = v_row.id;
    PERFORM set_config('opalswift.applying_class_coupon', 'off', true);
    v_count := v_count + 1;
  END LOOP;

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, after_state)
  VALUES (v_tenant, auth.uid(), 'admin.client_discount_applied_now', 'class_discount_clients',
          jsonb_build_object('enrolments', v_count));

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_client_discount_now(TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_client_discount_now(TEXT[]) TO authenticated;

COMMENT ON FUNCTION public.apply_client_discount_now(TEXT[]) IS
  'Studio admin: apply (or take off) a client''s own discount on their enrolments with payments still to come. Payments already made are not changed.';
