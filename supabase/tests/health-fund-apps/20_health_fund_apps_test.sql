-- Health fund apps: the "Sports or fitness" answer, the studio's switch (off by
-- default), adding / taking back a health fund booking on the register, and
-- marking an app's visits paid.
-- Fixture: client-portal seed. Studio (…01): admin …0e, Alice …0a (client).
-- Dina (…0d) is a parent at another studio.
\o /dev/null
CREATE TEMP TABLE ids AS SELECT
  'a0000000-0000-4000-8000-000000000001'::uuid AS studio,
  'b0000000-0000-4000-8000-00000000000e'::uuid AS admin,
  'b0000000-0000-4000-8000-00000000000a'::uuid AS alice_u,
  'b0000000-0000-4000-8000-00000000000d'::uuid AS dina_u,
  'e0000000-0000-4000-8000-0000000000c1'::uuid AS pilates,
  ((now() AT TIME ZONE 'Asia/Jerusalem')::date - 7) AS d1,
  ((now() AT TIME ZONE 'Asia/Jerusalem')::date - 6) AS d_none;
GRANT SELECT ON ids TO PUBLIC;

CREATE FUNCTION pg_temp.as_user(p_user UUID) RETURNS VOID LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', p_user::text, false);
$$;

CREATE FUNCTION pg_temp.expect_fail(p_user UUID, p_sql TEXT, p_expect TEXT, p_label TEXT) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.as_user(p_user);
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

INSERT INTO offerings (id, tenant_id, name, offering_type, day_of_week, start_time, end_time, max_capacity)
SELECT pilates, studio, 'Pilates', 'class', EXTRACT(DOW FROM d1)::int, '18:00', '19:00', 10 FROM ids;

-- 1. "Sports or fitness": false by default, set only by an admin through the setter.
DO $$
DECLARE r JSONB;
BEGIN
  IF (SELECT sports_fitness FROM tenants WHERE id = (SELECT studio FROM ids)) THEN
    RAISE EXCEPTION 'FAIL sports_fitness should start false';
  END IF;
  IF 'offerings:health_fund.apps' = ANY(get_tenant_features((SELECT studio FROM ids))) THEN
    RAISE EXCEPTION 'FAIL a studio that is not sports or fitness has the feature';
  END IF;
  PERFORM pg_temp.as_user((SELECT admin FROM ids));
  r := set_business_profile((SELECT studio FROM ids), p_sports_fitness => true);
  IF NOT (r->>'sports_fitness')::boolean THEN RAISE EXCEPTION 'FAIL setter did not save: %', r; END IF;
  IF NOT 'offerings:health_fund.apps' = ANY(get_tenant_features((SELECT studio FROM ids))) THEN
    RAISE EXCEPTION 'FAIL a sports or fitness studio should have the feature';
  END IF;
  -- A NULL argument leaves it as it is.
  r := set_business_profile((SELECT studio FROM ids), p_payment_flow => 'recurring');
  IF NOT (r->>'sports_fitness')::boolean THEN RAISE EXCEPTION 'FAIL other change reset it: %', r; END IF;
  RAISE NOTICE 'ok  sports or fitness is off by default, saved by the setter, and gates the feature';
END $$;
SELECT pg_temp.expect_fail((SELECT alice_u FROM ids),
  format('SELECT set_business_profile(%L, p_sports_fitness => false)', (SELECT studio FROM ids)),
  'Not authorized', 'a client cannot change the business answers');

-- 2. Off by default: no booking can be added.
SELECT pg_temp.expect_fail((SELECT admin FROM ids),
  format('SELECT add_health_fund_visit(%L, %L, %L, %L)', (SELECT pilates FROM ids), (SELECT d1 FROM ids), 'upapp', 'Visitor'),
  'switched off', 'nothing is added while the studio has it off');

INSERT INTO tenant_health_fund_settings (tenant_id, enabled, apps, rates_minor)
SELECT studio, true, ARRAY['upapp', 'wow'], '{"upapp": 2500}'::jsonb FROM ids;

-- 3. Who may add, which apps, which days.
SELECT pg_temp.expect_fail((SELECT alice_u FROM ids),
  format('SELECT add_health_fund_visit(%L, %L, %L, %L)', (SELECT pilates FROM ids), (SELECT d1 FROM ids), 'upapp', 'Visitor'),
  'access denied', 'a client cannot add a health fund booking');
SELECT pg_temp.expect_fail((SELECT dina_u FROM ids),
  format('SELECT get_health_fund_visits(%L, %L)', (SELECT pilates FROM ids), (SELECT d1 FROM ids)),
  'access denied', 'another studio cannot read them');
SELECT pg_temp.expect_fail((SELECT admin FROM ids),
  format('SELECT add_health_fund_visit(%L, %L, %L, %L)', (SELECT pilates FROM ids), (SELECT d_none FROM ids), 'upapp', 'Visitor'),
  'does not run', 'not on a day the class does not run');
SELECT pg_temp.expect_fail((SELECT admin FROM ids),
  format('SELECT add_health_fund_visit(%L, %L, %L, %L)', (SELECT pilates FROM ids), (SELECT d1 FROM ids), 'other_app', 'Visitor'),
  'health_fund_visits_app_check', 'only the known apps');
SELECT pg_temp.expect_fail((SELECT admin FROM ids),
  format('SELECT add_health_fund_visit(%L, %L, %L, %L)', (SELECT pilates FROM ids), (SELECT d1 FROM ids), 'upapp', '  '),
  'visitor_name_check', 'a name is needed');

-- 4. Add two, take one back, mark the app paid.
DO $$
DECLARE v1 UUID; v2 UUID; r JSONB; n INT;
BEGIN
  PERFORM pg_temp.as_user((SELECT admin FROM ids));
  v1 := add_health_fund_visit((SELECT pilates FROM ids), (SELECT d1 FROM ids), 'upapp', ' Visitor One ');
  v2 := add_health_fund_visit((SELECT pilates FROM ids), (SELECT d1 FROM ids), 'wow', 'Visitor Two');
  r := get_health_fund_visits((SELECT pilates FROM ids), (SELECT d1 FROM ids));
  IF jsonb_array_length(r) <> 2 OR r->0->>'visitor_name' <> 'Visitor One' THEN RAISE EXCEPTION 'FAIL list wrong: %', r; END IF;
  PERFORM remove_health_fund_visit(v2);
  r := get_health_fund_visits((SELECT pilates FROM ids), (SELECT d1 FROM ids));
  IF jsonb_array_length(r) <> 1 THEN RAISE EXCEPTION 'FAIL take back did not remove: %', r; END IF;
  n := mark_health_fund_paid('upapp');
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL mark paid set % rows', n; END IF;
  IF NOT (get_health_fund_visits((SELECT pilates FROM ids), (SELECT d1 FROM ids))->0->>'paid')::boolean THEN
    RAISE EXCEPTION 'FAIL visit not paid';
  END IF;
  IF mark_health_fund_paid('upapp') <> 0 THEN RAISE EXCEPTION 'FAIL marked paid twice'; END IF;
  RAISE NOTICE 'ok  add, take back and mark paid';
END $$;
SELECT pg_temp.expect_fail((SELECT admin FROM ids),
  format('SELECT remove_health_fund_visit(%L)', (SELECT id FROM health_fund_visits LIMIT 1)),
  'already paid', 'a paid visit cannot be taken back');
SELECT pg_temp.expect_fail((SELECT alice_u FROM ids),
  'SELECT mark_health_fund_paid(''upapp'')', 'access denied', 'a client cannot mark paid');
