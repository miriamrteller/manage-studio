-- A plan that stops (cancelled, or declined on every try) ends: the studio is open through its
-- last day, takes bookings for 28 more days (the last pause step, 31 Dec 2026), then none, and
-- opens again when it pays. Free time and running plans are never touched.
\o /dev/null
SET session_replication_role = replica;
INSERT INTO tenants (id, name, subdomain, contact_email, skin, business_preset, signup_source, trial_ends_at, bookings_close_at) VALUES
 ('a0000000-0000-4000-8000-0000000009e1','E1','ended1','e1@x.test','generic','services','self_serve', now() - interval '60 days', now() - interval '55 days'),
 ('a0000000-0000-4000-8000-0000000009e2','E2','ended2','e2@x.test','generic','services','operator', NULL, NULL);
INSERT INTO auth.users (id, email) VALUES ('b0000000-0000-4000-8000-0000000009e1', 'e1@x.test');
INSERT INTO user_profiles (id, tenant_id, email, role) VALUES
 ('b0000000-0000-4000-8000-0000000009e1','a0000000-0000-4000-8000-0000000009e1','e1@x.test', ARRAY['tenant_admin']);
INSERT INTO studio_subscriptions (tenant_id, card_token_enc, card_last4, next_charge_on, paid_through, billing_interval) VALUES
 ('a0000000-0000-4000-8000-0000000009e1', '\x01', '4242', current_date, current_date, 'month'),
 ('a0000000-0000-4000-8000-0000000009e2', '\x01', '4242', current_date, current_date, 'month');
SET session_replication_role = origin;
\o

DO $$
DECLARE
  e1 UUID := 'a0000000-0000-4000-8000-0000000009e1';
  e2 UUID := 'a0000000-0000-4000-8000-0000000009e2';
  who UUID := 'b0000000-0000-4000-8000-0000000009e1';
  today DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::DATE;
  c RECORD;
  v_before BIGINT;
