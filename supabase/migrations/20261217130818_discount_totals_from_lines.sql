-- =============================================================================
-- Discount totals are worked out from their lines, never stored beside them
-- (docs/architecture/SINGLE-SOURCE-OF-TRUTH.md). engagements.discount_minor and
-- first_discount_minor, and job_payment_requests.discount_minor, become generated
-- columns over discount_lines, so the two can never disagree. Every value stays
-- the same: on production every row's totals already matched its lines.
--
-- The functions that set discounts now write the lines only.
-- =============================================================================

CREATE OR REPLACE FUNCTION private.discount_lines_minor(p_lines JSONB, p_first_only BOOLEAN)
RETURNS INT
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = public
AS $$
  SELECT COALESCE(sum((l->>'amount_minor')::INT), 0)::INT
  FROM jsonb_array_elements(COALESCE(p_lines, '[]'::jsonb)) l
  WHERE COALESCE((l->>'first_only')::BOOLEAN, false) = p_first_only;
$$;
-- Plain arithmetic on the row's own lines. Whoever may write a row runs it when the
-- totals are worked out, so every role that writes engagements or payment requests needs it.
REVOKE ALL ON FUNCTION private.discount_lines_minor(JSONB, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.discount_lines_minor(JSONB, BOOLEAN) TO anon, authenticated, service_role;

COMMENT ON FUNCTION private.discount_lines_minor(JSONB, BOOLEAN) IS
  'The total of the discount lines that come off every payment (false) or the first payment only (true).';

DROP TRIGGER IF EXISTS engagements_keep_class_discount ON engagements;
DROP TRIGGER IF EXISTS job_payment_requests_keep_discount ON job_payment_requests;

ALTER TABLE engagements
  DROP COLUMN discount_minor,
  DROP COLUMN first_discount_minor;
ALTER TABLE engagements
  ADD COLUMN discount_minor INT NOT NULL
    GENERATED ALWAYS AS (private.discount_lines_minor(discount_lines, false)) STORED,
  ADD COLUMN first_discount_minor INT NOT NULL
    GENERATED ALWAYS AS (private.discount_lines_minor(discount_lines, true)) STORED;

ALTER TABLE job_payment_requests DROP COLUMN discount_minor;
ALTER TABLE job_payment_requests
  ADD COLUMN discount_minor INT NOT NULL
    GENERATED ALWAYS AS (private.discount_lines_minor(discount_lines, false)) STORED;

COMMENT ON COLUMN engagements.discount_minor IS
  'Worked out from discount_lines: the discount off every payment (per month for monthly classes).';
COMMENT ON COLUMN engagements.first_discount_minor IS
  'Worked out from discount_lines: the extra discount off the first payment only (a first-payment coupon).';
COMMENT ON COLUMN job_payment_requests.discount_minor IS
  'Worked out from discount_lines: the discount behind amount_minor.';

CREATE OR REPLACE FUNCTION private.apply_class_discounts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings   class_discount_settings%ROWTYPE;
  v_offering   RECORD;
  v_season     RECORD;
  v_account_id UUID;
  v_season_id  UUID;
  v_base       INT;
  v_children   INT;
  v_first      TIMESTAMPTZ;
  v_lines      JSONB := '[]'::jsonb;
  v_emails     TEXT[];
  v_is_class   BOOLEAN;
  v_amount     INT;
  v_total      INT := 0;
  v_biggest    INT := 0;
  v_cap        INT;
  v_today      DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
BEGIN
  -- Only this trigger sets the discount; whatever the caller sent is ignored.
  NEW.discount_lines := '[]'::jsonb;
  NEW.coupon_id := NULL;

  -- Discounts have their own switch (on for every studio unless turned off).
  IF NOT private.discounts_on(NEW.tenant_id) THEN
    RETURN NEW;
  END IF;

  -- No settings row: nothing automatic, but a client discount still counts (default maximum).
  SELECT * INTO v_settings FROM class_discount_settings WHERE tenant_id = NEW.tenant_id;
  IF NOT FOUND THEN
    v_settings.combine_mode := 'add_up';
    v_settings.max_total_percent := 30;
    v_settings.sibling_enabled := false;
    v_settings.extra_class_enabled := false;
    v_settings.early_bird_enabled := false;
  END IF;
  IF NOT (v_settings.sibling_enabled OR v_settings.extra_class_enabled OR v_settings.early_bird_enabled)
     AND NOT EXISTS (SELECT 1 FROM class_discount_clients WHERE tenant_id = NEW.tenant_id) THEN
    RETURN NEW;
  END IF;

  SELECT offering_type, price_minor, season_id INTO v_offering FROM offerings WHERE id = NEW.offering_id;
  IF NOT FOUND OR v_offering.offering_type NOT IN ('class', 'appointment') OR v_offering.price_minor <= 0 THEN
    RETURN NEW;
  END IF;
  -- Sibling, extra class and early bird are class things; a booking gets the client's own discount.
  v_is_class := v_offering.offering_type = 'class';
  v_base := v_offering.price_minor;
  v_season_id := COALESCE(NEW.season_id, v_offering.season_id);

  -- Sibling: this child is the 2nd, or 3rd and more, child of the family to enrol
  -- in a class this season. A family is the same account, or children that share
  -- a parent email. The order is set by each child's first open class enrolment
  -- in the season, so a first child's extra class is not a "sibling" one.
  v_emails := private.person_contact_emails(NEW.person_id);
  IF v_is_class AND v_settings.sibling_enabled THEN
    SELECT account_id INTO v_account_id FROM people WHERE id = NEW.person_id;
    IF v_account_id IS NOT NULL OR cardinality(v_emails) > 0 THEN
      SELECT COALESCE(min(e.created_at), NEW.created_at) INTO v_first
      FROM engagements e
      JOIN offerings o ON o.id = e.offering_id
      WHERE e.tenant_id = NEW.tenant_id
        AND e.person_id = NEW.person_id
        AND e.status NOT IN ('cancelled', 'withdrawn')
        AND o.offering_type = 'class'
        AND COALESCE(e.season_id, o.season_id) IS NOT DISTINCT FROM v_season_id;

      SELECT count(DISTINCT e.person_id) INTO v_children
      FROM engagements e
      JOIN people p ON p.id = e.person_id
      JOIN offerings o ON o.id = e.offering_id
      WHERE e.tenant_id = NEW.tenant_id
        AND e.person_id <> NEW.person_id
        AND e.status NOT IN ('cancelled', 'withdrawn')
        AND e.created_at < v_first
        AND o.offering_type = 'class'
        AND COALESCE(e.season_id, o.season_id) IS NOT DISTINCT FROM v_season_id
        AND (
          (v_account_id IS NOT NULL AND p.account_id = v_account_id)
          OR (cardinality(v_emails) > 0 AND private.person_contact_emails(e.person_id) && v_emails)
        );
      IF v_children >= 1 THEN
        v_amount := private.class_discount_amount(
          v_base, v_settings.sibling_unit,
          CASE WHEN v_children >= 2 THEN v_settings.sibling_more_value ELSE v_settings.sibling_value END);
        IF v_amount > 0 THEN
          v_lines := v_lines || jsonb_build_object('kind', 'sibling', 'amount_minor', v_amount);
        END IF;
      END IF;
    END IF;
  END IF;

  -- Extra class: the same child already has an open class enrolment in the same season.
  IF v_is_class AND v_settings.extra_class_enabled AND EXISTS (
    SELECT 1 FROM engagements e
    JOIN offerings o ON o.id = e.offering_id
    WHERE e.tenant_id = NEW.tenant_id
      AND e.person_id = NEW.person_id
      AND e.offering_id <> NEW.offering_id
      AND e.status NOT IN ('cancelled', 'withdrawn')
      AND o.offering_type = 'class'
      AND COALESCE(e.season_id, o.season_id) IS NOT DISTINCT FROM v_season_id
  ) THEN
    v_amount := private.class_discount_amount(v_base, v_settings.extra_class_unit, v_settings.extra_class_value);
    IF v_amount > 0 THEN
      v_lines := v_lines || jsonb_build_object('kind', 'extra_class', 'amount_minor', v_amount);
    END IF;
  END IF;

  -- Early bird: enrolled on or before the set number of days before the season starts.
  IF v_is_class AND v_settings.early_bird_enabled AND v_season_id IS NOT NULL THEN
    SELECT start_date INTO v_season FROM seasons WHERE id = v_season_id;
    IF FOUND AND v_today <= v_season.start_date - v_settings.early_bird_days_before THEN
      v_amount := private.class_discount_amount(v_base, v_settings.early_bird_unit, v_settings.early_bird_value);
      IF v_amount > 0 THEN
        v_lines := v_lines || jsonb_build_object('kind', 'early_bird', 'amount_minor', v_amount);
      END IF;
    END IF;
  END IF;

  -- A discount the studio gave this client: matched on the child's or a parent's email.
  -- When more than one email has one, the biggest counts.
  IF cardinality(v_emails) > 0 THEN
    SELECT max(private.class_discount_amount(v_base, c.unit, c.value)) INTO v_amount
    FROM class_discount_clients c
    WHERE c.tenant_id = NEW.tenant_id AND c.email = ANY(v_emails);
    IF COALESCE(v_amount, 0) > 0 THEN
      v_lines := v_lines || jsonb_build_object('kind', 'client', 'amount_minor', v_amount);
    END IF;
  END IF;

  IF jsonb_array_length(v_lines) = 0 THEN
    RETURN NEW;
  END IF;

  -- Only the biggest one counts: keep that line alone.
  IF v_settings.combine_mode = 'biggest' THEN
    SELECT max((l->>'amount_minor')::INT) INTO v_biggest FROM jsonb_array_elements(v_lines) l;
    SELECT jsonb_build_array(l) INTO v_lines
    FROM jsonb_array_elements(v_lines) WITH ORDINALITY AS t(l, n)
    WHERE (l->>'amount_minor')::INT = v_biggest
    ORDER BY n LIMIT 1;
  END IF;

  -- Cap the total; when capped, the last lines are reduced so the lines still add up.
  v_cap := floor(v_base * v_settings.max_total_percent / 100.0)::INT;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', kind, 'amount_minor', capped) ORDER BY n), '[]'::jsonb),
         COALESCE(sum(capped), 0)
  INTO v_lines, v_total
  FROM (
    SELECT n, l->>'kind' AS kind,
           greatest(0, least((l->>'amount_minor')::INT,
             v_cap - COALESCE(sum((l->>'amount_minor')::INT) OVER (ORDER BY n ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)
           ))::INT AS capped
    FROM jsonb_array_elements(v_lines) WITH ORDINALITY AS t(l, n)
  ) c
  WHERE capped > 0;

  NEW.discount_lines := v_lines;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.keep_class_discount()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('opalswift.applying_class_coupon', true) = 'on' THEN
    RETURN NEW;
  END IF;
  NEW.discount_lines := OLD.discount_lines;
  NEW.coupon_id := OLD.coupon_id;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_class_coupon(p_engagement_id UUID, p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_eng     engagements%ROWTYPE;
  v_offering RECORD;
  v_coupon  class_discount_coupons%ROWTYPE;
  v_code    TEXT := upper(btrim(COALESCE(p_code, '')));
  v_lines   JSONB;
  v_total   INT;
  v_max     INT;
  v_amount  INT;
  v_first   BOOLEAN;
  v_used    INT;
  v_today   DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
BEGIN
  SELECT * INTO v_eng FROM engagements WHERE id = p_engagement_id FOR UPDATE;
  IF NOT FOUND OR v_eng.status <> 'pending_payment' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_payable');
  END IF;

  SELECT offering_type, price_minor INTO v_offering FROM offerings WHERE id = v_eng.offering_id;
  IF NOT FOUND OR v_offering.offering_type NOT IN ('class', 'appointment') OR v_offering.price_minor <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_class');
  END IF;

  IF v_code = '' OR NOT private.discounts_on(v_eng.tenant_id) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  SELECT * INTO v_coupon FROM class_discount_coupons
  WHERE tenant_id = v_eng.tenant_id AND code = v_code AND active;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  IF v_coupon.valid_until IS NOT NULL AND v_today > v_coupon.valid_until THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'expired');
  END IF;
  IF v_coupon.max_uses IS NOT NULL THEN
    v_used := private.coupon_uses(v_coupon.id, v_eng.id, NULL);
    IF v_used >= v_coupon.max_uses THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'used_up');
    END IF;
  END IF;

  -- The automatic lines stay as they are; any earlier coupon comes off.
  SELECT COALESCE(jsonb_agg(l ORDER BY n), '[]'::jsonb),
         COALESCE(sum((l->>'amount_minor')::INT), 0)
  INTO v_lines, v_total
  FROM jsonb_array_elements(v_eng.discount_lines) WITH ORDINALITY AS t(l, n)
  WHERE l->>'kind' <> 'coupon';

  SELECT max_total_percent INTO v_max FROM class_discount_settings WHERE tenant_id = v_eng.tenant_id;
  v_max := COALESCE(v_max, 30);
  v_amount := least(
    private.class_discount_amount(v_offering.price_minor, v_coupon.unit, v_coupon.value),
    greatest(0, floor(v_offering.price_minor * v_max / 100.0)::INT - v_total));
  IF v_amount <= 0 THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'at_maximum');
  END IF;
  v_first := v_coupon.applies_to = 'first_payment';

  PERFORM set_config('opalswift.applying_class_coupon', 'on', true);
  UPDATE engagements SET
    coupon_id = v_coupon.id,
    discount_lines = v_lines || jsonb_strip_nulls(jsonb_build_object(
      'kind', 'coupon', 'amount_minor', v_amount, 'code', v_coupon.code,
      'first_only', CASE WHEN v_first THEN true END))
  WHERE id = v_eng.id;
  PERFORM set_config('opalswift.applying_class_coupon', 'off', true);

  RETURN jsonb_build_object('ok', true, 'amount_minor', v_amount, 'first_only', v_first);
