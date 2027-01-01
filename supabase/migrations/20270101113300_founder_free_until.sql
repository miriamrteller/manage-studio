-- =============================================================================
-- Free until, kept on each founder place (owner, 1 Jan 2027: her founder email promises the first
-- founders free time; she chooses each founder by hand).
--
-- * platform_private_offer.free_until: the day the owner sets in Founder places (optional). Each
--   place given afterwards copies it, like the soft step; no day is fixed in code.
-- * platform_private_codes.free_until: that place's own day, which the owner can change or clear.
-- * When the code is used (claim_private_offer_for), or the owner changes a used place's day, the
--   studio's trial end moves to the end of that day, Israel time, only ever later. One shared
--   function does the moving: private.move_free_until, which platform_set_free_until (Platform ->
--   Features) now uses too, so there is one way to move a trial end.
-- No data is changed.
-- =============================================================================
SET lock_timeout = '10s';

ALTER TABLE platform_private_offer ADD COLUMN IF NOT EXISTS free_until DATE;
COMMENT ON COLUMN platform_private_offer.free_until IS
  'Places given from now on are free until the end of this day (Israel time). NULL: the usual trial.';
ALTER TABLE platform_private_codes ADD COLUMN IF NOT EXISTS free_until DATE;
COMMENT ON COLUMN platform_private_codes.free_until IS
  'This place''s studio is free until the end of this day once it uses the code; only ever later. NULL: the usual trial.';

-- A new place keeps the offer's soft step and free-until day as they were when it was given.
CREATE OR REPLACE FUNCTION private.founder_place_keeps_step()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  SELECT o.step_agorot, o.step_months,
         CASE WHEN o.free_until > (now() AT TIME ZONE 'Asia/Jerusalem')::date THEN o.free_until END
    INTO NEW.step_agorot, NEW.step_months, NEW.free_until
    FROM platform_private_offer o;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.founder_place_keeps_step() FROM PUBLIC, anon, authenticated;

-- The one way a trial end moves. p_only_later: a founder's day never shortens free time already
-- given. Refusals as platform_set_free_until had them (20261230004500).
CREATE OR REPLACE FUNCTION private.move_free_until(p_tenant_id UUID, p_day DATE, p_only_later BOOLEAN)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_today DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
  v_old   TIMESTAMPTZ;
  v_close TIMESTAMPTZ;
  v_new   TIMESTAMPTZ;
BEGIN
  SELECT trial_ends_at, bookings_close_at INTO v_old, v_close FROM tenants WHERE id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Studio not found';
  END IF;
  -- A studio OpalSwift set up has no end: a day here would only start one.
  IF v_old IS NULL THEN
    RAISE EXCEPTION 'free_until_no_trial' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM studio_subscriptions WHERE tenant_id = p_tenant_id AND card_token_enc IS NOT NULL) THEN
    RAISE EXCEPTION 'free_until_on_plan' USING ERRCODE = 'check_violation';
  END IF;
  IF p_day IS NULL OR p_day <= v_today OR p_day > v_today + 366 THEN
    RAISE EXCEPTION 'free_until_bad_day' USING ERRCODE = 'check_violation';
  END IF;

  -- The last second of that day in Israel: the studio reads that day as its last free one.
  v_new := ((p_day + 1)::timestamp AT TIME ZONE 'Asia/Jerusalem') - interval '1 second';
  IF p_only_later AND v_new <= v_old THEN
    RETURN v_old;
  END IF;
  UPDATE tenants SET
    signup_trial_ends_at = COALESCE(signup_trial_ends_at, v_old),
    trial_ends_at        = v_new,
    -- New bookings pause as long after the end as before.
    bookings_close_at    = v_new + (v_close - v_old),
    -- The emails about the end go again, for the new day.
    trial_emails_sent    = '{}',
    updated_at           = now()
  WHERE id = p_tenant_id;

  -- A founder's price is held as long as its trial and the days after it, so free time never costs
  -- a founder its price. Never shorter, and a place that ran out stays free.
  UPDATE platform_private_claims
     SET held_until = greatest(held_until, coalesce(v_new + (v_close - v_old), v_new))
   WHERE tenant_id = p_tenant_id AND held_until > now();

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, before_state, after_state)
  VALUES (p_tenant_id, auth.uid(), 'UPDATE', 'free_until', p_tenant_id,
          jsonb_build_object('trial_ends_at', v_old), jsonb_build_object('trial_ends_at', v_new));
  RETURN v_new;