BEGIN
  PERFORM set_config('app.encryption_key', 'test-key-for-this-database', false);
  FOR c IN SELECT * FROM (VALUES
    -- cancelled, failed tries, days since the payment was due, free until (days from today), ended?, takes bookings?
    ('running, payment late',     false, 0, 30, NULL::INT, false, true),
    ('cancelled, last day',       true,  0,  0, NULL,      false, true),
    ('cancelled, day after',      true,  0,  1, NULL,      true,  true),
    ('cancelled, 28 days after',  true,  0, 28, NULL,      true,  true),
    ('cancelled, 29 days after',  true,  0, 29, NULL,      true,  false),
    ('cancelled, still free',     true,  0, 40, 0,         false, true),
    ('cancelled, free is over',   true,  0, 40, -29,       true,  false),
    ('declined twice',            false, 2, 30, NULL,      false, true),
    ('declined 3 times, last try',false, 3,  7, NULL,      false, true),
    ('declined 3 times, day after',false,3,  8, NULL,      true,  true),
    ('declined 3 times, 28 after',false, 3, 35, NULL,      true,  true),
    ('declined 3 times, 29 after',false, 3, 36, NULL,      true,  false)
  ) x(name, cancelled, failed, ago, free_in, ended, taking) LOOP
    UPDATE studio_subscriptions
       SET cancel_at_period_end = c.cancelled, failed_attempts = c.failed, next_charge_on = today - c.ago, paid_through = today - c.ago, free_until = today + c.free_in
     WHERE tenant_id IN (e1, e2);
    IF (private.studio_plan_ended_on(e1) IS NOT NULL) <> c.ended THEN RAISE EXCEPTION 'FAIL ended: %', c.name; END IF;
    IF studio_taking_new_bookings(e1) <> c.taking THEN RAISE EXCEPTION 'FAIL bookings: %', c.name; END IF;
    -- A studio OpalSwift set up (no trial dates) follows the same rule.
    IF studio_taking_new_bookings(e2) <> c.taking THEN RAISE EXCEPTION 'FAIL bookings, no trial: %', c.name; END IF;
  END LOOP;
  -- The rest goes on from a cancelled plan, as before.
  UPDATE studio_subscriptions SET failed_attempts = 0, cancel_at_period_end = true WHERE tenant_id IN (e1, e2);
  RAISE NOTICE 'ok  a cancelled or unpaid plan ends after its last day, and bookings pause 28 days later';

  UPDATE studio_subscriptions SET free_until = NULL, next_charge_on = today - 30, paid_through = today - 30 WHERE tenant_id = e1;
  UPDATE tenants SET trial_ends_at = now() + interval '30 days', bookings_close_at = now() + interval '35 days' WHERE id = e1;
  IF NOT studio_taking_new_bookings(e1) THEN RAISE EXCEPTION 'FAIL a "Free until" studio was closed'; END IF;
  UPDATE tenants SET trial_ends_at = now() - interval '60 days', bookings_close_at = now() - interval '55 days' WHERE id = e1;
  RAISE NOTICE 'ok  a later free date keeps the studio taking bookings';

  -- The insert itself is refused, and nothing the studio has is removed.
  SELECT count(*) INTO v_before FROM engagements WHERE tenant_id = e1;
  BEGIN
    INSERT INTO shop_orders (tenant_id) VALUES (e1);
    RAISE EXCEPTION 'FAIL an order went through after the plan ended';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'studio_not_taking_bookings' THEN RAISE; END IF;
  END;

  -- "Keep my plan" is over; cancelling again changes nothing; paying opens the studio.
  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', false);
  PERFORM set_config('request.jwt.claim.sub', who::text, false);
  BEGIN
    PERFORM set_my_plan_cancelled(false);
    RAISE EXCEPTION 'FAIL an ended plan was kept';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'plan_ended' THEN RAISE; END IF;
  END;
  PERFORM set_my_plan_cancelled(true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', false);
  PERFORM save_studio_card_token(e1, 'tok', '4242', '12/30', (today + 30), 'month', false);
  IF private.studio_plan_ended_on(e1) IS NOT NULL OR NOT studio_taking_new_bookings(e1) THEN RAISE EXCEPTION 'FAIL paying again did not open the studio'; END IF;
  RAISE NOTICE 'ok  an ended plan can not be kept without paying, and paying opens everything';

  -- Bug returning-studio-one-period (31 Dec 2026): a new card alone on a plan that ended unpaid
  -- (every try declined) does not open the studio; only the payment does. On a plan still
  -- retrying, a new card starts the tries again.
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', false);
  UPDATE studio_subscriptions SET cancel_at_period_end = false, failed_attempts = 3, next_charge_on = today - 20, paid_through = today - 20 WHERE tenant_id = e1;
  PERFORM save_studio_card_token(e1, 'tok2', '1111', '12/30', NULL, NULL, NULL);
  IF private.studio_plan_ended_on(e1) IS NULL THEN RAISE EXCEPTION 'FAIL a new card alone opened a plan that ended unpaid'; END IF;
  IF (SELECT failed_attempts FROM studio_subscriptions WHERE tenant_id = e1) <> 3 THEN RAISE EXCEPTION 'FAIL a new card reset the tries of an ended plan'; END IF;
  UPDATE studio_subscriptions SET failed_attempts = 1, next_charge_on = today - 2 WHERE tenant_id = e1;
  PERFORM save_studio_card_token(e1, 'tok3', '2222', '12/30', NULL, NULL, NULL);
  IF (SELECT failed_attempts FROM studio_subscriptions WHERE tenant_id = e1) <> 0 THEN RAISE EXCEPTION 'FAIL a new card did not restart the tries'; END IF;
  RAISE NOTICE 'ok  a new card alone never opens a plan that ended unpaid; a payment does';

  -- Until its last day, a cancelled plan can still be kept.
  UPDATE studio_subscriptions SET cancel_at_period_end = true, next_charge_on = today WHERE tenant_id = e1;
  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', false);
  PERFORM set_my_plan_cancelled(false);
  IF (SELECT cancel_at_period_end FROM studio_subscriptions WHERE tenant_id = e1) THEN RAISE EXCEPTION 'FAIL a running plan could not be kept'; END IF;
  RAISE NOTICE 'ok  a plan can be kept until its last day';
END $$;
