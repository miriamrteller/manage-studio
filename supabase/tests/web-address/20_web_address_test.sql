DO $$
DECLARE
  admin UUID := 'b0000000-0000-4000-8000-00000000000e';  -- admin of "photo"
  alice UUID := 'b0000000-0000-4000-8000-00000000000a';  -- a client of "photo"
  photo UUID := 'a0000000-0000-4000-8000-000000000001';
  v TEXT;
  n INT;
BEGIN
  -- A client can't change it; nobody changes it with a direct update.
  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', false);
  PERFORM set_config('request.jwt.claim.sub', alice::text, false);
  BEGIN
    PERFORM change_my_subdomain('alicesite');
    RAISE EXCEPTION 'FAIL a client changed the web address';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM set_config('request.jwt.claim.sub', admin::text, false);
  SET LOCAL ROLE authenticated;
  BEGIN
    UPDATE tenants SET subdomain = 'direct' WHERE id = photo;
    RAISE EXCEPTION 'FAIL a direct update changed the web address';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
  RAISE NOTICE 'ok  only the admin changes it, and only through change_my_subdomain';

  -- Taken, reserved and badly written addresses are refused.
  BEGIN PERFORM change_my_subdomain('dance'); RAISE EXCEPTION 'FAIL took another studio''s address';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'subdomain_unavailable' THEN RAISE; END IF; END;
  BEGIN PERFORM change_my_subdomain('www'); RAISE EXCEPTION 'FAIL took a reserved address';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'subdomain_unavailable' THEN RAISE; END IF; END;
  BEGIN PERFORM change_my_subdomain('-bad-'); RAISE EXCEPTION 'FAIL took a bad address';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'subdomain_invalid' THEN RAISE; END IF; END;
  RAISE NOTICE 'ok  taken, reserved and badly written addresses are refused';

  -- The change: the old address forwards, is taken, and is audited.
  SELECT change_my_subdomain(' Lens ') INTO v;
  IF v <> 'lens' OR (SELECT subdomain FROM tenants WHERE id = photo) <> 'lens' THEN RAISE EXCEPTION 'FAIL change %', v; END IF;
  IF current_subdomain_for('photo') IS DISTINCT FROM 'lens' THEN RAISE EXCEPTION 'FAIL old address does not forward'; END IF;
  IF current_subdomain_for('lens') IS NOT NULL OR current_subdomain_for('nobody') IS NOT NULL THEN RAISE EXCEPTION 'FAIL forwards what never moved'; END IF;
  IF check_subdomain_available('photo') THEN RAISE EXCEPTION 'FAIL old address offered again'; END IF;
  SELECT count(*) INTO n FROM audit_log WHERE entity_type = 'web_address' AND tenant_id = photo;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL audit rows %', n; END IF;
  RAISE NOTICE 'ok  the old address forwards, stays taken, and the change is audited';

  -- Once only: a second change, even back to the old address, is refused for the studio.
  BEGIN PERFORM change_my_subdomain('lens-studio'); RAISE EXCEPTION 'FAIL changed twice';
  EXCEPTION WHEN check_violation THEN IF SQLERRM <> 'subdomain_change_used' THEN RAISE; END IF; END;
  BEGIN PERFORM change_my_subdomain('photo'); RAISE EXCEPTION 'FAIL went back after the one change';
  EXCEPTION WHEN check_violation THEN IF SQLERRM <> 'subdomain_change_used' THEN RAISE; END IF; END;
  IF (SELECT subdomain FROM tenants WHERE id = photo) <> 'lens' THEN RAISE EXCEPTION 'FAIL second change saved'; END IF;
  SELECT change_my_subdomain('lens') INTO v;  -- the same address: nothing to change, no error
  RAISE NOTICE 'ok  a studio changes its address once; going back counts as a change';

  -- Support lets it change again (clears subdomain_changed_at): every old address forwards to
  -- the newest, and going back to an own old one works.
  UPDATE tenants SET subdomain_changed_at = NULL WHERE id = photo;
  PERFORM change_my_subdomain('lens-studio');
  IF current_subdomain_for('photo') <> 'lens-studio' OR current_subdomain_for('lens') <> 'lens-studio' THEN RAISE EXCEPTION 'FAIL chain'; END IF;
  UPDATE tenants SET subdomain_changed_at = NULL WHERE id = photo;
  PERFORM change_my_subdomain('photo');
  IF current_subdomain_for('photo') IS NOT NULL OR current_subdomain_for('lens-studio') <> 'photo' THEN RAISE EXCEPTION 'FAIL going back'; END IF;
  RAISE NOTICE 'ok  once support allows it again, every old address forwards to the newest';
END $$;

-- Another studio can't be created on an old address.
DO $$
BEGIN
  INSERT INTO tenants (name, subdomain, contact_email, skin, business_preset) VALUES ('New', 'lens', 'n@x.test', 'generic', 'services');
  RAISE EXCEPTION 'FAIL a new studio took an old address';
EXCEPTION WHEN unique_violation THEN
  RAISE NOTICE 'ok  a new studio never gets an old address';
END $$;
