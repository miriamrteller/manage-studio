-- Receipts and emails (owner, 29 Dec 2026): an email typed on an imported payment is saved at once and
-- never sent to; a ticked client gets nothing about receipts and can't sign in; the tick is the
-- studio's alone.
CREATE TEMP TABLE nr AS SELECT
  gen_random_uuid() AS studio, gen_random_uuid() AS other_studio, gen_random_uuid() AS admin,
  gen_random_uuid() AS other_admin, gen_random_uuid() AS client_login,
  gen_random_uuid() AS linked, gen_random_uuid() AS taken, gen_random_uuid() AS other_client;
GRANT SELECT ON nr TO authenticated;

INSERT INTO tenants (id, name, subdomain, contact_email)
SELECT studio, 'No receipts studio', 'nr-' || substr(md5(random()::text), 1, 8), 'nr@example.test' FROM nr
UNION ALL
SELECT other_studio, 'Other', 'nr-o-' || substr(md5(random()::text), 1, 8), 'nro@example.test' FROM nr;
INSERT INTO auth.users (id, email)
SELECT admin, 'nr-admin@example.test' FROM nr
UNION ALL SELECT other_admin, 'nr-other@example.test' FROM nr
UNION ALL SELECT client_login, 'nr-linked@example.test' FROM nr;
INSERT INTO user_profiles (id, tenant_id, role, email)
SELECT admin, studio, ARRAY['tenant_admin'], 'nr-admin@example.test' FROM nr
UNION ALL SELECT other_admin, other_studio, ARRAY['tenant_admin'], 'nr-other@example.test' FROM nr
UNION ALL SELECT client_login, studio, ARRAY['student'], 'nr-linked@example.test' FROM nr
ON CONFLICT (id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, role = EXCLUDED.role, email = EXCLUDED.email;

INSERT INTO people (id, tenant_id, name, email)
SELECT linked, studio, 'Orla Quill', 'nr-linked@example.test' FROM nr
UNION ALL SELECT taken, studio, 'Noa Barak', 'noa@example.test' FROM nr
UNION ALL SELECT other_client, other_studio, 'Elsewhere', 'elsewhere@example.test' FROM nr;
UPDATE people SET user_profile_id = (SELECT client_login FROM nr) WHERE id = (SELECT linked FROM nr);

CREATE FUNCTION pg_temp.act_as(p_user uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, false);
  SELECT set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), false);
