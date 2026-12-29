-- Business profile: defaults, gates, the audited setter, and "money never reads features".
-- Fixture: client-portal seed. Photo (…01) has admin …0e; Dance (…02) has parent Dina …0d.
DO $$
DECLARE
  photo UUID := 'a0000000-0000-4000-8000-000000000001';
  dance UUID := 'a0000000-0000-4000-8000-000000000002';
  admin UUID := 'b0000000-0000-4000-8000-00000000000e';
  dina  UUID := 'b0000000-0000-4000-8000-00000000000d';
  f     TEXT[];
  r     JSONB;
  n     INT;
  bad   TEXT;
BEGIN
  -- 1. A new studio starts general: 'both' payment flows, every switch off.
  SELECT payment_flow || teaches_classes::text || family_accounts::text || client_booking::text INTO bad FROM tenants WHERE id = photo;
  IF bad <> 'bothfalsefalsefalse' THEN RAISE EXCEPTION 'FAIL new studio defaults are %', bad; END IF;
  f := get_tenant_features(photo);
  IF NOT ('finance:expenses.basic' = ANY(f) AND 'offerings:classes.manage' = ANY(f) AND 'billing:accounts.manage' = ANY(f)) THEN
    RAISE EXCEPTION 'FAIL core features missing: %', f;
  END IF;
  IF NOT ('billing:recurring.enabled' = ANY(f) AND 'billing:quotes.generate' = ANY(f) AND 'billing:delivery.gated' = ANY(f)) THEN
    RAISE EXCEPTION 'FAIL payment_flow both should switch on monthly and project features: %', f;
  END IF;
  IF f && ARRAY['people:families.manage','offerings:structure.configure','scheduling:calendar.view','offerings:booking.public',
                'scheduling:booking.client','scheduling:booking.admin','scheduling:integration.google_calendar','scheduling:penalties.capture'] THEN
    RAISE EXCEPTION 'FAIL switches are off but their features are on: %', f;
  END IF;
  RAISE NOTICE 'ok  a new studio gets core + monthly + project features; the four switches are off';

  -- 2. Payment flow decides monthly vs project; delivery is for every project business, not only photographers.
  PERFORM set_config('request.jwt.claim.sub', admin::text, false);
  PERFORM set_business_profile(photo, 'recurring');
  f := get_tenant_features(photo);
  IF NOT ('billing:recurring.enabled' = ANY(f)) OR 'billing:quotes.generate' = ANY(f) OR 'billing:delivery.gated' = ANY(f) THEN
    RAISE EXCEPTION 'FAIL recurring flow wrong: %', f;
  END IF;
  PERFORM set_business_profile(dance, 'project');  -- not their studio
  RAISE EXCEPTION 'FAIL admin changed another studio';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'ok  recurring flow = monthly only; an admin cannot change another studio';
END $$;

