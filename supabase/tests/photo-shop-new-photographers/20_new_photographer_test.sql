-- Every new photographer starts with the photo shop on (20270101083500).
DO $$
DECLARE
  c_shop CONSTANT TEXT := 'billing:photo_shop';
  c_old  CONSTANT UUID := 'a0000000-0000-4000-8000-0000000000f1';
  v_id   UUID;
  v_skin TEXT;
  v_n    INT;
BEGIN
  v_id := provision_studio('New Lens', 'newlens', 'essential', 'photographer', 'owner@example.com');
  IF NOT (c_shop = ANY (get_tenant_features(v_id))) THEN
    RAISE EXCEPTION 'FAIL a new photographer has no photo shop';
  END IF;
  RAISE NOTICE 'ok  a new photographer starts with the photo shop';

  FOREACH v_skin IN ARRAY ARRAY['dance-studio', 'beautician', 'generic'] LOOP
    v_id := provision_studio('Other', 'other-' || v_skin, 'essential', v_skin, 'owner@example.com');
    IF c_shop = ANY (get_tenant_features(v_id)) THEN
      RAISE EXCEPTION 'FAIL a new % got the photo shop', v_skin;
    END IF;
  END LOOP;
  RAISE NOTICE 'ok  other kinds of studio start without it';

  -- A photographer from before this change (a row not made by provision_studio) is left alone.
  INSERT INTO tenants (id, name, subdomain, contact_email, skin) VALUES (c_old, 'Old Lens', 'oldlens', 'o@example.com', 'photographer');
  PERFORM provision_studio('Third Lens', 'thirdlens', 'essential', 'photographer', 'owner@example.com');
  IF EXISTS (SELECT 1 FROM tenant_feature_overrides WHERE tenant_id = c_old) THEN
    RAISE EXCEPTION 'FAIL an existing photographer was changed';
  END IF;
  RAISE NOTICE 'ok  existing studios are left as they are';

  -- A second press: the address is taken, and nothing is added.
  SELECT count(*) INTO v_n FROM tenant_feature_overrides WHERE feature_key = c_shop;
  BEGIN
    PERFORM provision_studio('New Lens', 'newlens', 'essential', 'photographer', 'owner@example.com');
    RAISE EXCEPTION 'FAIL the same studio was made twice';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Subdomain already taken%' THEN RAISE; END IF;
  END;
  IF (SELECT count(*) FROM tenant_feature_overrides WHERE feature_key = c_shop) <> v_n THEN
    RAISE EXCEPTION 'FAIL a refused second press switched a shop on';
  END IF;
  RAISE NOTICE 'ok  a second press changes nothing';

  -- The platform owner can still switch it off for one studio.
  SELECT id INTO v_id FROM tenants WHERE subdomain = 'newlens';
  UPDATE tenant_feature_overrides SET is_enabled = false WHERE tenant_id = v_id AND feature_key = c_shop;
  IF c_shop = ANY (get_tenant_features(v_id)) THEN
    RAISE EXCEPTION 'FAIL the photo shop could not be switched off';
  END IF;
  RAISE NOTICE 'ok  it can still be switched off for one studio';
END $$;

\echo photo-shop-new-photographers: all checks passed