END;
$$;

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
    IF v_coupon IS NOT NULL THEN
      v_c_amount := least((v_coupon->>'amount_minor')::INT, greatest(0, v_cap - v_total));
      IF v_c_amount > 0 THEN
        v_auto := v_auto || (v_coupon || jsonb_build_object('amount_minor', v_c_amount));
      END IF;
    END IF;

    PERFORM set_config('opalswift.applying_class_coupon', 'on', true);
    UPDATE engagements SET discount_lines = v_auto WHERE id = v_row.id;
    PERFORM set_config('opalswift.applying_class_coupon', 'off', true);
    v_count := v_count + 1;
  END LOOP;

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, after_state)
  VALUES (v_tenant, auth.uid(), 'admin.client_discount_applied_now', 'class_discount_clients',
          jsonb_build_object('enrolments', v_count));

  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION private.apply_request_discounts()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_person      UUID;
  v_own_sale    BOOLEAN := NEW.shop_order_id IS NOT NULL OR NEW.class_card_id IS NOT NULL;
  v_coupon      UUID;
  v_amount_used BOOLEAN := false;
  v_lines       JSONB;
  v_total       INT;
BEGIN
  NEW.list_amount_minor := NULL;
  NEW.discount_lines := '[]'::jsonb;
  NEW.coupon_id := NULL;

  IF NEW.amount_minor <= 0 OR NOT private.discounts_on(NEW.tenant_id) THEN
    RETURN NEW;
  END IF;

  SELECT person_id INTO v_person FROM engagements WHERE id = NEW.engagement_id;

  IF NOT v_own_sale THEN
    -- A fixed client discount already came off another payment of this shoot.
    v_amount_used := EXISTS (
      SELECT 1 FROM job_payment_requests r, jsonb_array_elements(r.discount_lines) l
      JOIN class_discount_clients c ON c.tenant_id = NEW.tenant_id AND c.unit = 'amount'
      WHERE r.engagement_id = NEW.engagement_id AND r.status <> 'cancelled'
        AND r.shop_order_id IS NULL AND r.class_card_id IS NULL
        AND l->>'kind' = 'client');
    -- A percentage coupon on this shoot carries on to its later payments.
    SELECT r.coupon_id INTO v_coupon
    FROM job_payment_requests r JOIN class_discount_coupons c ON c.id = r.coupon_id
    WHERE r.engagement_id = NEW.engagement_id AND r.status <> 'cancelled'
      AND r.shop_order_id IS NULL AND r.class_card_id IS NULL
      AND c.unit = 'percent' AND c.active
    ORDER BY r.created_at DESC LIMIT 1;
  END IF;

  v_lines := private.request_discount_lines(
    NEW.tenant_id, NEW.amount_minor,
    CASE WHEN v_person IS NULL THEN '{}'::TEXT[] ELSE private.person_contact_emails(v_person) END,
    v_coupon, v_amount_used);
  SELECT COALESCE(sum((l->>'amount_minor')::INT), 0) INTO v_total FROM jsonb_array_elements(v_lines) l;
  IF v_total > 0 THEN
    NEW.list_amount_minor := NEW.amount_minor;
    NEW.amount_minor := NEW.amount_minor - v_total;
    NEW.discount_lines := v_lines;
    NEW.coupon_id := v_coupon;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.keep_request_discount()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_setting('opalswift.applying_class_coupon', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF NEW.amount_minor IS DISTINCT FROM OLD.amount_minor AND OLD.status NOT IN ('paid', 'refunded_manual') THEN
    NEW.list_amount_minor := NULL;
    NEW.discount_lines := '[]'::jsonb;
    NEW.coupon_id := NULL;
    RETURN NEW;
  END IF;
  NEW.list_amount_minor := OLD.list_amount_minor;
  NEW.discount_lines := OLD.discount_lines;
  NEW.coupon_id := OLD.coupon_id;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_request_coupon(p_token TEXT, p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req     job_payment_requests%ROWTYPE;
  v_coupon  class_discount_coupons%ROWTYPE;
  v_code    TEXT := upper(btrim(COALESCE(p_code, '')));
  v_today   DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
  v_person  UUID;
  v_emails  TEXT[];
  v_own     BOOLEAN;
  v_used    INT;
  v_target  RECORD;
  v_lines   JSONB;
  v_total   INT;
  v_amount  INT := 0;
BEGIN
  SELECT * INTO v_req FROM job_payment_requests WHERE public_token = p_token FOR UPDATE;
  IF NOT FOUND OR v_req.status NOT IN ('pending', 'sent') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_payable');
  END IF;
  IF v_code = '' OR NOT private.discounts_on(v_req.tenant_id) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  SELECT * INTO v_coupon FROM class_discount_coupons
  WHERE tenant_id = v_req.tenant_id AND code = v_code AND active;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;
  IF v_coupon.valid_until IS NOT NULL AND v_today > v_coupon.valid_until THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'expired');
  END IF;
  v_own := v_req.shop_order_id IS NOT NULL OR v_req.class_card_id IS NOT NULL;
  IF v_coupon.max_uses IS NOT NULL THEN
    v_used := private.coupon_uses(v_coupon.id, NULL, v_req.id)
            - CASE WHEN NOT v_own AND EXISTS (
                SELECT 1 FROM job_payment_requests
                WHERE engagement_id = v_req.engagement_id AND coupon_id = v_coupon.id AND id <> v_req.id
                  AND status <> 'cancelled' AND shop_order_id IS NULL AND class_card_id IS NULL)
              THEN 1 ELSE 0 END;
    IF v_used >= v_coupon.max_uses THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'used_up');
    END IF;
  END IF;

  SELECT person_id INTO v_person FROM engagements WHERE id = v_req.engagement_id;
  v_emails := CASE WHEN v_person IS NULL THEN '{}'::TEXT[] ELSE private.person_contact_emails(v_person) END;

  PERFORM set_config('opalswift.applying_class_coupon', 'on', true);
  FOR v_target IN
    SELECT * FROM job_payment_requests r
    WHERE r.id = v_req.id
       OR (v_coupon.unit = 'percent' AND NOT v_own
           AND r.engagement_id = v_req.engagement_id AND r.status IN ('pending', 'sent')
           AND r.shop_order_id IS NULL AND r.class_card_id IS NULL)
    ORDER BY (r.id = v_req.id) DESC, r.created_at
  LOOP
    v_lines := private.request_discount_lines(
      v_target.tenant_id, COALESCE(v_target.list_amount_minor, v_target.amount_minor), v_emails, v_coupon.id,
      -- keep a fixed client discount where it already is
      NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_target.discount_lines) l WHERE l->>'kind' = 'client')
        AND EXISTS (SELECT 1 FROM job_payment_requests o, jsonb_array_elements(o.discount_lines) l
                    WHERE NOT v_own AND o.engagement_id = v_target.engagement_id AND o.id <> v_target.id
                      AND o.status <> 'cancelled' AND l->>'kind' = 'client'));
    SELECT COALESCE(sum((l->>'amount_minor')::INT), 0) INTO v_total FROM jsonb_array_elements(v_lines) l;
    IF v_target.id = v_req.id THEN
      SELECT COALESCE(sum((l->>'amount_minor')::INT), 0) INTO v_amount
      FROM jsonb_array_elements(v_lines) l WHERE l->>'kind' = 'coupon';
      IF v_amount <= 0 THEN
        PERFORM set_config('opalswift.applying_class_coupon', 'off', true);
        RETURN jsonb_build_object('ok', false, 'reason', 'at_maximum');
      END IF;
    END IF;
    UPDATE job_payment_requests SET
      list_amount_minor = COALESCE(v_target.list_amount_minor, v_target.amount_minor),
      amount_minor = COALESCE(v_target.list_amount_minor, v_target.amount_minor) - v_total,
      discount_lines = v_lines,
      coupon_id = v_coupon.id
    WHERE id = v_target.id;
  END LOOP;
  PERFORM set_config('opalswift.applying_class_coupon', 'off', true);

  RETURN jsonb_build_object('ok', true, 'amount_minor', v_amount, 'first_only', false);
END;
$$;

CREATE TRIGGER engagements_keep_class_discount
  BEFORE UPDATE OF discount_lines, coupon_id ON engagements
  FOR EACH ROW EXECUTE FUNCTION private.keep_class_discount();

CREATE TRIGGER job_payment_requests_keep_discount
  BEFORE UPDATE OF amount_minor, list_amount_minor, discount_lines, coupon_id ON job_payment_requests
  FOR EACH ROW EXECUTE FUNCTION private.keep_request_discount();
