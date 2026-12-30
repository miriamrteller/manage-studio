-- The comment on a receipt (owner, 29 Dec 2026): saved on an imported payment as the studio types it,
-- by that studio's admin alone, until its receipt is made; on a recorded payment only by the server,
-- since payments are append-only. "Email me every receipt" is on for every studio.
CREATE TEMP TABLE rc AS SELECT
  gen_random_uuid() AS studio, gen_random_uuid() AS other_studio, gen_random_uuid() AS admin,
  gen_random_uuid() AS other_admin, gen_random_uuid() AS client_login,
  gen_random_uuid() AS person, gen_random_uuid() AS open_payment, gen_random_uuid() AS made_payment;
GRANT SELECT ON rc TO authenticated;

INSERT INTO tenants (id, name, subdomain, contact_email)
SELECT studio, 'Comment studio', 'rc-' || substr(md5(random()::text), 1, 8), 'rc@example.test' FROM rc
UNION ALL
SELECT other_studio, 'Other', 'rc-o-' || substr(md5(random()::text), 1, 8), 'rco@example.test' FROM rc;
INSERT INTO auth.users (id, email)
SELECT admin, 'rc-admin@example.test' FROM rc
UNION ALL SELECT other_admin, 'rc-other@example.test' FROM rc
UNION ALL SELECT client_login, 'rc-client@example.test' FROM rc;
INSERT INTO user_profiles (id, tenant_id, role, email)
SELECT admin, studio, ARRAY['tenant_admin'], 'rc-admin@example.test' FROM rc
UNION ALL SELECT other_admin, other_studio, ARRAY['tenant_admin'], 'rc-other@example.test' FROM rc
UNION ALL SELECT client_login, studio, ARRAY['student'], 'rc-client@example.test' FROM rc
ON CONFLICT (id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, role = EXCLUDED.role, email = EXCLUDED.email;
INSERT INTO people (id, tenant_id, name, email) SELECT person, studio, 'Orla Quill', 'rc-client@example.test' FROM rc;
INSERT INTO payments (id, tenant_id, person_id, provider, provider_payment_ref, payment_method, pretax_amount_minor, vat_amount_minor, vat_rate, total_amount_minor, currency, status, paid_at, external_document_id)
SELECT open_payment, studio, person, 'manual', 'rc-open', 'cash', 0, 0, 0, 1000, 'ILS', 'succeeded', now(), NULL FROM rc
UNION ALL SELECT made_payment, studio, person, 'manual', 'rc-made', 'cash', 0, 0, 0, 1000, 'ILS', 'succeeded', now(), 'DOC-1' FROM rc;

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
CREATE FUNCTION pg_temp.c() RETURNS text LANGUAGE sql AS $$
  SELECT receipt_comment FROM imported_income WHERE fingerprint = 'rc_rena';
$$;

DO $$
DECLARE
  v rc%ROWTYPE;
  v_row uuid;
  v_save text;
BEGIN
  SELECT * INTO v FROM rc;
  PERFORM pg_temp.act_as(v.admin);
  PERFORM import_finance_rows('rc.xlsx', 'Entries', 'rc1', '{}', jsonb_build_array(
    jsonb_build_object('kind', 'income', 'date', '2026-03-01', 'amount_minor', 1000, 'name', 'Rena Pemberly', 'fingerprint', 'rc_rena')));
  SELECT id INTO v_row FROM imported_income WHERE fingerprint = 'rc_rena';
  v_save := format('SELECT save_imported_income_comment(%L, ''late'')', v_row);

  -- Starts with no wording of its own; saved, tidied, changed, and emptied back to the start.
  IF pg_temp.c() IS NOT NULL THEN RAISE EXCEPTION 'FAIL: a row starts with a comment'; END IF;
  PERFORM save_imported_income_comment(v_row, E'  Family   photos \n in the park ');
  IF pg_temp.c() IS DISTINCT FROM 'Family photos in the park' THEN RAISE EXCEPTION 'FAIL: not saved: %', pg_temp.c(); END IF;
  PERFORM save_imported_income_comment(v_row, 'צילומי משפחה');
  IF pg_temp.c() IS DISTINCT FROM 'צילומי משפחה' THEN RAISE EXCEPTION 'FAIL: Hebrew not saved'; END IF;
  PERFORM save_imported_income_comment(v_row, repeat('x', 500));
  IF length(pg_temp.c()) <> 200 THEN RAISE EXCEPTION 'FAIL: longer than a receipt holds'; END IF;
  PERFORM save_imported_income_comment(v_row, '');
  IF pg_temp.c() IS NOT NULL THEN RAISE EXCEPTION 'FAIL: an emptied comment stays'; END IF;

  -- Another studio's admin, a client and nobody signed in: never.
  PERFORM pg_temp.act_as(v.other_admin);
  IF pg_temp.error_of(v_save) IS NULL THEN RAISE EXCEPTION 'FAIL: another studio changed it'; END IF;
  PERFORM pg_temp.act_as(v.client_login);
  IF pg_temp.error_of(v_save) IS DISTINCT FROM 'Forbidden' THEN RAISE EXCEPTION 'FAIL: a client changed it'; END IF;
  PERFORM pg_temp.act_as(NULL);
  IF pg_temp.error_of(v_save) IS NULL THEN RAISE EXCEPTION 'FAIL: nobody signed in'; END IF;
  IF has_function_privilege('anon', 'public.save_imported_income_comment(uuid, text)', 'EXECUTE') THEN RAISE EXCEPTION 'FAIL: anon can call it'; END IF;
END;
$$;

-- As the server: a recorded payment's comment can be saved, and an imported row's can't change once
-- its receipt is made.
SELECT set_config('request.jwt.claims', '', false);
DO $$
DECLARE
  v rc%ROWTYPE;
BEGIN
  SELECT * INTO v FROM rc;
  UPDATE payments SET document_comment = 'Family photos' WHERE id = v.open_payment;
  IF (SELECT document_comment FROM payments WHERE id = v.open_payment) IS DISTINCT FROM 'Family photos' THEN RAISE EXCEPTION 'FAIL: the server can''t save a payment''s comment'; END IF;
  IF pg_temp.error_of(format('UPDATE payments SET document_comment = repeat(''x'', 201) WHERE id = %L', v.open_payment)) IS NULL THEN RAISE EXCEPTION 'FAIL: a payment''s comment is longer than a receipt holds'; END IF;
  UPDATE imported_income SET payment_id = v.made_payment WHERE fingerprint = 'rc_rena';
END;
$$;
DO $$
DECLARE
  v rc%ROWTYPE;
  v_row uuid := (SELECT id FROM imported_income WHERE fingerprint = 'rc_rena');
BEGIN
  SELECT * INTO v FROM rc;
  PERFORM pg_temp.act_as(v.admin);
  IF pg_temp.error_of(format('SELECT save_imported_income_comment(%L, ''late'')', v_row)) IS NULL THEN RAISE EXCEPTION 'FAIL: changed after its receipt was made'; END IF;
  IF pg_temp.error_of(format('UPDATE payments SET document_comment = ''x'' WHERE id = %L', v.open_payment)) IS NULL THEN RAISE EXCEPTION 'FAIL: a signed-in person changed a payment'; END IF;

  -- "Email me every receipt": on for every studio, and the public can't read it.
  IF EXISTS (SELECT 1 FROM tenants WHERE email_every_receipt IS NOT TRUE) THEN RAISE EXCEPTION 'FAIL: not on for everyone'; END IF;
  IF NOT has_column_privilege('authenticated', 'public.tenants', 'email_every_receipt', 'SELECT') THEN RAISE EXCEPTION 'FAIL: the switch can''t be read'; END IF;
  IF has_column_privilege('anon', 'public.tenants', 'email_every_receipt', 'SELECT') THEN RAISE EXCEPTION 'FAIL: the public can read the switch'; END IF;
  RAISE NOTICE 'receipt-comment: OK';
END;
$$;

-- The language of receipts (29 Dec 2026): not chosen for anyone, a language of ours or nothing, and a
-- client's own is the studio's to choose. "Don't send to the client" on old payments: nobody chose yet,
-- the studio changes one or many of its own, and nobody else can.
SELECT set_config('request.jwt.claims', '', false), set_config('request.jwt.claim.sub', '', false);
DO $$
DECLARE
  v rc%ROWTYPE;
  v_ids uuid[];
  v_send text;
BEGIN
  SELECT * INTO v FROM rc;
  IF EXISTS (SELECT 1 FROM tenants WHERE receipt_language IS NOT NULL) OR EXISTS (SELECT 1 FROM people WHERE receipt_language IS NOT NULL) THEN RAISE EXCEPTION 'FAIL: a language was chosen for someone'; END IF;
  UPDATE tenants SET receipt_language = 'en' WHERE id = v.studio;
  IF pg_temp.error_of(format('UPDATE tenants SET receipt_language = ''xx'' WHERE id = %L', v.studio)) IS NULL THEN RAISE EXCEPTION 'FAIL: a language we don''t have (studio)'; END IF;
  IF pg_temp.error_of(format('UPDATE people SET receipt_language = ''xx'' WHERE id = %L', v.person)) IS NULL THEN RAISE EXCEPTION 'FAIL: a language we don''t have (client)'; END IF;
  IF NOT has_column_privilege('authenticated', 'public.tenants', 'receipt_language', 'SELECT') THEN RAISE EXCEPTION 'FAIL: the setting can''t be read'; END IF;
  IF has_column_privilege('anon', 'public.tenants', 'receipt_language', 'SELECT') THEN RAISE EXCEPTION 'FAIL: the public can read the setting'; END IF;

  PERFORM pg_temp.act_as(v.admin);
  UPDATE people SET receipt_language = 'en' WHERE id = v.person;
  IF (SELECT receipt_language FROM people WHERE id = v.person) IS DISTINCT FROM 'en' THEN RAISE EXCEPTION 'FAIL: the studio can''t choose for a client'; END IF;
  PERFORM pg_temp.act_as(v.client_login);
  UPDATE people SET receipt_language = 'he' WHERE id = v.person;
  IF (SELECT receipt_language FROM people WHERE id = v.person) IS DISTINCT FROM 'en' THEN RAISE EXCEPTION 'FAIL: a client changed the studio''s choice'; END IF;

  PERFORM pg_temp.act_as(v.admin);
  PERFORM import_finance_rows('rc2.xlsx', 'Entries', 'rc2', '{}', jsonb_build_array(
    jsonb_build_object('kind', 'income', 'date', '2026-03-02', 'amount_minor', 1000, 'name', 'Rena Pemberly', 'fingerprint', 'rc_two')));
  SELECT array_agg(id) INTO v_ids FROM imported_income WHERE tenant_id = v.studio;
  IF EXISTS (SELECT 1 FROM imported_income WHERE send_to_client IS NOT NULL) THEN RAISE EXCEPTION 'FAIL: an old payment starts with a choice'; END IF;
  IF save_imported_income_send(v_ids, true) <> 2 THEN RAISE EXCEPTION 'FAIL: not all counted'; END IF;
  IF EXISTS (SELECT 1 FROM imported_income WHERE id = ANY(v_ids) AND send_to_client IS NOT TRUE) THEN RAISE EXCEPTION 'FAIL: not saved on all'; END IF;
  IF save_imported_income_send(v_ids[1:1], false) <> 1 THEN RAISE EXCEPTION 'FAIL: more than one changed'; END IF;
  IF (SELECT count(*) FROM imported_income WHERE id = ANY(v_ids) AND send_to_client) <> 1 THEN RAISE EXCEPTION 'FAIL: not saved on one'; END IF;
  v_send := format('SELECT save_imported_income_send(%L::uuid[], true)', v_ids);
  PERFORM pg_temp.act_as(v.other_admin);
  IF save_imported_income_send(v_ids, true) <> 0 THEN RAISE EXCEPTION 'FAIL: another studio changed it'; END IF;
  PERFORM pg_temp.act_as(v.client_login);
  IF pg_temp.error_of(v_send) IS NULL THEN RAISE EXCEPTION 'FAIL: a client changed it'; END IF;
  PERFORM pg_temp.act_as(NULL);
  IF pg_temp.error_of(v_send) IS NULL THEN RAISE EXCEPTION 'FAIL: nobody signed in'; END IF;
  IF has_function_privilege('anon', 'public.save_imported_income_send(uuid[], boolean)', 'EXECUTE') THEN RAISE EXCEPTION 'FAIL: anon can call it'; END IF;
  RAISE NOTICE 'receipt language and sending: OK';
END;
$$;
