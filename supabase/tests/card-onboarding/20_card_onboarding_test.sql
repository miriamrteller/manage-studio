-- set_card_payments_state before card onboarding is live: a studio admin can't ask for cards
-- or turn them on unless the platform owner switched billing:takbull_testing on for the
-- studio. "Not now" always works. Fixture: client-portal seed, studio …01, admin …0e.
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

SELECT pg_temp.as_user('b0000000-0000-4000-8000-00000000000e');
\o
DO $$ BEGIN
  IF card_onboarding_live() THEN RAISE EXCEPTION 'FAIL: this test is for before launch'; END IF;
END $$;

SELECT pg_temp.expect_fail(
  $q$SELECT set_card_payments_state('a0000000-0000-4000-8000-000000000001', 'wanted')$q$,
  'card_payments_not_available', 'no test switch: asking for cards is refused');
SELECT pg_temp.expect_fail(
  $q$SELECT set_card_payments_state('a0000000-0000-4000-8000-000000000001', 'on')$q$,
  'card_payments_not_available', 'no test switch: turning cards on is refused');

DO $$ BEGIN
  IF set_card_payments_state('a0000000-0000-4000-8000-000000000001', NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL not now';
  END IF;
  RAISE NOTICE 'ok  no test switch: "Not now" still works';
END $$;

INSERT INTO tenant_feature_overrides (tenant_id, feature_key, is_enabled)
VALUES ('a0000000-0000-4000-8000-000000000001', 'billing:takbull_testing', true);

DO $$ BEGIN
  IF set_card_payments_state('a0000000-0000-4000-8000-000000000001', 'wanted') IS DISTINCT FROM 'wanted' THEN
    RAISE EXCEPTION 'FAIL wanted with switch';
  END IF;
  RAISE NOTICE 'ok  test switch on: asking for cards works';
END $$;

UPDATE tenant_feature_overrides SET is_enabled = false
 WHERE tenant_id = 'a0000000-0000-4000-8000-000000000001' AND feature_key = 'billing:takbull_testing';
SELECT pg_temp.expect_fail(
  $q$SELECT set_card_payments_state('a0000000-0000-4000-8000-000000000001', 'wanted')$q$,
  'card_payments_not_available', 'test switch turned off: refused again');
