-- A client's address, phone and business number on their receipts (owner, 30 Dec 2026): saved by the
-- studio's admins only, a child's are the parent's, what OpalSwift already has fills in until the
-- studio says otherwise, and the number stays out of the log.
CREATE TEMP TABLE rd AS SELECT
  gen_random_uuid() AS studio, gen_random_uuid() AS other_studio, gen_random_uuid() AS admin,
  gen_random_uuid() AS other_admin, gen_random_uuid() AS client_login,
  gen_random_uuid() AS parent, gen_random_uuid() AS child, gen_random_uuid() AS solo,
  gen_random_uuid() AS dancer, gen_random_uuid() AS other_client, gen_random_uuid() AS family,
  gen_random_uuid() AS family_bill, gen_random_uuid() AS solo_bill;
GRANT SELECT ON rd TO authenticated;

INSERT INTO tenants (id, name, subdomain, contact_email)
SELECT studio, 'Details studio', 'rd-' || substr(md5(random()::text), 1, 8), 'rd@example.test' FROM rd
UNION ALL
SELECT other_studio, 'Other', 'rd-o-' || substr(md5(random()::text), 1, 8), 'rdo@example.test' FROM rd;
INSERT INTO auth.users (id, email)
SELECT admin, 'rd-admin@example.test' FROM rd
UNION ALL SELECT other_admin, 'rd-other@example.test' FROM rd
UNION ALL SELECT client_login, 'rd-solo@example.test' FROM rd;
INSERT INTO user_profiles (id, tenant_id, role, email)
SELECT admin, studio, ARRAY['tenant_admin'], 'rd-admin@example.test' FROM rd
UNION ALL SELECT other_admin, other_studio, ARRAY['tenant_admin'], 'rd-other@example.test' FROM rd
UNION ALL SELECT client_login, studio, ARRAY['student'], 'rd-solo@example.test' FROM rd
ON CONFLICT (id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, role = EXCLUDED.role, email = EXCLUDED.email;

INSERT INTO people (id, tenant_id, name, email, emergency_contact_name, emergency_contact_phone)
SELECT parent, studio, 'Rena Pemberly', 'rd-parent@example.test', NULL, '050-555-0101' FROM rd
UNION ALL SELECT child, studio, 'Tal Pemberly', NULL, 'Aunt Orla', '050-555-0102' FROM rd
UNION ALL SELECT solo, studio, 'Orla Quill', 'rd-solo@example.test', NULL, NULL FROM rd
UNION ALL SELECT dancer, studio, 'Noa Thornby', 'rd-dancer@example.test', 'Someone Else', '050-555-0104' FROM rd
UNION ALL SELECT other_client, other_studio, 'Elsewhere', 'rd-else@example.test', NULL, NULL FROM rd;
UPDATE people SET user_profile_id = (SELECT client_login FROM rd) WHERE id = (SELECT solo FROM rd);
INSERT INTO accounts (id, tenant_id, name, person_id) SELECT family, studio, 'Pemberly', parent FROM rd;
UPDATE people SET account_id = (SELECT family FROM rd) WHERE id IN (SELECT parent FROM rd UNION SELECT child FROM rd);
INSERT INTO contact_preferences (tenant_id, person_id, whatsapp_number) SELECT studio, solo, '+972505550103' FROM rd;
INSERT INTO billing_accounts (id, tenant_id, account_id, person_id, business_tax_id)
SELECT family_bill, studio, family, parent, '000000018' FROM rd
UNION ALL SELECT solo_bill, studio, NULL::uuid, solo, NULL FROM rd;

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

DO $$
DECLARE
  v rd%ROWTYPE;
  j jsonb;
BEGIN
  SELECT * INTO v FROM rd;
  PERFORM pg_temp.act_as(v.admin);

  -- What OpalSwift already has, before anything is filled in.
  j := get_client_receipt_details(v.child);
  IF j->>'person_id' IS DISTINCT FROM v.parent::text THEN RAISE EXCEPTION 'FAIL a child''s receipt is the parent''s: %', j; END IF;
  IF j->>'phone' IS DISTINCT FROM '050-555-0101' OR j->>'tax_number' IS DISTINCT FROM '000000018' OR j->>'address' IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL the parent''s saved details: %', j;
  END IF;
  IF get_client_receipt_details(v.solo)->>'phone' IS DISTINCT FROM '+972505550103' THEN RAISE EXCEPTION 'FAIL the client''s own phone'; END IF;
  IF get_client_receipt_details(v.dancer)->>'phone' IS NOT NULL THEN RAISE EXCEPTION 'FAIL someone else''s phone went on a receipt'; END IF;

  -- Each saves on its own, tidied, and a second press changes nothing.
  IF save_client_receipt_detail(v.solo, 'address', E'  1 Example   Street,\n Haifa ') <> '{"ok": true}' THEN RAISE EXCEPTION 'FAIL address'; END IF;
  PERFORM save_client_receipt_detail(v.solo, 'tax_number', '18');
  IF save_client_receipt_detail(v.solo, 'tax_number', '00000-0018') <> '{"ok": true}' THEN RAISE EXCEPTION 'FAIL number'; END IF;
  PERFORM save_client_receipt_detail(v.solo, 'phone', '050-555-0199');
  j := get_client_receipt_details(v.solo);
  IF j->>'name' IS DISTINCT FROM 'Orla Quill' OR j - 'person_id' - 'name' <> '{"address": "1 Example Street, Haifa", "phone": "050-555-0199", "tax_number": "000000018"}' THEN
    RAISE EXCEPTION 'FAIL saved details: %', j;
  END IF;
  -- The same number under Finance > Accounts, both ways round.
  -- An account without one stays without.
  IF (SELECT business_tax_id FROM billing_accounts WHERE id = v.solo_bill) IS NOT NULL THEN RAISE EXCEPTION 'FAIL copied to an account that had none'; END IF;
  UPDATE billing_accounts SET business_tax_id = '123456782' WHERE id = v.solo_bill;
  IF get_client_receipt_details(v.solo)->>'tax_number' IS DISTINCT FROM '123456782' THEN RAISE EXCEPTION 'FAIL changed under Accounts'; END IF;
  PERFORM save_client_receipt_detail(v.solo, 'tax_number', '000000018');
  IF (SELECT business_tax_id FROM billing_accounts WHERE id = v.solo_bill) IS DISTINCT FROM '000000018' THEN RAISE EXCEPTION 'FAIL an older number under Accounts'; END IF;
  UPDATE billing_accounts SET business_tax_id = NULL WHERE id = v.solo_bill;
  IF get_client_receipt_details(v.solo)->>'tax_number' IS NOT NULL THEN RAISE EXCEPTION 'FAIL an emptied number came back'; END IF;

  -- A child's page saves the parent's. Emptied is left off, and what was there before doesn't come back.
  PERFORM save_client_receipt_detail(v.child, 'phone', '');
  PERFORM save_client_receipt_detail(v.child, 'tax_number', '');
  j := get_client_receipt_details(v.parent);
  IF j->>'phone' IS NOT NULL OR j->>'tax_number' IS NOT NULL THEN RAISE EXCEPTION 'FAIL emptied details: %', j; END IF;
  IF (SELECT business_tax_id FROM billing_accounts WHERE id = v.family_bill) IS NOT NULL THEN RAISE EXCEPTION 'FAIL emptied number stays under Accounts'; END IF;
  IF EXISTS (SELECT 1 FROM client_receipt_details WHERE person_id = v.child) THEN RAISE EXCEPTION 'FAIL kept on the child'; END IF;

  -- What can't be right is refused, and what was saved stays.
  IF save_client_receipt_detail(v.solo, 'tax_number', '123456789')->>'reason' IS DISTINCT FROM 'not_a_number' THEN RAISE EXCEPTION 'FAIL wrong number'; END IF;
  IF save_client_receipt_detail(v.solo, 'phone', 'call me')->>'reason' IS DISTINCT FROM 'not_a_phone' THEN RAISE EXCEPTION 'FAIL wrong phone'; END IF;
  IF save_client_receipt_detail(v.solo, 'address', repeat('a', 201))->>'reason' IS DISTINCT FROM 'too_long' THEN RAISE EXCEPTION 'FAIL long address'; END IF;
  IF pg_temp.error_of(format('SELECT save_client_receipt_detail(%L, %L, %L)', v.solo, 'name', 'x')) IS NULL THEN RAISE EXCEPTION 'FAIL unknown detail'; END IF;
  IF get_client_receipt_details(v.solo)->>'address' IS DISTINCT FROM '1 Example Street, Haifa' THEN RAISE EXCEPTION 'FAIL lost what was saved'; END IF;

  -- The log says which one, never what it says.
  IF NOT EXISTS (SELECT 1 FROM audit_log WHERE entity_id = v.solo AND after_state->>'receipt_detail' = 'tax_number') THEN RAISE EXCEPTION 'FAIL no log'; END IF;
  IF EXISTS (SELECT 1 FROM audit_log WHERE tenant_id = v.studio AND (after_state::text ~ '000000018|0199|Example Street' OR before_state::text ~ '000000018|0199|Example Street')) THEN
    RAISE EXCEPTION 'FAIL a detail is in the log';
  END IF;

  -- Another studio's client, a client, and nobody.
  IF pg_temp.error_of(format('SELECT get_client_receipt_details(%L)', v.other_client)) IS NULL
     OR pg_temp.error_of(format('SELECT save_client_receipt_detail(%L, %L, %L)', v.other_client, 'address', 'x')) IS NULL THEN
    RAISE EXCEPTION 'FAIL another studio''s client';
  END IF;
  PERFORM pg_temp.act_as(v.client_login);
  IF pg_temp.error_of(format('SELECT get_client_receipt_details(%L)', v.solo)) IS NULL
     OR pg_temp.error_of(format('SELECT save_client_receipt_detail(%L, %L, %L)', v.solo, 'address', 'x')) IS NULL THEN
    RAISE EXCEPTION 'FAIL a client used the studio''s functions';
  END IF;
END $$;

-- Straight from the table: the studio's admin reads, a client and another studio don't, nobody writes.
SET ROLE authenticated;
DO $$
DECLARE
  v rd%ROWTYPE;
BEGIN
  SELECT * INTO v FROM rd;
  PERFORM pg_temp.act_as(v.admin);
  IF (SELECT count(*) FROM client_receipt_details) <> 2 THEN RAISE EXCEPTION 'FAIL admin read'; END IF;
  IF pg_temp.error_of(format('UPDATE client_receipt_details SET address = %L', 'x')) IS NULL THEN RAISE EXCEPTION 'FAIL direct write'; END IF;
  IF pg_temp.error_of(format('SELECT receipt_details_of(%L, %L)', v.studio, v.solo)) IS NULL THEN RAISE EXCEPTION 'FAIL the server''s function is open'; END IF;
  PERFORM pg_temp.act_as(v.client_login);
  IF EXISTS (SELECT 1 FROM client_receipt_details) THEN RAISE EXCEPTION 'FAIL a client reads them'; END IF;
  PERFORM pg_temp.act_as(v.other_admin);
  IF EXISTS (SELECT 1 FROM client_receipt_details) THEN RAISE EXCEPTION 'FAIL another studio reads them'; END IF;
END $$;
RESET ROLE;

-- Deleting a client takes them away.
DO $$
DECLARE
  v rd%ROWTYPE;
BEGIN
  SELECT * INTO v FROM rd;
  DELETE FROM billing_accounts WHERE id = v.solo_bill;
  DELETE FROM contact_preferences WHERE person_id = v.solo;
  DELETE FROM people WHERE id = v.solo;
  IF EXISTS (SELECT 1 FROM client_receipt_details WHERE person_id = v.solo) THEN RAISE EXCEPTION 'FAIL left behind'; END IF;
  RAISE NOTICE 'client receipt details: all checks passed';
END $$;
