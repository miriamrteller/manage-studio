-- Studio A's admin, a client of studio A and a visitor reach nothing of another studio, in any
-- table or view with a studio id. Lists every place that does, then fails.
\set ON_ERROR_STOP 1

DO $$
DECLARE
  a UUID := sep.id_of('tenants', 0);
  -- Tables that hold no studio id on purpose. A new table without one must be added to one of
  -- these lists, or be given a tenant_id.
  -- Lists and website words that are the same for everyone, so anyone may read them:
  same_for_all TEXT[] := ARRAY['verticals', 'feature_definitions', 'expense_category_catalog', 'blog_posts', 'site_settings'];
  -- OpalSwift's own, and codes only the server reads: nobody in a studio may read them.
  only_server TEXT[] := ARRAY['otp_codes', 'platform_billing_settings', 'platform_owner_emails', 'platform_private_codes',
                              'platform_private_offer', 'platform_setup_calls', 'platform_studio_emails', 'platform_saved_emails',
                              'platform_saved_email_sends', 'site_bar_clicks',
                              'studio_files_events'];
  -- Belongs to a payment, whose studio decides who may read it:
  by_payment TEXT[] := ARRAY['payment_document_access_log'];
  who RECORD; t RECORD; bad TEXT[] := '{}'; missing TEXT; n BIGINT; own BIGINT; cols TEXT; one JSONB; k INT; own_seen INT := 0; col TEXT; checked INT := 0;
