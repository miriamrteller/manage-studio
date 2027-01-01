-- =============================================================================
-- Founder free-until follow-ups (second read of 20270101113300):
-- * Changing a place's day takes the same lock as using a code, so the two never cross: the place
--   and its studio always end up with the same day.
-- * founder_invitation_free_until: the day the invitation may promise, only when it is true when the
--   email is sent (not passed, and no studio known by that email has a saved card or no trial).
-- * Founder places shows, for a place already used, the day that studio is really free until.
-- No data is changed.
-- =============================================================================
SET lock_timeout = '10s';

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
  -- The lock claim_private_offer_for holds: a code used at this moment sees the new day, or its
  -- claim is already saved and is moved below.
  PERFORM pg_advisory_xact_lock(hashtext('platform_private_offer'));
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

-- The place's day, only if a studio using the code now would get it. NULL otherwise.
CREATE OR REPLACE FUNCTION founder_invitation_free_until(p_id UUID)
RETURNS DATE
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT k.free_until
    FROM platform_private_codes k
   WHERE k.id = p_id
     AND k.free_until > (now() AT TIME ZONE 'Asia/Jerusalem')::date
     AND NOT EXISTS (
       SELECT 1 FROM tenants t
        WHERE lower(btrim(k.email)) = ANY(private.studio_emails(t.id))
          AND (t.trial_ends_at IS NULL
               OR EXISTS (SELECT 1 FROM studio_subscriptions s WHERE s.tenant_id = t.id AND s.card_token_enc IS NOT NULL))
     );
$$;
REVOKE ALL ON FUNCTION founder_invitation_free_until(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION founder_invitation_free_until(UUID) TO service_role;

-- As in 20270101113300, plus studio_free_until: for a used place, the last day its studio is free
-- when that was moved from the usual trial and still lies ahead (NULL: the usual trial, or a plan).
DROP FUNCTION IF EXISTS platform_founder_places();
CREATE FUNCTION platform_founder_places()
RETURNS TABLE (id UUID, email TEXT, code TEXT, last_day DATE, invited_at TIMESTAMPTZ, running BOOLEAN,
               studio TEXT, studio_name TEXT, call TEXT, call_at TIMESTAMPTZ, free_call BOOLEAN, free_until DATE,
               studio_free_until DATE)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM private.platform_owner_only();
  RETURN QUERY
  SELECT k.id, k.email, k.code, k.last_day, k.invited_at, private.founder_place_used(k),
         CASE WHEN c.tenant_id IS NULL THEN 'none' WHEN private.founder_paid(c.tenant_id) THEN 'paying' ELSE 'open' END,
         t.name,
         CASE WHEN b.no_show THEN 'missed' WHEN b.starts_at IS NULL THEN 'none' WHEN b.ends_at <= now() THEN 'done' ELSE 'booked' END,
         b.starts_at, k.coupon_id IS NOT NULL, k.free_until,
         CASE WHEN t.signup_trial_ends_at IS NOT NULL AND t.trial_ends_at > now()
                   AND NOT private.founder_paid(c.tenant_id)
                   AND NOT EXISTS (SELECT 1 FROM studio_subscriptions s WHERE s.tenant_id = t.id AND s.card_token_enc IS NOT NULL)
              THEN (t.trial_ends_at AT TIME ZONE 'Asia/Jerusalem')::date END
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