DO $$
DECLARE
  photo UUID := 'a0000000-0000-4000-8000-000000000001';
  dance UUID := 'a0000000-0000-4000-8000-000000000002';
  admin UUID := 'b0000000-0000-4000-8000-00000000000e';
  dina  UUID := 'b0000000-0000-4000-8000-00000000000d';
  f TEXT[]; r JSONB; n INT; bad TEXT;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', admin::text, false);

  -- project flow: the reverse; delivery now on for a studio whose skin is not photographer
  UPDATE tenants SET skin = 'generic' WHERE id = photo;
  -- Changing the field saves the health declaration choice (supabase/tests/field-change); the
  -- health declaration checks below start from a studio that never set it.
  UPDATE tenants SET health_declaration = NULL WHERE id = photo;
  PERFORM set_business_profile(photo, 'project');
  f := get_tenant_features(photo);
  IF 'billing:recurring.enabled' = ANY(f) OR 'billing:dunning.enabled' = ANY(f)
     OR NOT ('billing:quotes.generate' = ANY(f) AND 'billing:delivery.gated' = ANY(f)) THEN
    RAISE EXCEPTION 'FAIL project flow wrong: %', f;
  END IF;
  RAISE NOTICE 'ok  project flow = quotes + delivery (any skin), no monthly';

  -- each switch turns on exactly its set
  PERFORM set_business_profile(photo, NULL, true, NULL, NULL);
  f := get_tenant_features(photo);
  IF NOT (f @> ARRAY['offerings:structure.configure','scheduling:calendar.view','offerings:booking.public'])
     OR 'people:families.manage' = ANY(f) OR 'scheduling:booking.client' = ANY(f) THEN
    RAISE EXCEPTION 'FAIL teaches_classes set wrong: %', f;
  END IF;
  PERFORM set_business_profile(photo, NULL, NULL, true, NULL);
  IF NOT ('people:families.manage' = ANY(get_tenant_features(photo))) THEN RAISE EXCEPTION 'FAIL family_accounts'; END IF;
  PERFORM set_business_profile(photo, NULL, NULL, NULL, true);
  f := get_tenant_features(photo);
  IF NOT (f @> ARRAY['scheduling:booking.client','scheduling:booking.admin','scheduling:integration.google_calendar','scheduling:penalties.capture']) THEN
    RAISE EXCEPTION 'FAIL client_booking set wrong: %', f;
  END IF;
  RAISE NOTICE 'ok  each switch turns on exactly its own features';

  -- switching off hides and never refuses, even with an enrolment on the books
  PERFORM set_business_profile(photo, NULL, false, false, false);
  IF get_tenant_features(photo) && ARRAY['offerings:structure.configure','people:families.manage','scheduling:booking.client'] THEN
    RAISE EXCEPTION 'FAIL switching off did not hide';
  END IF;
  RAISE NOTICE 'ok  switching off hides the features and is never refused';

  -- operator overrides sit on top of the profile
  INSERT INTO tenant_feature_overrides (tenant_id, feature_key, is_enabled, set_by) VALUES
    (photo, 'people:families.manage', true, 'operator'),
    (photo, 'billing:quotes.generate', false, 'operator');
  f := get_tenant_features(photo);
  IF NOT ('people:families.manage' = ANY(f)) OR 'billing:quotes.generate' = ANY(f) THEN
    RAISE EXCEPTION 'FAIL operator overrides ignored: %', f;
  END IF;
  DELETE FROM tenant_feature_overrides WHERE tenant_id = photo;
  RAISE NOTICE 'ok  operator overrides still win over the profile';

  -- audit trail: one row per real change, none for a no-op, a bad value is refused
  SELECT count(*) INTO n FROM audit_log WHERE tenant_id = photo AND entity_type = 'business_profile';
  PERFORM set_business_profile(photo, NULL, false, false, false);
  IF (SELECT count(*) FROM audit_log WHERE tenant_id = photo AND entity_type = 'business_profile') <> n THEN
    RAISE EXCEPTION 'FAIL a no-op change wrote an audit row';
  END IF;
  IF n < 5 THEN RAISE EXCEPTION 'FAIL expected audit rows for the changes, got %', n; END IF;
  BEGIN
    PERFORM set_business_profile(photo, 'weekly');
    RAISE EXCEPTION 'FAIL bad payment_flow accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%payment_flow must be%' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'ok  every real change is audited; a no-op is not; a bad flow is refused';

  -- a client (not an admin) and an anonymous caller are refused
  PERFORM set_config('request.jwt.claim.sub', dina::text, false);
  BEGIN
    PERFORM set_business_profile(dance, 'project');
    RAISE EXCEPTION 'FAIL a client changed the profile';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', '', false);
  BEGIN
    PERFORM set_business_profile(dance, 'project');
    RAISE EXCEPTION 'FAIL an anonymous caller changed the profile';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF has_function_privilege('anon', 'set_business_profile(uuid,text,boolean,boolean,boolean,boolean,boolean,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anon can execute the setter';
  END IF;
  RAISE NOTICE 'ok  clients and anonymous callers cannot change the profile';

  -- THE MONEY INVARIANT: nothing that bills, charges or records a payment may read features.
  -- Switching a feature off must never stop charging a live plan.
  SELECT string_agg(p.proname, ', ') INTO bad
  FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
  WHERE ns.nspname = 'public'
    AND p.proname !~ '^(get_tenant_features|set_business_profile|get_tenant_config_by_(subdomain|host))$'
    AND p.prosrc ~* '(get_tenant_features|feature_definitions|tenant_feature_overrides|enabled_features)'
    AND p.proname ~* '(bill|charge|payment|renew|dunning|invoice|refund|recurring|subscription|collect)';
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'FAIL money functions read features: %', bad; END IF;
  RAISE NOTICE 'ok  no billing/payment function reads features';
END $$;

-- The tenant site config carries the profile, by subdomain and by custom host.
DO $$
DECLARE r RECORD;
BEGIN
  SELECT payment_flow, teaches_classes, family_accounts, client_booking INTO r FROM get_tenant_config_by_subdomain('photo');
  IF r.payment_flow IS NULL OR r.teaches_classes IS NULL OR r.family_accounts IS NULL OR r.client_booking IS NULL THEN
    RAISE EXCEPTION 'FAIL tenant config lacks the profile';
  END IF;
  UPDATE tenants SET custom_domain = 'app.photo.test' WHERE subdomain = 'photo';
  SELECT payment_flow INTO r FROM get_tenant_config_by_host('app.photo.test');
  IF r.payment_flow IS NULL THEN RAISE EXCEPTION 'FAIL host config lacks the profile'; END IF;
  RAISE NOTICE 'ok  tenant config (subdomain and host) returns the profile';
END $$;

-- The columns change only through the setter: a direct UPDATE as a signed-in admin is refused,
-- other tenant columns still update, and the setter itself still works.
DO $$
DECLARE
  photo UUID := 'a0000000-0000-4000-8000-000000000001';
  admin UUID := 'b0000000-0000-4000-8000-00000000000e';
BEGIN
  PERFORM set_config('request.jwt.claim.sub', admin::text, false);
  SET LOCAL ROLE authenticated;
  BEGIN
    UPDATE tenants SET teaches_classes = true WHERE id = photo;
    RAISE EXCEPTION 'FAIL a direct update of the profile was accepted';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'business_profile_use_setter' THEN RAISE; END IF;
  END;
  UPDATE tenants SET name = name WHERE id = photo;   -- other columns unaffected
  PERFORM set_business_profile(photo, NULL, true, NULL, NULL);
  IF NOT (SELECT teaches_classes FROM tenants WHERE id = photo) THEN RAISE EXCEPTION 'FAIL setter blocked by the guard'; END IF;
  RESET ROLE;
  RAISE NOTICE 'ok  direct profile updates are refused; the setter and other columns still work';
END $$;

-- "Clients sign a health declaration": NULL until set (from the field), set only through the
-- setter (audited), refused for a direct update and for anon; the legal profile returns it with
-- the field's default and legal add-on.
DO $$
DECLARE
  photo UUID := 'a0000000-0000-4000-8000-000000000001';
  admin UUID := 'b0000000-0000-4000-8000-00000000000e';
  r RECORD;
  n INT;
BEGIN
  IF (SELECT health_declaration FROM tenants WHERE id = photo) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL an existing studio has a health-declaration setting';
  END IF;
  SELECT * INTO r FROM get_tenant_legal_profile(photo);
  IF r.health_declaration IS NOT NULL THEN RAISE EXCEPTION 'FAIL legal profile setting should be NULL'; END IF;

  PERFORM set_config('request.jwt.claim.sub', admin::text, false);
  SELECT count(*) INTO n FROM audit_log WHERE entity_type = 'business_profile' AND entity_id = photo;
  PERFORM set_business_profile(photo, p_health_declaration => true);
  IF NOT (SELECT health_declaration FROM tenants WHERE id = photo) THEN RAISE EXCEPTION 'FAIL setter did not set it'; END IF;
  IF (SELECT count(*) FROM audit_log WHERE entity_type = 'business_profile' AND entity_id = photo) <> n + 1 THEN
    RAISE EXCEPTION 'FAIL the change was not audited';
  END IF;
  PERFORM set_business_profile(photo, NULL, NULL, NULL, NULL);   -- the old five-argument call still works
  IF NOT (SELECT health_declaration FROM tenants WHERE id = photo) THEN RAISE EXCEPTION 'FAIL NULL changed the setting'; END IF;

  SET LOCAL ROLE authenticated;
  BEGIN
    UPDATE tenants SET health_declaration = false WHERE id = photo;
    RAISE EXCEPTION 'FAIL a direct update of health_declaration was accepted';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM <> 'business_profile_use_setter' THEN RAISE; END IF;
  END;
  RESET ROLE;

  PERFORM set_config('request.jwt.claim.sub', '', false);
  SET LOCAL ROLE anon;
  BEGIN
    PERFORM set_business_profile(photo, p_health_declaration => false);
    RAISE EXCEPTION 'FAIL anon changed the setting';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
  IF NOT (SELECT health_declaration FROM tenants WHERE id = photo) THEN RAISE EXCEPTION 'FAIL the setting changed'; END IF;

  SELECT * INTO r FROM get_tenant_legal_profile(photo);
  IF NOT r.health_declaration THEN RAISE EXCEPTION 'FAIL legal profile lacks the setting'; END IF;
  UPDATE verticals SET legal_addon = 'coaching', default_switches = default_switches || '{"health_declaration": true}'
   WHERE id = (SELECT skin FROM tenants WHERE id = photo);
  SELECT * INTO r FROM get_tenant_legal_profile(photo);
  IF r.skin_legal_addon IS DISTINCT FROM 'coaching' OR r.skin_health_declaration IS NOT TRUE OR r.skin_name_en IS NULL THEN
    RAISE EXCEPTION 'FAIL legal profile lacks the field''s choices: %', row(r.skin_legal_addon, r.skin_health_declaration, r.skin_name_en);
  END IF;
  RAISE NOTICE 'ok  health declaration: setter only (audited), refused directly and for anon; legal profile returns it and the field''s add-on';
END $$;

-- The studio's own words (tenants.labels.words): NULL until chosen, set only through the setter
-- (audited), beside whatever else labels holds; a wrong shape is refused and changes nothing; the
-- site's config returns them, so the app and its public pages read the same words.
DO $$
DECLARE
  photo UUID := 'a0000000-0000-4000-8000-000000000001';
  admin UUID := 'b0000000-0000-4000-8000-00000000000e';
  own   JSONB := '{"project": {"own": {"en": {"one": "gig", "many": "gigs"}, "he": {"one": "הופעה", "many": "הופעות", "gender": "f"}}}, "appointment": {"word": "treatments"}}';
  bad   JSONB;
  seen  JSONB;
  n     INT;
BEGIN
  IF (SELECT labels -> 'words' FROM tenants WHERE id = photo) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL an existing studio has chosen words';
  END IF;
  UPDATE tenants SET labels = '{"class": {"en": "Workshop"}}' WHERE id = photo;
  PERFORM set_config('request.jwt.claim.sub', admin::text, false);
  SELECT count(*) INTO n FROM audit_log WHERE entity_type = 'business_profile' AND entity_id = photo;

  PERFORM set_business_profile(photo, p_words => '{"project": {"word": "jobs"}}');
  PERFORM set_business_profile(photo, p_words => own);
  IF (SELECT labels FROM tenants WHERE id = photo) <> jsonb_build_object('class', '{"en": "Workshop"}'::jsonb, 'words', own) THEN
    RAISE EXCEPTION 'FAIL the words were not saved beside the other labels';
  END IF;
  IF (SELECT count(*) FROM audit_log WHERE entity_type = 'business_profile' AND entity_id = photo) <> n + 2 THEN
    RAISE EXCEPTION 'FAIL the words were not audited';
  END IF;
  PERFORM set_business_profile(photo, NULL, NULL, NULL, NULL);
  PERFORM set_business_profile(photo, p_client_booking => true);
  IF (SELECT labels -> 'words' FROM tenants WHERE id = photo) <> own THEN
    RAISE EXCEPTION 'FAIL saving another setting lost the words';
  END IF;

  FOREACH bad IN ARRAY ARRAY[
    '[]', '"jobs"', '{"class": {"word": "jobs"}}', '{"project": "jobs"}', '{"project": null}', '{"project": {}}',
    '{"project": {"word": "<b>jobs</b>"}}', '{"project": {"word": 7}}',
    '{"project": {"own": {"en": {"one": "gig", "many": "gigs"}}}}',
    '{"project": {"own": {"en": {"one": " ", "many": "gigs"}, "he": {"one": "א", "many": "ב", "gender": "f"}}}}',
    '{"project": {"own": {"en": {"one": "gig", "many": "gigs"}, "he": {"one": "א", "many": "ב", "gender": "x"}}}}',
    '{"project": {"own": {"en": {"one": "gig", "many": "a very long word that nobody would use"}, "he": {"one": "א", "many": "ב", "gender": "m"}}}}'
  ]::jsonb[] LOOP
    BEGIN
      PERFORM set_business_profile(photo, p_words => bad);
      RAISE EXCEPTION 'FAIL accepted %', bad;
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT LIKE 'words must be%' THEN RAISE; END IF;
    END;
  END LOOP;
  IF (SELECT labels -> 'words' FROM tenants WHERE id = photo) <> own THEN RAISE EXCEPTION 'FAIL a refused choice changed the words'; END IF;

  SELECT to_jsonb(c) -> 'labels' -> 'words' INTO seen FROM get_tenant_config_by_subdomain('photo') c;
  IF seen IS DISTINCT FROM own THEN RAISE EXCEPTION 'FAIL the site config lacks the words: %', seen; END IF;
  SELECT to_jsonb(c) -> 'labels' -> 'words' INTO seen FROM get_tenant_config_by_host('app.photo.test') c;
  IF seen IS DISTINCT FROM own THEN RAISE EXCEPTION 'FAIL the custom domain config lacks the words: %', seen; END IF;

  PERFORM set_business_profile(photo, p_words => '{}');   -- back to the field's own words
  UPDATE tenants SET labels = 'null' WHERE id = photo;
  PERFORM set_business_profile(photo, p_words => '{"project": {"word": "jobs"}}');
  IF (SELECT labels #>> '{words,project,word}' FROM tenants WHERE id = photo) IS DISTINCT FROM 'jobs' THEN
    RAISE EXCEPTION 'FAIL the words were lost where labels was empty';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '', false);
  BEGIN
    PERFORM set_business_profile(photo, p_words => '{"project": {"word": "events"}}');
    RAISE EXCEPTION 'FAIL an anonymous caller changed the words';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'ok  own words: saved beside other labels and audited; a wrong shape is refused; the site config returns them';
END $$;

-- Existing-studio data step: re-run it over rows shaped like the untouched backfill and check the result.
UPDATE tenants SET skin = 'photographer', payment_flow = 'both', teaches_classes = true, family_accounts = true, client_booking = true
 WHERE subdomain = 'photo';
UPDATE tenants SET skin = 'generic', payment_flow = 'both', teaches_classes = true, family_accounts = true, client_booking = true
 WHERE subdomain = 'dance';
INSERT INTO tenants (name, subdomain, contact_email, skin) VALUES ('Fresh', 'fresh', 'f@x.test', 'generic');
\ir ../../migrations/20261103133114_business_profile_existing_studios.sql
DO $$
DECLARE r RECORD;
BEGIN
  SELECT * INTO r FROM tenants WHERE subdomain = 'photo';
  IF NOT (r.payment_flow = 'both' AND NOT r.teaches_classes AND NOT r.family_accounts AND r.client_booking) THEN
    RAISE EXCEPTION 'FAIL photographer profile wrong: %', row(r.payment_flow, r.teaches_classes, r.family_accounts, r.client_booking);
  END IF;
  SELECT * INTO r FROM tenants WHERE subdomain = 'dance';
  IF NOT (r.payment_flow = 'recurring' AND r.teaches_classes AND r.family_accounts AND r.client_booking) THEN
    RAISE EXCEPTION 'FAIL class studio profile wrong: %', row(r.payment_flow, r.teaches_classes, r.family_accounts, r.client_booking);
  END IF;
  SELECT * INTO r FROM tenants WHERE subdomain = 'fresh';
  IF NOT (r.payment_flow = 'both' AND NOT r.teaches_classes AND NOT r.family_accounts AND NOT r.client_booking) THEN
    RAISE EXCEPTION 'FAIL a new studio was touched: %', row(r.payment_flow, r.teaches_classes, r.family_accounts, r.client_booking);
  END IF;
  RAISE NOTICE 'ok  existing studios keep their menu (photographer: projects; class studios: classes); a new studio is untouched';
END $$;