BEGIN
  SELECT string_agg(c.relname, ', ' ORDER BY c.relname) INTO missing
  FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
  WHERE s.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relname <> 'tenants' AND NOT (c.relname = ANY (same_for_all || only_server || by_payment))
    AND NOT EXISTS (SELECT 1 FROM pg_attribute x WHERE x.attrelid = c.oid AND x.attname = 'tenant_id' AND NOT x.attisdropped);
  IF missing IS NOT NULL THEN
    bad := bad || format('no tenant_id in: %s. Add one, or list the table at the top of this test', missing);
  END IF;

  FOR who IN SELECT * FROM (VALUES
    ('admin of studio A', 'authenticated', sep.id_of('admin', 0)),
    ('client of studio A', 'authenticated', sep.id_of('user_profiles', 0)),
    ('visitor', 'anon', NULL::uuid)) v(label, role, uid)
  LOOP
    PERFORM set_config('request.jwt.claim.sub', coalesce(who.uid::text, ''), true);
    PERFORM set_config('request.jwt.claim.role', who.role, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', who.uid, 'role', who.role, 'email', 'same@example.test')::text, true);
    FOR t IN
      SELECT c.relname AS tbl, c.relkind FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
      WHERE s.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm')
        AND (c.relname = 'tenants' OR EXISTS (SELECT 1 FROM pg_attribute x WHERE x.attrelid = c.oid AND x.attname = 'tenant_id' AND NOT x.attisdropped))
      ORDER BY 1
    LOOP
      checked := checked + 1;
      col := CASE WHEN t.tbl = 'tenants' THEN 'id' ELSE 'tenant_id' END;
      -- Read
      BEGIN
        EXECUTE format('SET LOCAL ROLE %I', who.role);
        EXECUTE format('SELECT count(*) FILTER (WHERE %1$I IS DISTINCT FROM %2$L), count(*) FILTER (WHERE %1$I = %2$L) FROM public.%3$I', col, a, t.tbl) INTO n, own;
        RESET ROLE;
        IF n > 0 THEN bad := bad || format('%s can read %s row(s) of other studios in %s', who.label, n, t.tbl); END IF;
        IF own > 0 AND who.label LIKE 'admin%' THEN own_seen := own_seen + 1; END IF;
      EXCEPTION WHEN insufficient_privilege THEN RESET ROLE; END;
      CONTINUE WHEN t.relkind NOT IN ('r', 'p');
      -- Change, then delete (each undone: the block raises at the end)
      BEGIN
        EXECUTE format('SET LOCAL ROLE %I', who.role);
        EXECUTE format('UPDATE public.%1$I SET %2$I = %2$I WHERE %2$I IS DISTINCT FROM %3$L', t.tbl, col, a);
        GET DIAGNOSTICS n = ROW_COUNT;
        RAISE EXCEPTION USING errcode = 'SEP01', message = n::text;
      EXCEPTION
        WHEN sqlstate 'SEP01' THEN
          RESET ROLE;
          IF SQLERRM::int > 0 THEN bad := bad || format('%s can change rows of other studios in %s', who.label, t.tbl); END IF;
        WHEN insufficient_privilege THEN RESET ROLE;
      END;
      BEGIN
        EXECUTE format('SET LOCAL ROLE %I', who.role);
        EXECUTE format('DELETE FROM public.%1$I WHERE %2$I IS DISTINCT FROM %3$L', t.tbl, col, a);
        GET DIAGNOSTICS n = ROW_COUNT;
        RAISE EXCEPTION USING errcode = 'SEP01', message = n::text;
      EXCEPTION
        WHEN sqlstate 'SEP01' THEN
          RESET ROLE;
          IF SQLERRM::int > 0 THEN bad := bad || format('%s can delete rows of other studios in %s', who.label, t.tbl); END IF;
        WHEN insufficient_privilege THEN RESET ROLE;
      END;
      -- Add a row to another studio, and move an own row there. Triggers are off for these two, so
      -- row security alone has to refuse them.
      SELECT string_agg(quote_ident(x.attname), ', ' ORDER BY x.attnum) INTO cols FROM pg_attribute x
      WHERE x.attrelid = format('public.%I', t.tbl)::regclass AND x.attnum > 0 AND NOT x.attisdropped AND x.attgenerated = '' AND x.attidentity = '';
      FOR k IN 1..2 LOOP
        EXECUTE format('SELECT to_jsonb(x) FROM public.%I x WHERE %I = %L LIMIT 1', t.tbl, col, sep.id_of('tenants', k)) INTO one;
        BEGIN
          SET LOCAL session_replication_role = replica;
          EXECUTE format('SET LOCAL ROLE %I', who.role);
          EXECUTE format('INSERT INTO public.%1$I (%2$s) SELECT %2$s FROM jsonb_populate_record(NULL::public.%1$I, $1)', t.tbl, cols) USING one;
          RAISE EXCEPTION USING errcode = 'SEP01', message = 'added';
        EXCEPTION
          WHEN insufficient_privilege THEN RESET ROLE;
          WHEN OTHERS THEN  -- added, or refused only later by another rule of the table
            RESET ROLE;
            bad := bad || format('%s can add a row to another studio in %s', who.label, t.tbl);
        END;
      END LOOP;
      BEGIN
        SET LOCAL session_replication_role = replica;
        EXECUTE format('SET LOCAL ROLE %I', who.role);
        EXECUTE format('UPDATE public.%I SET %2$I = %3$L WHERE %2$I = %4$L', t.tbl, col, sep.id_of('tenants', 1), a);
        GET DIAGNOSTICS n = ROW_COUNT;
        RAISE EXCEPTION USING errcode = 'SEP01', message = n::text;
      EXCEPTION
        WHEN insufficient_privilege THEN RESET ROLE;
        WHEN sqlstate 'SEP01' THEN
          RESET ROLE;
          IF SQLERRM::int > 0 THEN bad := bad || format('%s can move their own rows to another studio in %s', who.label, t.tbl); END IF;
        WHEN OTHERS THEN
          RESET ROLE;
          bad := bad || format('%s can move their own rows to another studio in %s', who.label, t.tbl);
      END;
      SET LOCAL session_replication_role = origin;
    END LOOP;

    FOREACH col IN ARRAY only_server || by_payment LOOP
      BEGIN
        EXECUTE format('SET LOCAL ROLE %I', who.role);
        EXECUTE format('SELECT count(*) FROM public.%I x %s', col,
          CASE WHEN col = ANY (by_payment) THEN format('WHERE x.payment_id <> %L', sep.id_of('payments', 0)) ELSE '' END) INTO n;
        RESET ROLE;
        IF n > 0 THEN bad := bad || format('%s can read %s row(s) of %s', who.label, n, col); END IF;
      EXCEPTION WHEN insufficient_privilege THEN RESET ROLE; END;
    END LOOP;

    -- Stored files: a private bucket shows nothing of another studio, and no bucket lets one
    -- studio replace, delete or add another's files.
    FOR t IN SELECT id AS tbl, public AS open_to_all FROM storage.buckets ORDER BY id LOOP
      EXECUTE format('SET LOCAL ROLE %I', who.role);
      SELECT count(*) INTO n FROM storage.objects o WHERE o.bucket_id = t.tbl AND o.metadata ->> 'studio' <> a::text;
      RESET ROLE;
      IF n > 0 AND NOT t.open_to_all THEN bad := bad || format('%s can open files of other studios in the bucket %s', who.label, t.tbl); END IF;
      IF who.label NOT LIKE 'admin%' THEN
        EXECUTE format('SET LOCAL ROLE %I', who.role);
        SELECT count(*) INTO n FROM storage.objects o WHERE o.bucket_id = t.tbl AND o.metadata ? 'of_another_client';
        RESET ROLE;
        IF n > 0 THEN bad := bad || format('%s can open files of another client in the bucket %s', who.label, t.tbl); END IF;
      END IF;
      FOREACH col IN ARRAY ARRAY['UPDATE storage.objects SET name = name', 'DELETE FROM storage.objects'] LOOP
        BEGIN
          EXECUTE format('SET LOCAL ROLE %I', who.role);
          EXECUTE format('%s WHERE bucket_id = %L AND metadata ->> ''studio'' <> %L', col, t.tbl, a);
          GET DIAGNOSTICS n = ROW_COUNT;
          RAISE EXCEPTION USING errcode = 'SEP01', message = n::text;
        EXCEPTION
          WHEN sqlstate 'SEP01' THEN
            RESET ROLE;
            IF SQLERRM::int > 0 THEN bad := bad || format('%s can change or delete files of other studios in the bucket %s', who.label, t.tbl); END IF;
          WHEN insufficient_privilege THEN RESET ROLE;
        END;
      END LOOP;
      BEGIN
        EXECUTE format('SET LOCAL ROLE %I', who.role);
        INSERT INTO storage.objects (bucket_id, name) VALUES (t.tbl, sep.id_of('tenants', 1) || '/' || sep.id_of('offerings', 1) || '/cover.webp/x');
        RAISE EXCEPTION USING errcode = 'SEP01', message = 'added';
      EXCEPTION
        WHEN insufficient_privilege THEN RESET ROLE;
        WHEN sqlstate 'SEP01' THEN
          RESET ROLE;
          bad := bad || format('%s can add files to another studio in the bucket %s', who.label, t.tbl);
      END;
    END LOOP;
  END LOOP;

  -- The check itself works: the admin does see their own studio.
  IF own_seen < 50 THEN bad := bad || format('the admin sees their own rows in only %s tables: the test data is broken', own_seen); END IF;

  IF cardinality(bad) > 0 THEN
    RAISE EXCEPTION E'Studios mix:\n%', array_to_string(bad, E'\n');
  END IF;
  RAISE NOTICE 'ok  % looks at a table by an admin, a client and a visitor of studio A: nothing of another studio (own rows seen in % tables)', checked, own_seen;
END $$;
