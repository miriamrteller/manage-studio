-- Deleting studios that stop paying (owner, 31 Dec 2026). A studio on a running plan, with free
-- time, HQ, a kept studio, a studio OpalSwift set up, one that issued a real receipt, a free beta
-- studio and a studio that existed before deleting was switched on are never picked, closed or
-- deleted. A studio that is due is deleted completely and only once every step is done: its rows
-- go, another studio's stay, the billing, security log and proof stay, and its web address is free.
\o /dev/null
SET session_replication_role = replica;
-- The photographer studio of 10_seed.sql becomes a self-serve trial that ended 200 days ago.
UPDATE tenants SET signup_source = 'self_serve', trial_ends_at = now() - interval '200 days', created_at = now() - interval '230 days'
 WHERE id = 'a0000000-0000-4000-8000-000000000001';
INSERT INTO tenants (id, name, subdomain, contact_email, skin, business_preset, signup_source, trial_ends_at, created_at) VALUES
 ('a0000000-0000-4000-8000-0000000009d1','Running','running1','r@x.test','generic','services','self_serve', now() - interval '200 days', now()),
 ('a0000000-0000-4000-8000-0000000009d2','Free','free1','f@x.test','generic','services','self_serve', now() - interval '200 days', now()),
 ('a0000000-0000-4000-8000-0000000009d3','Kept','kept1','k@x.test','generic','services','self_serve', now() - interval '200 days', now()),
 ('a0000000-0000-4000-8000-0000000009d4','Ours','ours1','o@x.test','generic','services','operator', now() - interval '200 days', now()),
 ('a0000000-0000-4000-8000-0000000009d5','Money','money1','m@x.test','generic','services','self_serve', now() - interval '200 days', now()),
 ('a0000000-0000-4000-8000-0000000009d6','Old','old1','x@x.test','generic','services','self_serve', now() - interval '200 days', now() - interval '300 days'),
 ('a0000000-0000-4000-8000-0000000009d7','Trial','trial1','t@x.test','generic','services','self_serve', now() + interval '5 days', now()),
 -- A free beta studio: no trial end, no plan.
 ('a0000000-0000-4000-8000-0000000009d8','Beta','beta1','b@x.test','generic','services','self_serve', NULL, now());
-- Deleting started 260 days ago here: the photographer studio (230 days old) came after it, "Old"
-- (300 days) was there before, so it is never deleted on its own (no notice is ever sent).
UPDATE platform_billing_settings SET studio_deletion_from = now() - interval '260 days', studio_copy_opened_at = now();
-- The tests before this one leave their own plans and payments: start these studios clean.
DELETE FROM studio_subscriptions WHERE tenant_id IN ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002');
DELETE FROM platform_payments WHERE tenant_id IN ('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000002');
INSERT INTO studio_subscriptions (tenant_id, card_token_enc, card_last4, next_charge_on, paid_through, billing_interval, free_until) VALUES
 ('a0000000-0000-4000-8000-0000000009d1', '\x01', '4242', current_date + 10, current_date + 10, 'month', NULL),
 ('a0000000-0000-4000-8000-0000000009d2', NULL, NULL, NULL, NULL, 'month', current_date + 5),
 ('a0000000-0000-4000-8000-000000000001', '\x01', '4242', NULL, NULL, 'month', NULL);
INSERT INTO people (id, tenant_id, name) VALUES ('c0000000-0000-4000-8000-0000000009d5','a0000000-0000-4000-8000-0000000009d5','Payer');
INSERT INTO payments (tenant_id, person_id, pretax_amount_minor, total_amount_minor, external_document_id) VALUES
 ('a0000000-0000-4000-8000-0000000009d5', 'c0000000-0000-4000-8000-0000000009d5', 1000, 1000, 'doc-1');
SET session_replication_role = origin;
\o

