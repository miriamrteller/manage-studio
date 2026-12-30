-- "Free until" (Platform -> Features): only the platform owner moves a trial end; it moves the
-- booking pause and the emails with it, and keeps the end the studio signed up with (its price).
\o /dev/null
CREATE FUNCTION pg_temp.expect(p_ok BOOLEAN, p_label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL %', p_label; END IF;
  RAISE NOTICE 'ok  %', p_label;
END $$;
CREATE FUNCTION pg_temp.refused(p_day DATE, p_expect TEXT, p_label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    PERFORM platform_set_free_until('a0000000-0000-4000-8000-000000000002', p_day);
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%' || p_expect || '%' THEN RAISE EXCEPTION 'FAIL %: got "%"', p_label, SQLERRM; END IF;
    RAISE NOTICE 'ok  %', p_label;
    RETURN;
  END;
  RAISE EXCEPTION 'FAIL %: it worked but should not have', p_label;
END $$;

DELETE FROM studio_subscriptions WHERE tenant_id = 'a0000000-0000-4000-8000-000000000002';
UPDATE tenants SET trial_ends_at = '2027-01-12 10:00+02', bookings_close_at = '2027-01-26 10:00+02', trial_emails_sent = '{before}'
 WHERE id = 'a0000000-0000-4000-8000-000000000002';

-- A studio admin can't give itself free time.
UPDATE user_profiles SET role = '{tenant_admin}' WHERE id = 'b0000000-0000-4000-8000-00000000000d';
SELECT set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-00000000000d', false);
SELECT pg_temp.refused(current_date + 90, 'Not authorized', 'a studio admin is refused');
-- Nor by changing its own row directly, while its other settings still save.
UPDATE user_profiles SET tenant_id = 'a0000000-0000-4000-8000-000000000002' WHERE id = 'b0000000-0000-4000-8000-00000000000d';
SET ROLE authenticated;
DO $$ BEGIN
  BEGIN
    UPDATE tenants SET trial_ends_at = now() + interval '5 years' WHERE id = 'a0000000-0000-4000-8000-000000000002';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'opalswift_only' THEN RAISE; END IF;
    RAISE NOTICE 'ok  a studio admin cannot move its own trial end directly';
    RETURN;
  END;
  RAISE EXCEPTION 'FAIL a studio admin moved its own trial end';
END $$;
UPDATE tenants SET offline_payment_instructions = 'Cash at the desk' WHERE id = 'a0000000-0000-4000-8000-000000000002';
RESET ROLE;
SELECT pg_temp.expect((SELECT offline_payment_instructions = 'Cash at the desk' AND trial_ends_at = '2027-01-12 10:00+02' FROM tenants WHERE id = 'a0000000-0000-4000-8000-000000000002'), 'its other settings still save');

SELECT set_config('request.jwt.claim.sub', (SELECT id::text FROM auth.users WHERE email = 'admin@opalswift.com'), false);
SELECT pg_temp.refused(current_date - 1, 'free_until_bad_day', 'a past day is refused');
SELECT pg_temp.refused(current_date + 800, 'free_until_bad_day', 'more than a year is refused');

SELECT platform_set_free_until('a0000000-0000-4000-8000-000000000002', current_date + 90);
SELECT pg_temp.expect((SELECT (trial_ends_at AT TIME ZONE 'Asia/Jerusalem')::date = current_date + 90
    AND bookings_close_at - trial_ends_at = interval '14 days' AND trial_emails_sent = '{}'
    AND signup_trial_ends_at = '2027-01-12 10:00+02'
  FROM tenants WHERE id = 'a0000000-0000-4000-8000-000000000002'), 'free to the end of that day; bookings and emails follow; the sign-up end is kept');
SELECT set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-00000000000d', false);
SELECT pg_temp.expect((SELECT signup_trial_ends_at = '2027-01-12 10:00+02' FROM my_studio_subscription()), 'the plan page gets the sign-up end');
SELECT set_config('request.jwt.claim.sub', (SELECT id::text FROM auth.users WHERE email = 'admin@opalswift.com'), false);

SELECT platform_set_free_until('a0000000-0000-4000-8000-000000000002', current_date + 120);
SELECT pg_temp.expect((SELECT signup_trial_ends_at = '2027-01-12 10:00+02' FROM tenants WHERE id = 'a0000000-0000-4000-8000-000000000002'), 'moved again: still the sign-up end');

-- A founder on free trial keeps its price as long as the free time and the days after it.
WITH k AS (INSERT INTO platform_private_codes (code, email, monthly_agorot, last_day)
             VALUES ('FREE-UNTIL-1', 'free-until@x.test', 9900, current_date + 7) RETURNING id)
INSERT INTO platform_private_claims (tenant_id, code_id, held_until)
SELECT 'a0000000-0000-4000-8000-000000000002', id, now() + interval '5 days' FROM k;
SELECT platform_set_free_until('a0000000-0000-4000-8000-000000000002', current_date + 90);
SELECT pg_temp.expect((SELECT c.held_until = t.bookings_close_at FROM platform_private_claims c JOIN tenants t ON t.id = c.tenant_id
  WHERE t.id = 'a0000000-0000-4000-8000-000000000002'), 'a founder price is held through the free time');
SELECT platform_set_free_until('a0000000-0000-4000-8000-000000000002', current_date + 30);
SELECT pg_temp.expect((SELECT c.held_until > t.bookings_close_at FROM platform_private_claims c JOIN tenants t ON t.id = c.tenant_id
  WHERE t.id = 'a0000000-0000-4000-8000-000000000002'), 'an earlier day never shortens a founder price');
UPDATE platform_private_claims SET held_until = now() - interval '1 day' WHERE tenant_id = 'a0000000-0000-4000-8000-000000000002';
SELECT platform_set_free_until('a0000000-0000-4000-8000-000000000002', current_date + 120);
SELECT pg_temp.expect((SELECT held_until < now() FROM platform_private_claims WHERE tenant_id = 'a0000000-0000-4000-8000-000000000002'), 'a founder place that ran out stays free for someone else');
DELETE FROM platform_private_codes WHERE code = 'FREE-UNTIL-1';

INSERT INTO studio_subscriptions (tenant_id, card_token_enc) VALUES ('a0000000-0000-4000-8000-000000000002', 'x'::bytea);
SELECT pg_temp.refused(current_date + 90, 'free_until_on_plan', 'a studio on a plan is refused');
DELETE FROM studio_subscriptions WHERE tenant_id = 'a0000000-0000-4000-8000-000000000002';
UPDATE tenants SET trial_ends_at = NULL WHERE id = 'a0000000-0000-4000-8000-000000000002';
SELECT pg_temp.refused(current_date + 90, 'free_until_no_trial', 'a studio with no end date is refused');
