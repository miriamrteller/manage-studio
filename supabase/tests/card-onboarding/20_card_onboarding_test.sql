-- Who may open a card account OpalSwift pays for (owner, 29 Dec 2026: "not for trials"), who may
-- turn card payments on, what happens when a plan ends, and connecting YPay for receipts only.
-- Fixture: client-portal seed, studio …01, admin …0e.
\o /dev/null
CREATE FUNCTION pg_temp.as_user(p_user UUID) RETURNS VOID LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', p_user::text, false);
$$;

CREATE FUNCTION pg_temp.expect_fail(p_sql TEXT, p_expect TEXT, p_label TEXT) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE '%' || p_expect || '%' THEN
      RAISE EXCEPTION 'FAIL %: expected "%", got "%"', p_label, p_expect, SQLERRM;
    END IF;
    RAISE NOTICE 'ok  %', p_label;
    RETURN;
  END;
  RAISE EXCEPTION 'FAIL %: it worked but should not have', p_label;
END $$;

CREATE FUNCTION pg_temp.expect(p_ok BOOLEAN, p_label TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL %', p_label; END IF;
  RAISE NOTICE 'ok  %', p_label;
END $$;

SELECT pg_temp.as_user('b0000000-0000-4000-8000-00000000000e');
-- As the API does, so the guard on changing the payment provider applies too.
SELECT set_config('request.jwt.claims', '{"role":"authenticated"}', false);
UPDATE tenants SET payment_provider = 'offline', invoicing_provider = 'none', trial_ends_at = now() + interval '14 days'
 WHERE id = 'a0000000-0000-4000-8000-000000000001';

SELECT pg_temp.expect(card_onboarding_live(), 'card set-up is live');
SELECT pg_temp.expect(is_takbull_launched(), 'new studios may use Takbull: the same switch');

-- A trial: it may ask for cards, never open an account.
SELECT pg_temp.expect(NOT my_card_account_open(), 'trial: no account');
SELECT pg_temp.expect(set_card_payments_state('a0000000-0000-4000-8000-000000000001', 'wanted') = 'wanted', 'trial: asking for cards is remembered');
SELECT pg_temp.expect(set_card_payments_state('a0000000-0000-4000-8000-000000000001', NULL) IS NULL, 'trial: "Not now" works');

-- The platform owner's tick, for as long as the free time lasts.
INSERT INTO tenant_feature_overrides (tenant_id, feature_key, is_enabled)
VALUES ('a0000000-0000-4000-8000-000000000001', 'billing:takbull_testing', true);
SELECT pg_temp.expect(my_card_account_open(), 'ticked by the owner: may open');
UPDATE tenants SET trial_ends_at = now() - interval '1 hour' WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect(NOT my_card_account_open(), 'ticked, but the free time is over: no account');
UPDATE tenants SET trial_ends_at = NULL WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect(my_card_account_open(), 'ticked, a studio with no trial end: may open');
UPDATE tenant_feature_overrides SET is_enabled = false WHERE feature_key = 'billing:takbull_testing';
SELECT pg_temp.expect(NOT my_card_account_open(), 'tick taken off: no account');

-- A paid plan, until it is cancelled and over.
INSERT INTO studio_subscriptions (tenant_id, card_token_enc, card_last4, next_charge_on)
VALUES ('a0000000-0000-4000-8000-000000000001', 'x'::bytea, '4242', (now() AT TIME ZONE 'Asia/Jerusalem')::date + 20)
ON CONFLICT (tenant_id) DO UPDATE SET card_token_enc = EXCLUDED.card_token_enc, next_charge_on = EXCLUDED.next_charge_on;
SELECT pg_temp.expect(my_card_account_open(), 'paid plan: may open');
UPDATE studio_subscriptions SET cancel_at_period_end = true WHERE tenant_id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect(my_card_account_open(), 'cancelled, still paid for: may open');

-- Opening at Takbull charges OpalSwift's card, so only one request goes out, whatever is pressed.
SELECT pg_temp.expect_fail($q$SELECT begin_takbull_account('a0000000-0000-4000-8000-000000000001')$q$, 'service_role only', 'a studio can''t take the turn itself');
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', false);
SELECT pg_temp.expect(begin_takbull_account('a0000000-0000-4000-8000-000000000001') = 'go', 'first press: goes to Takbull');
SELECT pg_temp.expect(begin_takbull_account('a0000000-0000-4000-8000-000000000001') = 'busy', 'second press at the same time: not sent');
UPDATE tenants SET takbull_account_opening_at = now() - interval '4 minutes' WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect(begin_takbull_account('a0000000-0000-4000-8000-000000000001') = 'unclear', 'nobody finished the first: may be paid for, not sent');
UPDATE tenants SET takbull_account_opening_at = now() - interval '73 hours' WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect(begin_takbull_account('a0000000-0000-4000-8000-000000000001') = 'go', 'after 3 days OpalSwift has had time to ask: may try again');
UPDATE tenants SET takbull_account_opened_at = now() WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect(begin_takbull_account('a0000000-0000-4000-8000-000000000001') = 'already_opened', 'open already: never a second one');
UPDATE tenants SET takbull_account_opened_at = NULL, takbull_account_opening_at = NULL WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect(begin_takbull_account('a0000000-0000-4000-8000-0000000000ff') = 'not_available', 'no such studio');
UPDATE tenants SET takbull_api_key_enc = 'x'::bytea WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect(begin_takbull_account('a0000000-0000-4000-8000-000000000001') = 'already_opened', 'its own Takbull account is connected: its keys are never replaced');
UPDATE tenants SET takbull_api_key_enc = NULL WHERE id = 'a0000000-0000-4000-8000-000000000001';
UPDATE studio_subscriptions SET failed_attempts = 3 WHERE tenant_id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect(begin_takbull_account('a0000000-0000-4000-8000-000000000001') = 'not_available', 'a plan declined at every try: no new account');
UPDATE studio_subscriptions SET failed_attempts = 0 WHERE tenant_id = 'a0000000-0000-4000-8000-000000000001';
UPDATE tenants SET takbull_account_opening_at = now() - interval '1 day' WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect((SELECT count(*) = 1 AND bool_and(change = 'opening_unclear') FROM settle_card_accounts()), 'an opening nobody finished: OpalSwift is told');
UPDATE tenants SET takbull_account_opening_at = NULL WHERE id = 'a0000000-0000-4000-8000-000000000001';
INSERT INTO private.platform_config (key, value) VALUES ('encryption_key', 'test-key-only') ON CONFLICT (key) DO NOTHING;
UPDATE tenants SET card_payments_state = NULL, payment_provider = 'offline' WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT save_opened_takbull_account('a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-00000000000e', 'k', 's', 'm-0');
SELECT pg_temp.expect((SELECT payment_provider = 'offline' AND card_payments_state = 'waiting' FROM tenants WHERE id = 'a0000000-0000-4000-8000-000000000001'), '"Not now" pressed while it opened: clients still pay as before, and the studio can turn cards on later');
UPDATE tenants SET takbull_account_opened_at = NULL, takbull_api_key_enc = NULL, card_payments_state = NULL WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT set_config('request.jwt.claims', '{"role":"authenticated"}', false);

-- Turning cards on needs an open account, and a plan that runs.
SELECT pg_temp.expect_fail(
  $q$SELECT set_card_payments_state('a0000000-0000-4000-8000-000000000001', 'on')$q$,
  'card_payments_not_waiting', 'no account: cards can''t be turned on');
UPDATE tenants SET takbull_account_opened_at = now(), takbull_merchant_id = 'm-1', card_payments_state = 'waiting', invoicing_provider = 'takbull'
 WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect(set_card_payments_state('a0000000-0000-4000-8000-000000000001', 'on') = 'on', 'account open, plan running: cards on');
SELECT pg_temp.expect((SELECT payment_provider = 'takbull' AND takes_cards FROM tenants WHERE id = 'a0000000-0000-4000-8000-000000000001'), 'clients pay through Takbull');

-- The plan ends: cards stay on while client pages take bookings (28 days), then OpalSwift stops paying, once.
SELECT pg_temp.expect_fail('SELECT * FROM settle_card_accounts()', 'service_role only', 'a studio can''t run the daily check');
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', false);
SELECT pg_temp.expect((SELECT count(*) = 0 FROM settle_card_accounts()), 'plan running: nothing to stop');
UPDATE studio_subscriptions SET next_charge_on = (now() AT TIME ZONE 'Asia/Jerusalem')::date WHERE tenant_id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect((SELECT count(*) = 0 FROM settle_card_accounts()), 'the plan''s last day: still paying');
UPDATE studio_subscriptions SET next_charge_on = (now() AT TIME ZONE 'Asia/Jerusalem')::date - 1 WHERE tenant_id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect((SELECT count(*) = 0 FROM settle_card_accounts()), 'plan over yesterday: cards stay on, nothing to stop');
SELECT pg_temp.expect(NOT card_account_open_for('a0000000-0000-4000-8000-000000000001'), 'plan over yesterday: no new account');
UPDATE studio_subscriptions SET next_charge_on = (now() AT TIME ZONE 'Asia/Jerusalem')::date - 28 WHERE tenant_id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect((SELECT count(*) = 0 FROM settle_card_accounts()) AND studio_taking_new_bookings('a0000000-0000-4000-8000-000000000001'), 'the last day of online bookings: cards still on');
UPDATE studio_subscriptions SET cancel_at_period_end = false, failed_attempts = 3, next_charge_on = (now() AT TIME ZONE 'Asia/Jerusalem')::date - 35 WHERE tenant_id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect((SELECT count(*) = 0 FROM settle_card_accounts()) AND studio_taking_new_bookings('a0000000-0000-4000-8000-000000000001'), 'a card declined at every try: the same 28 days, from the last try');
UPDATE studio_subscriptions SET cancel_at_period_end = true, failed_attempts = 0, next_charge_on = (now() AT TIME ZONE 'Asia/Jerusalem')::date - 29 WHERE tenant_id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect(NOT studio_taking_new_bookings('a0000000-0000-4000-8000-000000000001'), 'online bookings paused');
SELECT pg_temp.expect((SELECT count(*) = 1 AND bool_and(change = 'stop' AND merchant_id = 'm-1') FROM settle_card_accounts()), 'bookings paused: stop paying for its account');
SELECT pg_temp.expect((SELECT NOT takes_cards AND card_account_unpaid_since IS NOT NULL AND payment_provider = 'takbull' FROM tenants WHERE id = 'a0000000-0000-4000-8000-000000000001'), 'bookings paused: card payments off, nothing else changed');
SELECT pg_temp.expect((SELECT count(*) = 1 AND bool_and(change = 'stop') FROM settle_card_accounts()), 'the email didn''t go: told again the next day');
UPDATE tenants SET card_account_notice = NULL WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect((SELECT count(*) = 0 FROM settle_card_accounts()), 'once the email went: not told again');
-- The studio can't switch cards back on, or rewrite who pays, by changing its own row directly.
SELECT set_config('request.jwt.claims', '{"role":"authenticated"}', false);
SET ROLE authenticated;
SELECT pg_temp.expect_fail(
  $q$UPDATE tenants SET takes_cards = true WHERE id = 'a0000000-0000-4000-8000-000000000001'$q$,
  'card_account_plan_ended', 'plan over: the studio can''t switch cards back on');
SELECT pg_temp.expect_fail(
  $q$UPDATE tenants SET takbull_merchant_id = 'other' WHERE id = 'a0000000-0000-4000-8000-000000000001'$q$,
  'opalswift_only', 'the studio can''t change which account OpalSwift is told about');
SELECT pg_temp.expect_fail(
  $q$UPDATE tenants SET card_account_unpaid_since = NULL WHERE id = 'a0000000-0000-4000-8000-000000000001'$q$,
  'opalswift_only', 'the studio can''t say its account is paid for');
SELECT pg_temp.expect_fail(
  $q$UPDATE tenants SET card_payments_state = 'waiting' WHERE id = 'a0000000-0000-4000-8000-000000000001'$q$,
  'opalswift_only', 'the studio can''t move its card state directly');
SELECT pg_temp.expect_fail(
  $q$UPDATE tenants SET takbull_account_opening_at = now() WHERE id = 'a0000000-0000-4000-8000-000000000001'$q$,
  'opalswift_only', 'the studio can''t change whether an opening is under way');
RESET ROLE;
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', false);
UPDATE studio_subscriptions SET cancel_at_period_end = false WHERE tenant_id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect((SELECT count(*) = 1 AND bool_and(change = 'resume') FROM settle_card_accounts()), 'a plan again: pay again');
SELECT set_config('request.jwt.claims', '{"role":"authenticated"}', false);

-- A studio's own Takbull account: cards on without one opened by OpalSwift, and without a plan.
DELETE FROM studio_subscriptions WHERE tenant_id = 'a0000000-0000-4000-8000-000000000001';
UPDATE tenants SET takbull_account_opened_at = NULL, card_payments_state = NULL, payment_provider = 'offline', invoicing_provider = 'takbull', takbull_api_key_enc = NULL
 WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect_fail(
  $q$SELECT set_card_payments_state('a0000000-0000-4000-8000-000000000001', 'on')$q$,
  'card_payments_not_waiting', 'own Takbull account not connected yet: refused');
UPDATE tenants SET takbull_api_key_enc = 'x'::bytea WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect(set_card_payments_state('a0000000-0000-4000-8000-000000000001', 'on') = 'on', 'own Takbull account connected: cards on');

INSERT INTO private.platform_config (key, value) VALUES ('encryption_key', 'test-key-only') ON CONFLICT (key) DO NOTHING;
-- YPay for receipts only: how clients pay stays; a studio that takes cards with YPay moves as before.
SELECT set_config('request.jwt.claims', '', false);
UPDATE tenants SET payment_provider = 'offline', invoicing_provider = 'ypay' WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT set_config('request.jwt.claims', '{"role":"authenticated"}', false);
SELECT save_tenant_ypay_credentials('client-1', 'secret-1');
SELECT pg_temp.expect((SELECT payment_provider = 'offline' AND invoicing_provider = 'ypay' AND payment_provider_public_key = 'client-1' FROM tenants WHERE id = 'a0000000-0000-4000-8000-000000000001'), 'YPay connected for receipts: still paid at the studio');
UPDATE tenants SET invoicing_provider = 'none' WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT save_tenant_ypay_credentials('client-1', 'secret-1');
SELECT pg_temp.expect((SELECT payment_provider = 'ypay' AND invoicing_provider = 'ypay' FROM tenants WHERE id = 'a0000000-0000-4000-8000-000000000001'), 'YPay for card payments: as before');

-- "Connect payments" (setup guide) and the "What's left" email: ticked once the keys of the studio's
-- own provider are saved, for every provider, and both always say the same.
DO $$
DECLARE
  v_id UUID := 'a0000000-0000-4000-8000-000000000001';
  v_sub TEXT := (SELECT subdomain FROM tenants WHERE id = 'a0000000-0000-4000-8000-000000000001');
  v_provider TEXT;
  v_keys TEXT;
  v_want BOOLEAN;
BEGIN
  PERFORM set_config('request.jwt.claims', '', false);
  FOREACH v_provider IN ARRAY ARRAY['takbull', 'ypay', 'grow', 'invoice4u', 'icount', 'tranzila'] LOOP
    FOREACH v_keys IN ARRAY ARRAY['none', 'own', 'left from another provider'] LOOP
      UPDATE tenants SET
        payment_provider = v_provider,
        takbull_api_key_enc         = CASE WHEN (v_provider = 'takbull') = (v_keys = 'own') AND v_keys <> 'none' THEN 'x'::bytea END,
        takbull_api_secret_enc      = CASE WHEN (v_provider = 'takbull') = (v_keys = 'own') AND v_keys <> 'none' THEN 'x'::bytea END,
        payment_provider_secret_enc = CASE WHEN (v_provider = 'takbull') <> (v_keys = 'own') AND v_keys <> 'none' THEN 'x'::bytea END
       WHERE id = v_id;
      v_want := v_keys = 'own';
      PERFORM pg_temp.expect((SELECT payment_provider_secret_configured = v_want FROM get_tenant_config_by_subdomain(v_sub)),
        format('setup guide, %s, keys: %s', v_provider, v_keys));
      PERFORM pg_temp.expect((SELECT (private.studio_setup_facts(v_id)->>'payments_connected')::boolean = v_want),
        format('What''s left email, %s, keys: %s', v_provider, v_keys));
    END LOOP;
  END LOOP;
  UPDATE tenants SET payment_provider = 'takbull', takbull_api_key_enc = 'x'::bytea, takbull_api_secret_enc = NULL WHERE id = v_id;
  PERFORM pg_temp.expect((SELECT NOT payment_provider_secret_configured FROM get_tenant_config_by_subdomain(v_sub)), 'Takbull with half its keys: not connected');
END $$;

-- A business number makes Takbull the starting choice for cards and receipts (owner, 30 Dec 2026), on a
-- trial too: only the wish is kept, nothing is opened. A studio's own choice always wins.
DO $$
DECLARE
  v_id UUID := 'a0000000-0000-4000-8000-000000000001';
  v_case RECORD;
  v_number CONSTANT JSONB := '{"business_status": "osek_patur", "business_number": "512345678"}';
BEGIN
  PERFORM set_config('request.jwt.claims', '', false);
  FOR v_case IN SELECT * FROM (VALUES
    ('new number',                 v_number, 'offline', 'none',    false, NULL::timestamptz, 'IL', 'wanted'),
    ('no number',                  '{"business_status": "osek_patur"}', 'offline', 'none', false, NULL, 'IL', NULL),
    ('blank number',               '{"business_number": "  "}', 'offline', 'none', false, NULL, 'IL', NULL),
    ('not registered',             '{"business_status": "not_registered", "business_number": "512345678"}', 'offline', 'none', false, NULL, 'IL', NULL),
    ('receipts with YPay',         v_number, 'offline', 'ypay',    false, NULL, 'IL', NULL),
    ('cards with YPay',            v_number, 'ypay',    'ypay',    false, NULL, 'IL', NULL),
    ('its own Takbull',            v_number, 'offline', 'takbull', false, NULL, 'IL', NULL),
    ('receipts in other software', v_number, 'offline', 'none',    true,  NULL, 'IL', NULL),
    ('said no to cards',           v_number, 'offline', 'none',    false, now(), 'IL', NULL),
    ('another country',            v_number, 'offline', 'none',    false, NULL, 'US', NULL)
  ) AS c(name, profile, cards, receipts, elsewhere, declined, country, want) LOOP
    UPDATE tenants SET legal_profile = '{}', card_payments_state = NULL, takbull_account_opened_at = NULL,
           payment_provider = v_case.cards, invoicing_provider = v_case.receipts, invoicing_elsewhere = v_case.elsewhere,
           card_payments_declined_at = v_case.declined, country = v_case.country
     WHERE id = v_id;
    UPDATE tenants SET legal_profile = v_case.profile::jsonb WHERE id = v_id;
    PERFORM pg_temp.expect((SELECT card_payments_state IS NOT DISTINCT FROM v_case.want AND takbull_account_opened_at IS NULL
                                   AND payment_provider = v_case.cards AND invoicing_provider = v_case.receipts
                              FROM tenants WHERE id = v_id), 'business number: ' || v_case.name);
  END LOOP;
  -- A studio that already had its number before this went live is left as it is.
  UPDATE tenants SET country = 'IL', card_payments_declined_at = NULL, card_payments_state = NULL, legal_profile = v_number WHERE id = v_id;
  UPDATE tenants SET card_payments_state = NULL WHERE id = v_id;
  UPDATE tenants SET legal_profile = v_number || '{"phone": "04-1234567"}' WHERE id = v_id;
  PERFORM pg_temp.expect((SELECT card_payments_state IS NULL FROM tenants WHERE id = v_id), 'business number: already there, nothing changes');
END $$;
-- Typed by the studio itself in Settings -> Legal; and "Not now" stays, whatever is typed later.
UPDATE tenants SET legal_profile = '{}', card_payments_state = NULL WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT set_config('request.jwt.claims', '{"role":"authenticated"}', false);
GRANT EXECUTE ON FUNCTION pg_temp.expect(BOOLEAN, TEXT) TO authenticated;
SET ROLE authenticated;
UPDATE tenants SET legal_profile = '{"business_number": "512345678"}' WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect((SELECT card_payments_state = 'wanted' FROM tenants WHERE id = 'a0000000-0000-4000-8000-000000000001'), 'the studio types its number in Settings: Takbull is its choice');
SELECT set_card_payments_state('a0000000-0000-4000-8000-000000000001', NULL);
UPDATE tenants SET legal_profile = '{}' WHERE id = 'a0000000-0000-4000-8000-000000000001';
UPDATE tenants SET legal_profile = '{"business_number": "512345679"}' WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect((SELECT card_payments_state IS NULL FROM tenants WHERE id = 'a0000000-0000-4000-8000-000000000001'), '"Not now" stays, whatever number is typed later');
RESET ROLE;

-- Receipts software that is connected stays (owner, 30 Dec 2026). Not connected: the studio may still
-- pick another. Connected: only off and back on, straight or by saving another one's keys.
SELECT set_config('request.jwt.claims', '', false);
UPDATE tenants SET payment_provider = 'offline', invoicing_provider = 'ypay', invoicing_elsewhere = false, card_payments_state = NULL,
       takbull_account_opened_at = NULL, takbull_api_key_enc = NULL, takbull_api_secret_enc = NULL, payment_provider_secret_enc = NULL
 WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT set_config('request.jwt.claims', '{"role":"authenticated"}', false);
GRANT EXECUTE ON FUNCTION pg_temp.expect_fail(TEXT, TEXT, TEXT) TO authenticated;
SET ROLE authenticated;
SELECT pg_temp.expect(my_invoicing_locked_to() IS NULL, 'YPay chosen, not connected: not locked');
UPDATE tenants SET invoicing_provider = 'takbull' WHERE id = 'a0000000-0000-4000-8000-000000000001';
UPDATE tenants SET invoicing_provider = 'ypay' WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT save_tenant_ypay_credentials('client-1', 'secret-1');
SELECT save_tenant_ypay_credentials('client-2', 'secret-2');
SELECT pg_temp.expect(my_invoicing_locked_to() = 'ypay', 'YPay connected: locked to YPay, and its keys can be saved again');
SELECT pg_temp.expect_fail($q$UPDATE tenants SET invoicing_provider = 'takbull' WHERE id = 'a0000000-0000-4000-8000-000000000001'$q$,
  'invoicing_software_locked', 'connected: another software is refused');
UPDATE tenants SET invoicing_provider = 'none' WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect(my_invoicing_locked_to() = 'ypay', 'receipts off: still locked to YPay');
SELECT pg_temp.expect_fail($q$UPDATE tenants SET invoicing_provider = 'takbull' WHERE id = 'a0000000-0000-4000-8000-000000000001'$q$,
  'invoicing_software_locked', 'off, then another software: refused');
UPDATE tenants SET invoicing_locked_to = NULL WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT pg_temp.expect(my_invoicing_locked_to() = 'ypay', 'the studio can''t take the lock off');
UPDATE tenants SET invoicing_provider = 'ypay' WHERE id = 'a0000000-0000-4000-8000-000000000001';
RESET ROLE;
-- OpalSwift's server (support, or opening a card account) can still move it, and the new one then stays.
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', false);
UPDATE tenants SET invoicing_provider = 'takbull', takbull_api_key_enc = 'x'::bytea, takbull_api_secret_enc = 'x'::bytea
 WHERE id = 'a0000000-0000-4000-8000-000000000001';
SELECT set_config('request.jwt.claims', '{"role":"authenticated"}', false);
SELECT pg_temp.expect(my_invoicing_locked_to() = 'takbull', 'moved by OpalSwift: locked to Takbull');
SELECT pg_temp.expect_fail($q$SELECT save_tenant_ypay_credentials('client-1', 'secret-1')$q$,
  'invoicing_software_locked', 'saving another one''s keys can''t change it either');
