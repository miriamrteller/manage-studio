-- Guest enrolment limits: guest_enrolment_check_email, guest_enrolment_create_family
-- and guest_enrolment_create_adult, through private.allow_public_attempt.
CREATE TEMP TABLE ids AS SELECT
  gen_random_uuid() AS studio, gen_random_uuid() AS other_studio,
  'gl-' || substr(md5(random()::text), 1, 8) AS sub, 'gl-o-' || substr(md5(random()::text), 1, 8) AS other_sub;

INSERT INTO tenants (id, name, subdomain, contact_email)
SELECT studio, 'Limits studio', sub, 'l@example.test' FROM ids
UNION ALL
SELECT other_studio, 'Other studio', other_sub, 'o@example.test' FROM ids;

INSERT INTO people (tenant_id, name, email, status)
SELECT studio, 'Known parent', 'known@example.test', 'active' FROM ids;

CREATE FUNCTION pg_temp.from_ip(p_ip text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.headers', json_build_object('x-forwarded-for', p_ip || ', 10.0.0.1')::text, false);
$$;

CREATE FUNCTION pg_temp.error_of(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RETURN SQLERRM;
END;
$$;

DO $$
DECLARE
  v ids%ROWTYPE;
  i int;
  v_res jsonb;
  v_err text;
BEGIN
  SELECT * INTO v FROM ids;

  -- 1. Email checks answer truthfully up to 200 an hour, then always "not registered".
  PERFORM pg_temp.from_ip('203.0.113.7');
  FOR i IN 1..200 LOOP
    v_res := guest_enrolment_check_email(v.sub, 'known@example.test');
    IF (v_res->>'registered')::boolean IS NOT TRUE THEN
      RAISE EXCEPTION 'FAIL check % should find the known email: %', i, v_res;
    END IF;
  END LOOP;
  v_res := guest_enrolment_check_email(v.sub, 'known@example.test');
  IF (v_res->>'registered')::boolean IS NOT FALSE THEN
    RAISE EXCEPTION 'FAIL check 201 should answer not registered: %', v_res;
  END IF;
  RAISE NOTICE 'ok  email checks stop telling after 200 an hour';

  -- 2. Another connection, and the same connection on another studio, are not affected.
  PERFORM pg_temp.from_ip('198.51.100.2');
  IF (guest_enrolment_check_email(v.sub, 'known@example.test')->>'registered')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL another connection was limited';
  END IF;
  PERFORM pg_temp.from_ip('203.0.113.7');
  IF (guest_enrolment_check_email(v.other_sub, 'nobody@example.test')->>'registered')::boolean IS NOT FALSE THEN
    RAISE EXCEPTION 'FAIL other studio answer';
  END IF;
  IF (SELECT attempt_count FROM private.public_attempts
      WHERE tenant_id = v.other_studio AND client_key = '203.0.113.7' AND action = 'check_email') <> 1 THEN
    RAISE EXCEPTION 'FAIL other studio shares the count';
  END IF;
  RAISE NOTICE 'ok  limits are per connection and per studio';

  -- 3. New families and adults: 200 an hour per connection (one open evening on one
  --    Wi-Fi stays far below it), then refused.
  PERFORM pg_temp.from_ip('192.0.2.9');
  FOR i IN 1..200 LOOP
    v_res := guest_enrolment_create_adult(v.sub, 'Adult ' || i, 'adult' || i || '@example.test', NULL, NULL);
  END LOOP;
  v_err := pg_temp.error_of(format(
    'SELECT guest_enrolment_create_family(%L, %L, %L, %L, %L, %L::date)',
    v.sub, 'Parent', 'parent201@example.test', '', 'Child', '2018-01-01'));
  IF v_err IS DISTINCT FROM 'Too many tries from this connection' THEN
    RAISE EXCEPTION 'FAIL family 201: %', v_err;
  END IF;
  RAISE NOTICE 'ok  new families and adults stop after 200 an hour';

  -- 4. After an hour the count starts again.
  UPDATE private.public_attempts SET window_start = now() - interval '61 minutes'
  WHERE tenant_id = v.studio AND client_key = '192.0.2.9';
  v_res := guest_enrolment_create_family(v.sub, 'Parent', 'parent202@example.test', '', 'Child', '2018-01-01');
  IF v_res->>'studentPersonId' IS NULL THEN
    RAISE EXCEPTION 'FAIL family after the hour: %', v_res;
  END IF;
  RAISE NOTICE 'ok  the limit lifts after an hour';

  -- 5. A request with no client address is never counted or limited.
  PERFORM set_config('request.headers', '{}', false);
  FOR i IN 1..205 LOOP
    v_res := guest_enrolment_create_adult(v.sub, 'No address ' || i, 'noaddr' || i || '@example.test', NULL, NULL);
  END LOOP;
  IF (guest_enrolment_check_email(v.sub, 'known@example.test')->>'registered')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL email check without an address was limited';
  END IF;
  IF EXISTS (SELECT 1 FROM private.public_attempts WHERE client_key IN ('', 'unknown')) THEN
    RAISE EXCEPTION 'FAIL a request without an address was counted';
  END IF;
  RAISE NOTICE 'ok  requests without a client address are never limited';
END;
$$;

-- 6. The public can't call the limiter or the old engagement RPC.
DO $$
BEGIN
  IF has_function_privilege('anon', 'private.allow_public_attempt(uuid, text, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anon can call the limiter';
  END IF;
  IF has_function_privilege('anon', 'public.guest_enrolment_create_engagement(text, uuid, uuid, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anon can still call guest_enrolment_create_engagement';
  END IF;
  RAISE NOTICE 'ok  limiter and old engagement RPC are closed to the public';
END;
$$;
