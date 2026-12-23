-- Help with one part: only the service role adds paid parts; parts are merged, never doubled;
-- only the three known parts are stored; the admin sees their parts on their own plan.
DO $$
DECLARE
  admin UUID := 'b0000000-0000-4000-8000-00000000000e';
  photo UUID := 'a0000000-0000-4000-8000-000000000001';
  r RECORD;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', false);
  PERFORM set_config('request.jwt.claim.sub', admin::text, false);
  BEGIN
    PERFORM add_studio_help_parts(photo, ARRAY['cards']);
    RAISE EXCEPTION 'FAIL an admin added help parts';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'ok  only the service role adds help parts';

  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', false);
  PERFORM add_studio_help_parts(photo, ARRAY['data', 'cards']);
  PERFORM add_studio_help_parts(photo, ARRAY['cards', 'offer']);
  SELECT * INTO r FROM studio_subscriptions WHERE tenant_id = photo;
  IF r.help_parts IS DISTINCT FROM ARRAY['cards', 'data', 'offer']::TEXT[] THEN RAISE EXCEPTION 'FAIL merged parts %', r.help_parts; END IF;
  BEGIN
    PERFORM add_studio_help_parts(photo, ARRAY['massage']);
    RAISE EXCEPTION 'FAIL an unknown part was stored';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO platform_help_purchases (tenant_id, parts, amount_agorot) VALUES (photo, '{}', 100);
    RAISE EXCEPTION 'FAIL a purchase with no parts';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  INSERT INTO platform_help_purchases (tenant_id, parts, amount_agorot) VALUES (photo, ARRAY['data'], 100);
  BEGIN
    INSERT INTO platform_help_purchases (tenant_id, parts, amount_agorot) VALUES (photo, ARRAY['offer'], 100);
    RAISE EXCEPTION 'FAIL two help charges waiting at once';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  RAISE NOTICE 'ok  parts merge once each, only known parts, one charge waiting at a time';

  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', false);
  SELECT * INTO r FROM my_studio_subscription();
  IF r.help_parts IS DISTINCT FROM ARRAY['cards', 'data', 'offer']::TEXT[] THEN RAISE EXCEPTION 'FAIL admin view parts %', r.help_parts; END IF;
  RAISE NOTICE 'ok  the admin sees their help parts';
END $$;