$$;
CREATE FUNCTION pg_temp.error_of(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RETURN SQLERRM;
END;
$$;
CREATE FUNCTION pg_temp.r(p_fp text) RETURNS imported_income LANGUAGE sql AS $$
  SELECT x FROM imported_income x WHERE fingerprint = p_fp;
$$;

DO $$
DECLARE
  v nr%ROWTYPE;
  j jsonb;
BEGIN
  SELECT * INTO v FROM nr;
  PERFORM pg_temp.act_as(v.admin);

  PERFORM import_finance_rows('nr.xlsx', 'Entries', 'nr1', '{}', jsonb_build_array(
    jsonb_build_object('kind', 'income', 'date', '2026-03-01', 'amount_minor', 1000, 'name', 'Rena Pemberly', 'fingerprint', 'nr_rena1'),
    jsonb_build_object('kind', 'income', 'date', '2026-03-02', 'amount_minor', 1000, 'name', 'Rena  PEMBERLY', 'fingerprint', 'nr_rena2'),
    jsonb_build_object('kind', 'income', 'date', '2026-03-03', 'amount_minor', 1000, 'name', 'Tal Thornby', 'fingerprint', 'nr_tal'),
    jsonb_build_object('kind', 'income', 'date', '2026-03-04', 'amount_minor', 1000, 'name', 'Orla Quill', 'fingerprint', 'nr_orla')
  ));
  IF (pg_temp.r('nr_orla')).person_id IS DISTINCT FROM v.linked THEN RAISE EXCEPTION 'FAIL setup: same name did not link'; END IF;

  -- 1. An email for a payer with no client is kept, on all their payments, and nobody is made or emailed.
  j := save_imported_income_email((pg_temp.r('nr_rena1')).id, '  Rena@Example.test ');
  IF j IS DISTINCT FROM '{"ok": true, "rows": 2}'::jsonb THEN RAISE EXCEPTION 'FAIL save answer %', j; END IF;
  IF (pg_temp.r('nr_rena1')).payer_email <> 'rena@example.test' OR (pg_temp.r('nr_rena2')).payer_email <> 'rena@example.test' THEN
    RAISE EXCEPTION 'FAIL the email was not kept on both payments';
  END IF;
  IF (SELECT count(*) FROM people WHERE tenant_id = v.studio) <> 2 THEN RAISE EXCEPTION 'FAIL saving made a client'; END IF;
  IF EXISTS (SELECT 1 FROM payments WHERE tenant_id = v.studio) THEN RAISE EXCEPTION 'FAIL saving made a payment'; END IF;

  -- 2. Half an email is refused, and the saved one stays.
  j := save_imported_income_email((pg_temp.r('nr_rena1')).id, 'rena@exa');
  IF j->>'reason' <> 'not_an_email' OR (pg_temp.r('nr_rena1')).payer_email <> 'rena@example.test' THEN RAISE EXCEPTION 'FAIL half an email %', j; END IF;

  -- 3. An email another client has: not saved, and it says whose it is.
  j := save_imported_income_email((pg_temp.r('nr_tal')).id, 'NOA@example.test');
  IF j IS DISTINCT FROM '{"ok": false, "reason": "in_use", "name": "Noa Barak"}'::jsonb THEN RAISE EXCEPTION 'FAIL in use %', j; END IF;
  IF (pg_temp.r('nr_tal')).payer_email IS NOT NULL OR (pg_temp.r('nr_tal')).person_id IS NOT NULL THEN RAISE EXCEPTION 'FAIL a taken email was used'; END IF;

  -- 4. For a payment joined to a client the email is the client's own.
  j := save_imported_income_email((pg_temp.r('nr_orla')).id, 'lin@example.test');
  IF (j->>'ok')::boolean IS NOT TRUE OR (SELECT email FROM people WHERE id = v.linked) <> 'lin@example.test' THEN RAISE EXCEPTION 'FAIL client email %', j; END IF;
  j := save_imported_income_email((pg_temp.r('nr_orla')).id, 'noa@example.test');
  IF j->>'reason' <> 'in_use' OR (SELECT email FROM people WHERE id = v.linked) <> 'lin@example.test' THEN RAISE EXCEPTION 'FAIL client email taken %', j; END IF;
  j := save_imported_income_email((pg_temp.r('nr_orla')).id, 'nr-linked@example.test');

  -- 5. How it was paid is kept; the sheet's own words don't change; nonsense is refused.
  PERFORM save_imported_income_method((pg_temp.r('nr_tal')).id, 'bit');
  IF (pg_temp.r('nr_tal')).studio_method <> 'bit' OR (pg_temp.r('nr_tal')).payment_method IS NOT NULL THEN RAISE EXCEPTION 'FAIL method'; END IF;
  IF pg_temp.error_of(format('SELECT save_imported_income_method(%L, ''shells'')', (pg_temp.r('nr_tal')).id)) IS NULL THEN RAISE EXCEPTION 'FAIL unknown method kept'; END IF;

  -- 6. The tick on a payer with no client covers all their payments, and goes to the client they become.
  PERFORM set_client_no_receipts(true, p_income_id => (pg_temp.r('nr_rena1')).id);
  IF NOT (pg_temp.r('nr_rena2')).no_receipts_or_sign_in THEN RAISE EXCEPTION 'FAIL tick missed the other payment'; END IF;
  IF (pg_temp.r('nr_tal')).no_receipts_or_sign_in THEN RAISE EXCEPTION 'FAIL tick reached another payer'; END IF;
  PERFORM import_finance_rows('nr2.xlsx', 'Entries', 'nr2', '{}', jsonb_build_array(
    jsonb_build_object('kind', 'income', 'date', '2026-04-01', 'amount_minor', 1000, 'name', 'Rena Pemberly', 'fingerprint', 'nr_rena3'),
    jsonb_build_object('kind', 'income', 'date', '2026-04-01', 'amount_minor', 1000, 'name', 'Someone New', 'fingerprint', 'nr_new')
  ));
  IF NOT (pg_temp.r('nr_rena3')).no_receipts_or_sign_in THEN RAISE EXCEPTION 'FAIL a later sheet lost the tick'; END IF;
  IF (pg_temp.r('nr_new')).no_receipts_or_sign_in THEN RAISE EXCEPTION 'FAIL a new payer got a tick'; END IF;
  INSERT INTO people (tenant_id, name, email) VALUES (v.studio, 'Rena Pemberly', 'rena@example.test');
  IF NOT (SELECT no_receipts_or_sign_in FROM people WHERE tenant_id = v.studio AND name = 'Rena Pemberly') THEN
    RAISE EXCEPTION 'FAIL the tick did not go to the client';
  END IF;

  -- 7. Unticked on the client, their payments follow.
  PERFORM set_client_no_receipts(false, p_person_id => (pg_temp.r('nr_rena1')).person_id);
  IF (pg_temp.r('nr_rena1')).no_receipts_or_sign_in OR (pg_temp.r('nr_rena3')).no_receipts_or_sign_in THEN RAISE EXCEPTION 'FAIL payments kept an old tick'; END IF;

  -- 8. Ticked from a payment joined to a client: the client is ticked; sign-in is off for them only.
  PERFORM set_client_no_receipts(true, p_income_id => (pg_temp.r('nr_orla')).id);
  IF NOT (SELECT no_receipts_or_sign_in FROM people WHERE id = v.linked) THEN RAISE EXCEPTION 'FAIL client not ticked'; END IF;
  IF (SELECT sign_in_off FROM get_my_profile()) THEN RAISE EXCEPTION 'FAIL the studio is locked out'; END IF;
  PERFORM pg_temp.act_as(v.client_login);
  IF NOT (SELECT sign_in_off FROM get_my_profile()) THEN RAISE EXCEPTION 'FAIL a ticked client can still sign in'; END IF;

  -- 9. A client can't use any of it.
  IF pg_temp.error_of(format('SELECT set_client_no_receipts(false, p_person_id => %L)', v.linked)) IS NULL THEN RAISE EXCEPTION 'FAIL client unticked themselves'; END IF;
  IF pg_temp.error_of(format('SELECT save_imported_income_email(%L, ''x@example.test'')', (pg_temp.r('nr_tal')).id)) IS NULL THEN RAISE EXCEPTION 'FAIL client saved an email'; END IF;

  -- 10. Another studio reaches nothing here.
  PERFORM pg_temp.act_as(v.other_admin);
  IF pg_temp.error_of(format('SELECT save_imported_income_email(%L, ''x@example.test'')', (pg_temp.r('nr_tal')).id)) IS NULL THEN RAISE EXCEPTION 'FAIL another studio saved an email'; END IF;
  IF pg_temp.error_of(format('SELECT save_imported_income_method(%L, ''cash'')', (pg_temp.r('nr_tal')).id)) IS NULL THEN RAISE EXCEPTION 'FAIL another studio saved a method'; END IF;
  IF pg_temp.error_of(format('SELECT set_client_no_receipts(false, p_person_id => %L)', v.linked)) IS NULL THEN RAISE EXCEPTION 'FAIL another studio unticked'; END IF;
  IF pg_temp.error_of(format('SELECT set_client_no_receipts(false, p_income_id => %L)', (pg_temp.r('nr_orla')).id)) IS NULL THEN RAISE EXCEPTION 'FAIL another studio unticked a row'; END IF;

  -- An email clears when the studio empties it.
  PERFORM pg_temp.act_as(v.admin);
  PERFORM save_imported_income_email((pg_temp.r('nr_new')).id, 'new@example.test');
  PERFORM save_imported_income_email((pg_temp.r('nr_new')).id, '');
  IF (pg_temp.r('nr_new')).payer_email IS NOT NULL THEN RAISE EXCEPTION 'FAIL email not cleared'; END IF;
END;
$$;

-- 11. Through the app's own access (RLS): a client saving their details keeps the studio's tick,
--     and the studio's admin can change it on the client.
SELECT pg_temp.act_as((SELECT client_login FROM nr));
SET ROLE authenticated;
UPDATE people SET no_receipts_or_sign_in = false, name = 'Orla Q' WHERE id = (SELECT linked FROM nr);
RESET ROLE;
DO $$
BEGIN
  IF NOT (SELECT no_receipts_or_sign_in FROM people WHERE id = (SELECT linked FROM nr)) THEN RAISE EXCEPTION 'FAIL a client unticked themselves'; END IF;
  IF (SELECT name FROM people WHERE id = (SELECT linked FROM nr)) <> 'Orla Q' THEN RAISE EXCEPTION 'FAIL the client could not save their own details'; END IF;
END;
$$;
SELECT pg_temp.act_as((SELECT admin FROM nr));
SET ROLE authenticated;
UPDATE people SET no_receipts_or_sign_in = false WHERE id = (SELECT linked FROM nr);
RESET ROLE;
DO $$
BEGIN
  IF (SELECT no_receipts_or_sign_in FROM people WHERE id = (SELECT linked FROM nr)) THEN RAISE EXCEPTION 'FAIL the studio could not untick'; END IF;
  RAISE NOTICE 'client emails and the no receipts tick: all checks passed';
END;
$$;