DO $$
DECLARE
  photo UUID := 'a0000000-0000-4000-8000-000000000001';
  dance UUID := 'a0000000-0000-4000-8000-000000000002';
  holds JSONB := '{"a0000000-0000-4000-8000-0000000009d1":"running_plan","a0000000-0000-4000-8000-0000000009d2":"running_plan",
                   "a0000000-0000-4000-8000-0000000009d3":"kept","a0000000-0000-4000-8000-0000000009d4":"set_up_by_opalswift",
                   "a0000000-0000-4000-8000-0000000009d5":"took_money","a0000000-0000-4000-8000-0000000009d6":"existing",
                   "a0000000-0000-4000-8000-0000000009d7":"running_plan","a0000000-0000-4000-8000-0000000009d8":"running_plan"}';
  k TEXT;
  v TEXT;
  r JSONB;
  v_photo_tables TEXT[];
  v_dance_before JSONB := '{}';
  v_dance_after JSONB := '{}';
  v_table TEXT;
  v_n BIGINT;
  v_cat UUID;
BEGIN
  PERFORM set_config('app.encryption_key', 'test-key-for-this-database', false);
  INSERT INTO studio_deletion_keep (tenant_id) VALUES ('a0000000-0000-4000-8000-0000000009d3');
  -- A saved card with no plan end: a running plan. The photographer studio's card is a saved card
  -- after its trial, so take it off to make it a trial that ended.
  UPDATE studio_subscriptions SET card_token_enc = NULL, card_last4 = NULL WHERE tenant_id = photo;

  FOR k, v IN SELECT * FROM jsonb_each_text(holds) LOOP
    IF private.studio_deletion_hold(k::uuid) IS DISTINCT FROM v THEN
      RAISE EXCEPTION 'FAIL hold for %: % (wanted %)', k, private.studio_deletion_hold(k::uuid), v;
    END IF;
  END LOOP;
  IF private.studio_deletion_hold(photo) IS NOT NULL THEN RAISE EXCEPTION 'FAIL the ended trial is held: %', private.studio_deletion_hold(photo); END IF;
  IF private.studio_deletion_hold(private.platform_hq_tenant()) IS DISTINCT FROM 'hq' AND private.platform_hq_tenant() IS NOT NULL THEN RAISE EXCEPTION 'FAIL HQ not held'; END IF;
  IF (SELECT reason FROM private.studio_stopped(photo)) <> 'trial' THEN RAISE EXCEPTION 'FAIL reason'; END IF;
  IF private.studio_deletion_close_days('unpaid', true) <> 120 OR private.studio_deletion_close_days('unpaid', false) <> 90
     OR private.studio_deletion_close_days('cancelled', true) <> 90 OR private.studio_deletion_close_days('trial', false) <> 90 THEN
    RAISE EXCEPTION 'FAIL close days';
  END IF;
  RAISE NOTICE 'ok  running plans, free time, trials, kept, OpalSwift-set-up, receipts, beta and existing studios are held';

  -- Even with every step forged as done, a held studio is never closed or deleted.
  FOR k IN SELECT jsonb_object_keys(holds) LOOP
    INSERT INTO studio_deletion_steps (tenant_id, stopped_at, sent, closed_at)
    VALUES (k::uuid, now() - interval '200 days',
            jsonb_build_object('email2', jsonb_build_object('delivered', true), 'email4', jsonb_build_object('delivered', true, 'at', now() - interval '5 days')),
            NULL);
    IF public.studio_deletion_close(k::uuid) THEN RAISE EXCEPTION 'FAIL closed a held studio %', k; END IF;
    UPDATE studio_deletion_steps SET closed_at = now() - interval '5 days' WHERE tenant_id = k::uuid;
    BEGIN
      PERFORM public.studio_deletion_purge(k::uuid);
      RAISE EXCEPTION 'FAIL deleted a held studio %', k;
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF;
    END;
    IF (SELECT deleted_at FROM tenants WHERE id = k::uuid) IS NOT NULL THEN RAISE EXCEPTION 'FAIL %', k; END IF;
  END LOOP;
  RAISE NOTICE 'ok  a held studio is never closed or deleted, whatever its steps say';

  -- The due studio: not closed before its files email was delivered, nor before its day.
  INSERT INTO studio_deletion_steps (tenant_id, stopped_at, sent) VALUES (photo, now() - interval '200 days', '{}');
  IF public.studio_deletion_close(photo) THEN RAISE EXCEPTION 'FAIL closed without the files email'; END IF;
  UPDATE studio_deletion_steps SET sent = jsonb_build_object('email2', jsonb_build_object('delivered', true, 'at', now() - interval '10 days')),
         stopped_at = now() - interval '200 days' WHERE tenant_id = photo;
  IF public.studio_deletion_close(photo) THEN RAISE EXCEPTION 'FAIL closed without the 1-day email'; END IF;
  UPDATE studio_deletion_steps SET sent = jsonb_build_object('email2', jsonb_build_object('delivered', true, 'at', now() - interval '3 days'),
         'email3', jsonb_build_object('delivered', true, 'at', now() - interval '2 days')) WHERE tenant_id = photo;
  IF public.studio_deletion_close(photo) THEN RAISE EXCEPTION 'FAIL closed less than 7 days after a late files email'; END IF;
  UPDATE studio_deletion_steps SET sent = jsonb_build_object('email2', jsonb_build_object('delivered', true, 'at', now() - interval '10 days'),
         'email3', jsonb_build_object('delivered', true, 'at', now() - interval '2 days')), stopped_at = now() - interval '89 days' WHERE tenant_id = photo;
  IF public.studio_deletion_close(photo) THEN RAISE EXCEPTION 'FAIL closed before day 90'; END IF;
  UPDATE platform_billing_settings SET studio_deletion_on = false;
  UPDATE studio_deletion_steps SET stopped_at = now() - interval '200 days' WHERE tenant_id = photo;
  IF public.studio_deletion_close(photo) THEN RAISE EXCEPTION 'FAIL closed while switched off'; END IF;
  UPDATE platform_billing_settings SET studio_deletion_on = true;
  IF NOT public.studio_deletion_close(photo) THEN RAISE EXCEPTION 'FAIL did not close a due studio'; END IF;
  IF public.studio_deletion_close(photo) THEN RAISE EXCEPTION 'FAIL closed twice'; END IF;
  -- Until a real copy was opened with the backup key: held, not closed, not deleted, no closing day.
  UPDATE platform_billing_settings SET studio_copy_opened_at = NULL;
  IF (SELECT hold FROM public.studio_deletion_due() WHERE tenant_id = photo) IS DISTINCT FROM 'copy_not_opened' THEN RAISE EXCEPTION 'FAIL not held before a copy was opened'; END IF;
  BEGIN PERFORM public.studio_deletion_purge(photo); RAISE EXCEPTION 'FAIL deleted before a copy was opened';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'this studio is held: copy_not_opened' THEN RAISE; END IF; END;
  UPDATE studio_deletion_steps SET closed_at = NULL WHERE tenant_id = photo;
  IF public.studio_deletion_close(photo) THEN RAISE EXCEPTION 'FAIL closed before a copy was opened'; END IF;
  BEGIN
    PERFORM public.platform_studio_copy_opened();
    RAISE EXCEPTION 'FAIL anyone can say a copy was opened';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM public.platform_studio_copy_test_again();
    RAISE EXCEPTION 'FAIL anyone can start the copy test again';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    CREATE OR REPLACE FUNCTION private.platform_owner_only() RETURNS VOID LANGUAGE sql AS 'SELECT NULL::void';
    IF public.platform_studio_deletions() ->> 'copy_opened_at' IS NOT NULL THEN RAISE EXCEPTION 'FAIL the page says a copy was opened'; END IF;
    PERFORM public.platform_studio_copy_opened();
    IF private.studio_deletion_hold(photo) IS NOT NULL OR public.platform_studio_deletions() ->> 'copy_opened_at' IS NULL THEN RAISE EXCEPTION 'FAIL opening a copy was not recorded'; END IF;
    UPDATE platform_billing_settings SET studio_copy_opened_at = '2027-01-05';
    PERFORM public.platform_studio_copy_opened();
    IF (SELECT studio_copy_opened_at FROM platform_billing_settings WHERE id) <> '2027-01-05' THEN RAISE EXCEPTION 'FAIL a second press changed the day'; END IF;
    PERFORM public.platform_studio_copy_test_again();
    PERFORM public.platform_studio_copy_test_again();
    IF private.studio_deletion_hold(photo) IS DISTINCT FROM 'copy_not_opened' THEN RAISE EXCEPTION 'FAIL a new key does not hold the studios again'; END IF;
    IF (SELECT array_agg(action ORDER BY action) FROM audit_log WHERE action LIKE 'studio_copy_%') IS DISTINCT FROM ARRAY['studio_copy_opened', 'studio_copy_test_again'] THEN
      RAISE EXCEPTION 'FAIL the copy test is not logged once each';
    END IF;
    RAISE EXCEPTION 'undo';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'undo' THEN RAISE; END IF;
  END;
  -- The studio's own page: no closing day while its first email is late, then the moved day.
  BEGIN
    EXECUTE format('CREATE OR REPLACE FUNCTION private.my_admin_tenant() RETURNS UUID LANGUAGE sql AS %L', 'SELECT ' || quote_literal(photo) || '::uuid');
    IF public.my_studio_deletion() IS NOT NULL THEN RAISE EXCEPTION 'FAIL a closing day is shown before a copy was opened'; END IF;
    UPDATE platform_billing_settings SET studio_copy_opened_at = now();
    UPDATE studio_deletion_steps SET sent = '{}' WHERE tenant_id = photo;
    IF public.my_studio_deletion() IS NOT NULL THEN RAISE EXCEPTION 'FAIL a closing day in the past is shown'; END IF;
    UPDATE studio_deletion_steps SET sent = '{"email1":{}}', stopped_at = now() - interval '60 days' WHERE tenant_id = photo;
    IF (public.my_studio_deletion() ->> 'stopped_at')::timestamptz IS DISTINCT FROM now() - interval '60 days' THEN RAISE EXCEPTION 'FAIL the moved closing day is not shown'; END IF;
    RAISE EXCEPTION 'undo';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'undo' THEN RAISE; END IF;
  END;
  UPDATE platform_billing_settings SET studio_copy_opened_at = now();
  UPDATE studio_deletion_steps SET closed_at = now() WHERE tenant_id = photo;
  RAISE NOTICE 'ok  nothing closes or is deleted until a real copy was opened, recorded once by the platform owner';
  RAISE NOTICE 'ok  a studio closes only on its day, with its files delivered and the switch on, once';

  -- Not deleted within 48 hours of the closing email, nor without a checked copy.
  UPDATE studio_deletion_steps SET sent = sent || jsonb_build_object('email4', jsonb_build_object('delivered', true, 'at', now() - interval '47 hours')) WHERE tenant_id = photo;
  BEGIN PERFORM public.studio_deletion_purge(photo); RAISE EXCEPTION 'FAIL deleted within 48 hours'; EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  UPDATE studio_deletion_steps SET sent = sent || jsonb_build_object('email4', jsonb_build_object('delivered', true, 'at', now() - interval '49 hours')) WHERE tenant_id = photo;
  BEGIN PERFORM public.studio_deletion_purge(photo); RAISE EXCEPTION 'FAIL deleted without a copy'; EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  PERFORM private.studio_files_save(photo, 'closing', (SELECT stopped_at FROM studio_deletion_steps WHERE tenant_id = photo),
    'p/z.zip', 10, 'ab', '[]', 'pw', 'p/c.gpg', 'cd', true, now() + interval '30 days');
  UPDATE studio_files SET delivered = true WHERE tenant_id = photo;
  IF public.studio_files_password((SELECT id FROM studio_files WHERE tenant_id = photo)) <> 'pw' THEN RAISE EXCEPTION 'FAIL password'; END IF;
  RAISE NOTICE 'ok  not deleted within 48 hours of the closing email, nor without a checked copy';

  INSERT INTO tenant_custom_domains (tenant_id, hostname, cf_hostname_id) VALUES (photo, 'www.photo.example', 'cf-photo');
  -- Rows the delete guards would refuse go with the studio.
  INSERT INTO expense_categories (tenant_id, name) VALUES (photo, 'Rent') RETURNING id INTO v_cat;
  INSERT INTO expenses (id, tenant_id, category_id, description, pretax_amount_minor, total_amount_minor, expense_date, created_by)
  VALUES (gen_random_uuid(), photo, v_cat, 'Rent', 100, 100, current_date, 'b0000000-0000-4000-8000-00000000000e');
  INSERT INTO audit_log (tenant_id, action, entity_type, entity_id) VALUES (photo, 'test', 'tenant', photo);
  -- The security log names who did it: that login goes, the row stays.
  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id) VALUES (photo, 'b0000000-0000-4000-8000-00000000000e', 'test_actor', 'tenant', photo);
  -- A login this studio shares with another studio stays.
  INSERT INTO people (id, tenant_id, name, user_profile_id) VALUES (gen_random_uuid(), dance, 'Shared', 'b0000000-0000-4000-8000-00000000000b');
  BEGIN
    DELETE FROM expenses WHERE tenant_id = photo;
    RAISE EXCEPTION 'FAIL an expense was deleted outside a studio deletion';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF;
  END;

  FOR v_table IN SELECT private.studio_tables() LOOP
    EXECUTE format('SELECT count(*) FROM %I WHERE tenant_id = $1', v_table) INTO v_n USING dance;
    v_dance_before := v_dance_before || jsonb_build_object(v_table, v_n);
  END LOOP;

  r := public.studio_deletion_purge(photo);
  IF (r ->> 'rows')::int < 10 THEN RAISE EXCEPTION 'FAIL too few rows deleted: %', r; END IF;
  SELECT array_agg(t) INTO v_photo_tables FROM private.studio_tables() t
   WHERE (SELECT count(*) FROM (SELECT 1) x) > 0
     AND EXISTS (SELECT 1 WHERE (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I WHERE tenant_id = %L%s', t, photo, CASE WHEN t = 'user_profiles' THEN ' AND id <> ''b0000000-0000-4000-8000-00000000000b''' ELSE '' END), false, true, '')))[1]::text::int > 0);
  IF v_photo_tables IS NOT NULL THEN RAISE EXCEPTION 'FAIL rows left in %', v_photo_tables; END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id IN ('b0000000-0000-4000-8000-00000000000a','b0000000-0000-4000-8000-00000000000e')) THEN
    RAISE EXCEPTION 'FAIL the studio''s logins are left';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = 'b0000000-0000-4000-8000-00000000000d') THEN RAISE EXCEPTION 'FAIL another studio''s login went'; END IF;
  IF NOT EXISTS (SELECT 1 FROM user_profiles WHERE id = 'b0000000-0000-4000-8000-00000000000b') THEN RAISE EXCEPTION 'FAIL a shared login went'; END IF;
  IF NOT EXISTS (SELECT 1 FROM audit_log WHERE tenant_id = photo AND action = 'test_actor' AND actor_id IS NULL) THEN RAISE EXCEPTION 'FAIL the security log row with a login went'; END IF;
  FOR v_table IN SELECT private.studio_tables() LOOP
    EXECUTE format('SELECT count(*) FROM %I WHERE tenant_id = $1', v_table) INTO v_n USING dance;
    v_dance_after := v_dance_after || jsonb_build_object(v_table, v_n);
  END LOOP;
  IF v_dance_before <> v_dance_after THEN RAISE EXCEPTION 'FAIL another studio changed'; END IF;
  IF NOT EXISTS (SELECT 1 FROM audit_log WHERE tenant_id = photo AND action = 'test') THEN RAISE EXCEPTION 'FAIL security log went'; END IF;
  IF (SELECT card_token_enc FROM studio_subscriptions WHERE tenant_id = photo) IS NOT NULL THEN RAISE EXCEPTION 'FAIL card kept'; END IF;
  IF NOT EXISTS (SELECT 1 FROM studio_files WHERE tenant_id = photo) THEN RAISE EXCEPTION 'FAIL proof went'; END IF;
  IF EXISTS (SELECT 1 FROM tenants WHERE subdomain = 'photo') THEN RAISE EXCEPTION 'FAIL web address not freed'; END IF;
  IF (SELECT contact_email FROM tenants WHERE id = photo) <> 'deleted@deleted.invalid' OR (SELECT deleted_at FROM tenants WHERE id = photo) IS NULL THEN
    RAISE EXCEPTION 'FAIL tenants row not emptied';
  END IF;
  IF (SELECT subdomain FROM studio_deletions WHERE tenant_id = photo) <> 'photo' THEN RAISE EXCEPTION 'FAIL deletion log'; END IF;
  IF EXISTS (SELECT 1 FROM private.studio_purge_marks) THEN RAISE EXCEPTION 'FAIL purge mark left'; END IF;
  -- Twice: nothing more happens.
  -- Its own web address is removed at the provider after this; kept on the log so it can be tried again.
  IF r -> 'domains' <> '["cf-photo"]'::jsonb OR (SELECT custom_domain_ids FROM studio_deletions WHERE tenant_id = photo) <> ARRAY['cf-photo'] THEN
    RAISE EXCEPTION 'FAIL the web address to remove was not kept: %', r;
  END IF;
  BEGIN PERFORM public.studio_deletion_purge(photo); RAISE EXCEPTION 'FAIL deleted twice'; EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'FAIL%' THEN RAISE; END IF; END;
  IF EXISTS (SELECT 1 FROM public.studio_deletion_due() WHERE tenant_id = photo) THEN RAISE EXCEPTION 'FAIL a deleted studio is still listed'; END IF;
  RAISE NOTICE 'ok  a due studio is deleted completely, once; another studio, the billing, the security log and the proof stay';
END $$;

-- Bug returning-studio-one-period (31 Dec 2026): a closed studio whose card was declined comes back
-- only by paying. A new card alone doesn't bring it back, and a payment with no clear answer holds it.
\o /dev/null
SET session_replication_role = replica;
INSERT INTO tenants (id, name, subdomain, contact_email, skin, business_preset, signup_source, trial_ends_at, created_at) VALUES
 ('a0000000-0000-4000-8000-0000000009d9','Declined','declined1','c@x.test','generic','services','self_serve', now() - interval '220 days', now() - interval '230 days');
INSERT INTO studio_subscriptions (tenant_id, card_token_enc, card_last4, next_charge_on, paid_through, billing_interval, failed_attempts, last_failed_at) VALUES
 ('a0000000-0000-4000-8000-0000000009d9', '\x01', '4242', current_date - 130, current_date - 130, 'month', 3, now() - interval '123 days');
SET session_replication_role = origin;
\o

DO $$
DECLARE
  st UUID := 'a0000000-0000-4000-8000-0000000009d9';
  v_stopped TIMESTAMPTZ := (SELECT stopped_at FROM private.studio_stopped(st));
  v_state TEXT;
BEGIN
  PERFORM set_config('app.encryption_key', 'test-key-for-this-database', false);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', false);
  INSERT INTO studio_deletion_steps (tenant_id, stopped_at, closed_at, sent) VALUES (st, v_stopped, now() - interval '3 days',
    jsonb_build_object('email2', jsonb_build_object('delivered', true, 'at', now() - interval '10 days'),
                       'email4', jsonb_build_object('delivered', true, 'at', now() - interval '3 days')));

  PERFORM save_studio_card_token(st, 'tok', '1111', '12/30', NULL, NULL, NULL);
  IF (SELECT stopped_at FROM private.studio_stopped(st)) IS DISTINCT FROM v_stopped THEN RAISE EXCEPTION 'FAIL a new card alone brought a closed studio back'; END IF;
  -- Not tried yet: held until it is. Declined too: the 48 hours count as before.
  IF private.studio_deletion_hold(st) IS DISTINCT FROM 'payment_waiting' THEN RAISE EXCEPTION 'FAIL a new card not tried yet does not hold the studio'; END IF;
  UPDATE studio_subscriptions SET failed_attempts = 4, last_failed_at = card_saved_at + interval '1 second' WHERE tenant_id = st;
  IF private.studio_deletion_hold(st) IS NOT NULL THEN RAISE EXCEPTION 'FAIL held: %', private.studio_deletion_hold(st); END IF;

  -- Just started, then no answer, days later: held, never deleted. A clear "no" lets it go on.
  FOREACH v_state IN ARRAY ARRAY['started', 'crashed', 'no_answer', 'unclear_status', 'card_check'] LOOP
    IF v_state = 'card_check' THEN
      INSERT INTO platform_card_checks (tenant_id, amount_agorot, status) VALUES (st, 100, 'succeeded');
    ELSE
      INSERT INTO platform_payments (tenant_id, period_month, period_start, attempt, amount_agorot, billing_interval, status, error_code, created_at)
      VALUES (st, date_trunc('month', current_date - 130)::date, current_date - 130, 9, 22900, 'month', 'pending',
              CASE WHEN v_state NOT IN ('started', 'crashed') THEN v_state END, CASE WHEN v_state = 'started' THEN now() ELSE now() - interval '5 days' END);
    END IF;
    IF private.studio_deletion_hold(st) IS DISTINCT FROM 'payment_waiting' THEN RAISE EXCEPTION 'FAIL % does not hold the studio', v_state; END IF;
    BEGIN
      PERFORM public.studio_deletion_purge(st);
      RAISE EXCEPTION 'FAIL deleted while a payment was waiting (%)', v_state;
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM NOT LIKE 'this studio is held: payment_waiting%' THEN RAISE; END IF;
    END;
    -- The owner says nothing was paid: goes on, but never for a payment from the last 2 hours.
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', false);
    UPDATE studio_deletion_steps SET payment_checked_at = now() WHERE tenant_id = st;
    IF private.studio_deletion_hold(st) IS DISTINCT FROM (CASE WHEN v_state IN ('started', 'card_check') THEN 'payment_waiting' END) THEN
      RAISE EXCEPTION 'FAIL after "nothing was paid" (%): %', v_state, private.studio_deletion_hold(st);
    END IF;
    -- A payment started a minute before the owner checked had no result yet: still held hours later.
    IF v_state = 'crashed' THEN
      UPDATE platform_payments SET created_at = now() - interval '3 hours 1 minute' WHERE tenant_id = st;
      UPDATE studio_deletion_steps SET payment_checked_at = now() - interval '3 hours' WHERE tenant_id = st;
      IF private.studio_deletion_hold(st) IS DISTINCT FROM 'payment_waiting' THEN RAISE EXCEPTION 'FAIL a payment started just before the check was released later'; END IF;
    END IF;
    UPDATE studio_deletion_steps SET payment_checked_at = NULL WHERE tenant_id = st;
    DELETE FROM platform_payments WHERE tenant_id = st;
    DELETE FROM platform_card_checks WHERE tenant_id = st;
  END LOOP;
  IF private.studio_deletion_hold(st) IS NOT NULL THEN RAISE EXCEPTION 'FAIL still held with no payment waiting'; END IF;

  -- "Nothing was paid" is the platform owner's alone.
  UPDATE studio_deletion_steps SET payment_checked_at = NULL WHERE tenant_id = st;
  BEGIN
    PERFORM public.platform_studio_nothing_paid(st);
    RAISE EXCEPTION 'FAIL anyone can say nothing was paid';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    CREATE OR REPLACE FUNCTION private.platform_owner_only() RETURNS VOID LANGUAGE sql AS 'SELECT NULL::void';
    PERFORM public.platform_studio_nothing_paid(st);
    IF (SELECT payment_checked_at FROM studio_deletion_steps WHERE tenant_id = st) IS NULL
       OR NOT EXISTS (SELECT 1 FROM audit_log WHERE tenant_id = st AND action = 'studio_deletion_nothing_paid') THEN
      RAISE EXCEPTION 'FAIL "nothing was paid" was not saved and logged';
    END IF;
    RAISE EXCEPTION 'undo';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'undo' THEN RAISE; END IF;
  END;

  -- A payment that must be kept holds the studio, and even a forced deletion can't take it.
  INSERT INTO people (id, tenant_id, name) VALUES ('c0000000-0000-4000-8000-0000000009d9', st, 'Payer');
  INSERT INTO payments (tenant_id, person_id, pretax_amount_minor, total_amount_minor, legal_hold) VALUES (st, 'c0000000-0000-4000-8000-0000000009d9', 1000, 1000, true);
  IF private.studio_deletion_hold(st) IS DISTINCT FROM 'must_keep' THEN RAISE EXCEPTION 'FAIL a legal hold does not hold the studio'; END IF;
  INSERT INTO private.studio_purge_marks (tenant_id, txid) VALUES (st, txid_current());
  BEGIN
    DELETE FROM payments WHERE tenant_id = st;
    RAISE EXCEPTION 'FAIL a payment under a legal hold was deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  UPDATE payments SET legal_hold = false, retention_expires_at = now() + interval '1 year' WHERE tenant_id = st;
  IF private.studio_deletion_hold(st) IS DISTINCT FROM 'must_keep' THEN RAISE EXCEPTION 'FAIL a keeping time does not hold the studio'; END IF;
  BEGIN
    DELETE FROM payments WHERE tenant_id = st;
    RAISE EXCEPTION 'FAIL a payment inside its keeping time was deleted';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  UPDATE payments SET retention_expires_at = now() - interval '1 day' WHERE tenant_id = st;
  DELETE FROM payments WHERE tenant_id = st;
  DELETE FROM private.studio_purge_marks;

  -- The payment went through (settleSavedPlanCharge): back, and never deleted.
  UPDATE studio_subscriptions SET failed_attempts = 0, next_charge_on = current_date + 30, paid_through = current_date + 30 WHERE tenant_id = st;
  IF (SELECT stopped_at FROM private.studio_stopped(st)) IS NOT NULL OR private.studio_deletion_hold(st) IS DISTINCT FROM 'running_plan' THEN
    RAISE EXCEPTION 'FAIL paying did not bring the studio back';
  END IF;
  RAISE NOTICE 'ok  only a payment brings a closed studio back, and a payment waiting for an answer holds it';
END $$;

-- A deleted studio can't be charged, save a card or open a card check, whatever arrives late.
DO $$
DECLARE
  gone UUID := 'a0000000-0000-4000-8000-000000000001';
  q TEXT;
BEGIN
  PERFORM set_config('app.encryption_key', 'test-key-for-this-database', false);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', false);
  IF (SELECT deleted_at FROM tenants WHERE id = gone) IS NULL THEN RAISE EXCEPTION 'FAIL the test studio is not deleted'; END IF;
  INSERT INTO platform_setup_offers (tenant_id, kind, status, price_agorot)
  VALUES (gone, 'offer', 'accepted', 9900) ON CONFLICT DO NOTHING;
  IF NOT EXISTS (SELECT 1 FROM platform_setup_offers WHERE tenant_id = gone) THEN RAISE EXCEPTION 'FAIL no set-up offer to test with'; END IF;
  FOREACH q IN ARRAY ARRAY[
    'SELECT save_studio_card_token($1, ''tok'', ''1111'', ''12/30'', NULL, NULL, NULL)',
    'SELECT save_studio_card_token($1, ''tok'', ''1111'', ''12/30'', current_date + 30, ''month'', false)',
    'INSERT INTO platform_payments (tenant_id, period_month, attempt, amount_agorot, status) VALUES ($1, date_trunc(''month'', current_date)::date, 1, 22900, ''pending'')',
    'INSERT INTO platform_card_checks (tenant_id, amount_agorot, status) VALUES ($1, 100, ''pending'')',
    'INSERT INTO platform_setup_purchases (tenant_id, amount_agorot) VALUES ($1, 39000)',
    'UPDATE platform_setup_offers SET charge_status = ''pending'' WHERE tenant_id = $1'
  ] LOOP
    BEGIN
      EXECUTE q USING gone;
      RAISE EXCEPTION 'FAIL allowed for a deleted studio: %', q;
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM <> 'studio_deleted' THEN RAISE; END IF;
    END;
  END LOOP;
  IF (SELECT card_token_enc FROM studio_subscriptions WHERE tenant_id = gone) IS NOT NULL THEN RAISE EXCEPTION 'FAIL a card was saved'; END IF;
  RAISE NOTICE 'ok  a deleted studio can not be charged or save a card';
END $$;