END;
$$;
REVOKE ALL ON FUNCTION private.move_free_until(UUID, DATE, BOOLEAN) FROM PUBLIC, anon, authenticated;

-- Platform -> Features: the owner gives one studio a day, earlier or later, as before.
CREATE OR REPLACE FUNCTION platform_set_free_until(p_tenant_id UUID, p_day DATE)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT COALESCE(is_super_admin(), false) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN private.move_free_until(p_tenant_id, p_day, false);
END;
$$;
REVOKE ALL ON FUNCTION platform_set_free_until(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION platform_set_free_until(UUID, DATE) TO authenticated;

-- A founder's studio gets its place's free time. It never stops the code being used: a studio on a
-- plan, one with no trial, or a day already passed simply keeps the end it has.
CREATE OR REPLACE FUNCTION private.founder_free_time(p_tenant_id UUID, p_day DATE)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_day IS NULL OR p_day <= (now() AT TIME ZONE 'Asia/Jerusalem')::date THEN RETURN; END IF;
  BEGIN
    PERFORM private.move_free_until(p_tenant_id, p_day, true);
  EXCEPTION WHEN check_violation THEN
    -- safe: on a plan or without a trial there is no free time to give; the place still stands.
    NULL;
  END;
END;
$$;
REVOKE ALL ON FUNCTION private.founder_free_time(UUID, DATE) FROM PUBLIC, anon, authenticated;

-- As in 20261229160000, plus the place's free time once the claim is saved.
CREATE OR REPLACE FUNCTION claim_private_offer_for(p_tenant_id UUID, p_code TEXT)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_code platform_private_codes%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('platform_private_offer'));
  IF EXISTS (SELECT 1 FROM private_offer_for_studio(p_tenant_id)) THEN RETURN 'ok'; END IF;
  SELECT * INTO v_code FROM platform_private_codes WHERE code = upper(btrim(p_code));
  IF v_code.id IS NULL THEN RETURN 'unknown_code'; END IF;
  IF NOT v_code.email = ANY(private.studio_emails(p_tenant_id)) THEN RETURN 'other_email'; END IF;
  IF EXISTS (SELECT 1 FROM platform_payments WHERE tenant_id = p_tenant_id AND status = 'succeeded' AND live_price)
     OR EXISTS (SELECT 1 FROM studio_subscriptions WHERE tenant_id = p_tenant_id AND monthly_amount_agorot > 0) THEN
    RETURN 'not_new';
  END IF;
  IF NOT private.founder_place_used(v_code)
     OR EXISTS (SELECT 1 FROM platform_private_claims WHERE code_id = v_code.id) THEN
    RETURN 'ended';
  END IF;
  INSERT INTO platform_private_claims AS c (tenant_id, code_id, held_until)
  SELECT t.id, v_code.id, greatest(coalesce(t.bookings_close_at, t.trial_ends_at, now()), now() + interval '3 days')
    FROM tenants t WHERE t.id = p_tenant_id
  ON CONFLICT (tenant_id) DO UPDATE
    SET code_id = EXCLUDED.code_id, held_until = EXCLUDED.held_until, claimed_at = now();
  PERFORM private.founder_free_time(p_tenant_id, v_code.free_until);
  RETURN 'ok';
