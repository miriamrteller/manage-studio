-- =============================================================================
-- One gentle pause for every studio that stops paying (owner, 31 Dec 2026).
--
-- "yes, lets have the same rule for all non paying clients", "first freeze certain admin
-- actions, then all admin then their clients access", and she chose 7, 14 and 28 days. The steps
-- are PAUSE_STEP_DAYS in packages/shared/src/platformPlan.ts; client bookings are the database's
-- part (the admin steps are the app's).
--
-- * private.studio_plan_ended_on(studio) now also ends a plan whose card was declined on every
--   try (the due day, 3 and 7 days later, PLAN_RETRY_DAYS): its last day is the last try. Until
--   now such a studio kept everything for ever, with a banner only (10 Nov 2026). Free time
--   OpalSwift gave the studio still comes first. A new card alone doesn't open it: only a payment
--   does. save_studio_card_token keeps the used tries on such a plan; the card is charged at once,
--   and if that charge never runs, the next daily run tries the new card once.
-- * studio_taking_new_bookings: client pages take bookings for 28 days after a plan stops (was 5).
-- * After a free trial, bookings also stay open 28 days (bookingsCloseAfterTrial, which new
--   studios store in tenants.bookings_close_at). Studios that signed up before stored 5 days; the
--   rule reads the later of the two, so no saved value changes. Studios OpalSwift set up have no
--   booking day and are untouched.
-- * tenants.pause_emails_sent: which pause emails a studio was sent, so each goes once.
-- Nothing is deleted, and links to pay money already owed keep working.
-- To undo: put both functions back as in 20261229203700_cancelled_plan_ends.sql; the column can stay.
-- =============================================================================
SET lock_timeout = '10s';

ALTER TABLE tenants ADD COLUMN IF NOT EXISTS pause_emails_sent TEXT[] NOT NULL DEFAULT '{}';
COMMENT ON COLUMN tenants.pause_emails_sent IS
  'Pause emails sent to a studio that stopped paying, as "<day it stopped>:<email>", so each goes once (platform-pause-emails.ts).';
-- tenants has column-level SELECT grants: every new column must be readable by
-- authenticated (supabase/tests/security/run.sh). The list holds no personal data.
GRANT SELECT (pause_emails_sent) ON TABLE public.tenants TO authenticated;

CREATE OR REPLACE FUNCTION private.studio_plan_ended_on(p_tenant_id UUID)
RETURNS DATE
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT e.last_day
    FROM studio_subscriptions s
    CROSS JOIN LATERAL (
      -- GREATEST skips empty values. Founders are free to the end of 2026.
      SELECT GREATEST(
        CASE WHEN s.cancel_at_period_end THEN s.next_charge_on ELSE s.next_charge_on + 7 END,
        s.free_until,
        CASE WHEN s.founder THEN DATE '2026-12-31' END
      ) AS last_day
    ) e
   WHERE s.tenant_id = p_tenant_id
     AND s.next_charge_on IS NOT NULL
     AND (s.cancel_at_period_end OR coalesce(s.failed_attempts, 0) >= 3)
     AND e.last_day < (now() AT TIME ZONE 'Asia/Jerusalem')::date;
$$;
COMMENT ON FUNCTION private.studio_plan_ended_on(UUID) IS
  'The last day of a studio''s OpalSwift plan that stopped (cancelled, or declined on every try), once that day is over; NULL while a plan runs.';
REVOKE ALL ON FUNCTION private.studio_plan_ended_on(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.studio_taking_new_bookings(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT EXISTS (
    SELECT 1
      FROM tenants t
      CROSS JOIN LATERAL (SELECT private.studio_plan_ended_on(t.id) AS last_day) p
     WHERE t.id = p_tenant_id
       AND CASE
         WHEN p.last_day IS NOT NULL THEN
           p.last_day + 28 < (now() AT TIME ZONE 'Asia/Jerusalem')::date
           AND (t.trial_ends_at IS NULL OR t.trial_ends_at <= now())
           AND (t.bookings_close_at IS NULL OR GREATEST(t.bookings_close_at, t.trial_ends_at + interval '28 days') <= now())
         ELSE
           t.bookings_close_at IS NOT NULL
           AND GREATEST(t.bookings_close_at, t.trial_ends_at + interval '28 days') <= now()
           AND NOT EXISTS (
             SELECT 1 FROM studio_subscriptions s
              WHERE s.tenant_id = t.id AND s.card_token_enc IS NOT NULL
           )
       END
  );
$$;
COMMENT ON FUNCTION public.studio_taking_new_bookings(UUID) IS
  'False once a studio''s free trial, or its OpalSwift plan, stopped more than 28 days ago with no plan running.';
REVOKE ALL ON FUNCTION public.studio_taking_new_bookings(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.studio_taking_new_bookings(UUID) TO anon, authenticated, service_role;

-- A new card alone never opens a studio whose plan ended unpaid (owner, 31 Dec 2026: the
-- outstanding bill is paid to unlock the studio). Same function as 20261224215004, one rule changed.
CREATE OR REPLACE FUNCTION save_studio_card_token(
  p_tenant_id        UUID,
  p_token            TEXT,
  p_last4            TEXT,
  p_expiry           TEXT,
  p_next_charge_on   DATE,
  p_billing_interval TEXT DEFAULT NULL,
  p_setup_included   BOOLEAN DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF NOT is_service_role() THEN
    RAISE EXCEPTION 'save_studio_card_token: service_role only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_token IS NULL OR btrim(p_token) = '' THEN
    RAISE EXCEPTION 'p_token is required';
  END IF;
  IF p_billing_interval IS NOT NULL AND p_billing_interval NOT IN ('month', 'year') THEN
    RAISE EXCEPTION 'p_billing_interval must be month or year';
  END IF;
  INSERT INTO studio_subscriptions AS s (
    tenant_id, card_token_enc, card_last4, card_expiry, card_saved_at, next_charge_on, paid_through,
    billing_interval, setup_included, cancel_at_period_end, failed_attempts, last_failed_at, updated_at
  ) VALUES (
    p_tenant_id,
    pgp_sym_encrypt(btrim(p_token), get_app_encryption_key()),
    CASE WHEN p_last4 ~ '^[0-9]{4}$' THEN p_last4 END,
    CASE WHEN p_expiry ~ '^[0-9]{2}/[0-9]{2}$' THEN p_expiry END,
    now(), p_next_charge_on, p_next_charge_on,
    coalesce(p_billing_interval, 'month'), coalesce(p_setup_included, false), false, 0, NULL, now()
  )
  ON CONFLICT (tenant_id) DO UPDATE SET
    card_token_enc       = EXCLUDED.card_token_enc,
    card_last4           = EXCLUDED.card_last4,
    card_expiry          = EXCLUDED.card_expiry,
    card_saved_at        = EXCLUDED.card_saved_at,
    next_charge_on       = coalesce(p_next_charge_on, s.next_charge_on),
    paid_through         = coalesce(p_next_charge_on, s.paid_through),
    billing_interval     = coalesce(p_billing_interval, s.billing_interval),
    setup_included       = s.setup_included OR coalesce(p_setup_included, false),
    -- A new plan payment starts the plan again; a card change alone keeps a cancellation.
    cancel_at_period_end = CASE WHEN p_next_charge_on IS NULL THEN s.cancel_at_period_end ELSE false END,
    -- A new card on a plan that ended unpaid (every try declined) doesn't open the studio: only a
    -- payment does (the card check charges it at once). Any other card change starts the tries again.
    failed_attempts      = CASE WHEN p_next_charge_on IS NULL AND coalesce(s.failed_attempts, 0) >= 3 THEN s.failed_attempts ELSE 0 END,
    last_failed_at       = CASE WHEN p_next_charge_on IS NULL AND coalesce(s.failed_attempts, 0) >= 3 THEN s.last_failed_at ELSE NULL END,
    updated_at           = now();
END;
$$;
REVOKE ALL ON FUNCTION save_studio_card_token(UUID, TEXT, TEXT, TEXT, DATE, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION save_studio_card_token(UUID, TEXT, TEXT, TEXT, DATE, TEXT, BOOLEAN) TO service_role;
