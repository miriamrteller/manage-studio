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

  SELECT * INTO r FROM studio_subscriptions WHERE tenant_id = photo;
  IF NOT r.setup_included THEN RAISE EXCEPTION 'FAIL all three parts did not include the full set-up'; END IF;
  RAISE NOTICE 'ok  all three parts include the full set-up';

  -- What was paid for help: succeeded only (the waiting ₪1 above never counts).
  UPDATE platform_help_purchases SET status = 'succeeded', amount_agorot = 14900 WHERE tenant_id = photo AND status = 'pending';
  INSERT INTO platform_help_purchases (tenant_id, parts, amount_agorot, status) VALUES (photo, ARRAY['offer'], 9200, 'failed');
  IF studio_help_paid_agorot(photo) IS DISTINCT FROM 14900 THEN
    RAISE EXCEPTION 'FAIL help paid %', studio_help_paid_agorot(photo);
  END IF;
  RAISE NOTICE 'ok  help paid so far counts only payments that went through';

  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', false);
  SELECT * INTO r FROM my_studio_subscription();
  IF r.help_parts IS DISTINCT FROM ARRAY['cards', 'data', 'offer']::TEXT[] THEN RAISE EXCEPTION 'FAIL admin view parts %', r.help_parts; END IF;
  IF r.help_paid_agorot IS DISTINCT FROM 14900 THEN RAISE EXCEPTION 'FAIL admin view paid %', r.help_paid_agorot; END IF;
  RAISE NOTICE 'ok  the admin sees their help parts and what they paid for them';
END $$;