END;
$$;
REVOKE ALL ON FUNCTION claim_private_offer_for(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION claim_private_offer_for(UUID, TEXT) TO service_role;

-- Founder places: the offer and each place show their free-until day.
DROP FUNCTION IF EXISTS platform_founder_offer();
CREATE FUNCTION platform_founder_offer()
RETURNS TABLE (monthly_agorot INT, places INT, used INT, free_call BOOLEAN, free_until DATE)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM private.platform_owner_only();
  RETURN QUERY
  SELECT o.monthly_agorot, o.places,
         (SELECT count(*)::INT FROM platform_private_codes k WHERE private.founder_place_used(k)),
         EXISTS (SELECT 1 FROM platform_setup_calls WHERE current),
         o.free_until
    FROM platform_private_offer o;
END;
$$;
REVOKE ALL ON FUNCTION platform_founder_offer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION platform_founder_offer() TO authenticated;

-- The day places given from now on copy. NULL clears it.
CREATE OR REPLACE FUNCTION save_platform_founder_free_until(p_day DATE)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_today DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
BEGIN
  PERFORM private.platform_owner_only();
  IF p_day IS NOT NULL AND (p_day <= v_today OR p_day > v_today + 366) THEN
    RAISE EXCEPTION 'free_until_bad_day' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE platform_private_offer SET free_until = p_day, updated_at = now();
  IF NOT FOUND THEN RAISE EXCEPTION 'founder_offer_not_set' USING ERRCODE = 'P0001'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION save_platform_founder_free_until(DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION save_platform_founder_free_until(DATE) TO authenticated;

-- One place's day. A place already used moves its studio's trial end too, only ever later: clearing
-- it, or an earlier day, never takes free time back.
CREATE OR REPLACE FUNCTION set_founder_place_free_until(p_id UUID, p_day DATE)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_today  DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
  v_tenant UUID;
BEGIN
  PERFORM private.platform_owner_only();
  IF p_day IS NOT NULL AND (p_day <= v_today OR p_day > v_today + 366) THEN
    RAISE EXCEPTION 'free_until_bad_day' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE platform_private_codes SET free_until = p_day WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'founder_place_not_found' USING ERRCODE = 'P0001'; END IF;
  SELECT c.tenant_id INTO v_tenant FROM platform_private_claims c WHERE c.code_id = p_id;
  IF v_tenant IS NOT NULL THEN
    PERFORM private.founder_free_time(v_tenant, p_day);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION set_founder_place_free_until(UUID, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION set_founder_place_free_until(UUID, DATE) TO authenticated;

-- As in 20261229160000, plus free_until.
DROP FUNCTION IF EXISTS platform_founder_places();
CREATE FUNCTION platform_founder_places()
RETURNS TABLE (id UUID, email TEXT, code TEXT, last_day DATE, invited_at TIMESTAMPTZ, running BOOLEAN,
               studio TEXT, studio_name TEXT, call TEXT, call_at TIMESTAMPTZ, free_call BOOLEAN, free_until DATE)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM private.platform_owner_only();
  RETURN QUERY
  SELECT k.id, k.email, k.code, k.last_day, k.invited_at, private.founder_place_used(k),
         CASE WHEN c.tenant_id IS NULL THEN 'none' WHEN private.founder_paid(c.tenant_id) THEN 'paying' ELSE 'open' END,
         t.name,
         CASE WHEN b.no_show THEN 'missed' WHEN b.starts_at IS NULL THEN 'none' WHEN b.ends_at <= now() THEN 'done' ELSE 'booked' END,
         b.starts_at, k.coupon_id IS NOT NULL, k.free_until
    FROM platform_private_codes k
    LEFT JOIN platform_private_claims c ON c.code_id = k.id
    LEFT JOIN tenants t ON t.id = c.tenant_id
    LEFT JOIN LATERAL (
      SELECT * FROM private.setup_call_bookings(ARRAY[k.email]) x
       WHERE x.no_show OR x.status NOT IN ('cancelled', 'withdrawn', 'pending_payment')
       ORDER BY x.starts_at DESC LIMIT 1
    ) b ON true
   ORDER BY k.created_at DESC, k.email;
END;
$$;
REVOKE ALL ON FUNCTION platform_founder_places() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION platform_founder_places() TO authenticated;
