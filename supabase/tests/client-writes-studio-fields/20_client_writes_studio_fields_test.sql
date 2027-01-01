-- Fixture: client-portal seed. Studio …01: Alice (client …0a, person c…0a, family d…0a with Ari c…0c),
-- Bob (client …0b, person c…0b, family d…0b), admin …0e. Offering e…01.
GRANT INSERT, UPDATE ON public.engagements, public.people TO authenticated, service_role;  -- as hosted projects have it

-- Billing accounts and signed forms: Alice's family's own, and Bob's.
SET session_replication_role = replica;
INSERT INTO billing_accounts (id, tenant_id, account_id) VALUES
 ('1a000000-0000-4000-8000-00000000000a','a0000000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-00000000000a'),
 ('1a000000-0000-4000-8000-00000000000b','a0000000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-00000000000b');
INSERT INTO waiver_evidence (id, tenant_id, person_id, consent_template_id, consent_version, consent_version_hash,
  wording_snapshot, pdf_storage_path, pdf_sha256, record_hmac, signed_by_name, idempotency_key)
SELECT v.id, 'a0000000-0000-4000-8000-000000000001', v.person_id, gen_random_uuid(), 1, 'h', 'w', 'p', 's', 'r', 'n', v.id::text
FROM (VALUES ('2a000000-0000-4000-8000-00000000000a'::uuid, 'c0000000-0000-4000-8000-00000000000a'::uuid),
             ('2a000000-0000-4000-8000-00000000000b'::uuid, 'c0000000-0000-4000-8000-00000000000b'::uuid)) v(id, person_id);
INSERT INTO offerings (id, tenant_id, name, offering_type, duration_mins)
SELECT ('e1000000-0000-4000-8000-00000000000' || n)::uuid, 'a0000000-0000-4000-8000-000000000001', 'Shoot ' || n, 'appointment', 60
FROM generate_series(1, 6) n;
SET session_replication_role = origin;

-- The app's own database function, run by a client: it decides these values itself, so they stay.
CREATE FUNCTION public.test_app_books(p_id uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO engagements (id, tenant_id, person_id, offering_id, status, booked_starts_at, booked_ends_at, own_monthly_minor)
  VALUES (p_id, 'a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-00000000000a',
          'e0000000-0000-4000-8000-000000000001', 'pending_payment', now() + interval '50 days', now() + interval '50 days 1 hour', 5000);
$$;
GRANT EXECUTE ON FUNCTION public.test_app_books(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION pg_temp.as_user(p_who uuid, p_role text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', p_role, 'sub', p_who)::text, true);
  PERFORM set_config('request.jwt.claim.sub', COALESCE(p_who::text, ''), true);
  EXECUTE format('SET LOCAL ROLE %I', p_role);
END $$;

-- A client's enrolment with every studio-only value filled in, as a crafted API call would send it.
CREATE OR REPLACE FUNCTION pg_temp.add_enrolment(p_who uuid, p_role text, p_id uuid, p_person uuid, p_billing uuid, p_waiver uuid)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.as_user(p_who, p_role);
  INSERT INTO engagements (id, tenant_id, person_id, offering_id, status, billing_account_id, waiver_evidence_id,
    own_monthly_minor, own_upfront_minor, own_price_note, term_price, pay_plan, payment_received_at, billing_status,
    booked_starts_at, booked_ends_at, age_override_at, payment_dunning_attempt_count, booking_answer)
  VALUES (p_id, 'a0000000-0000-4000-8000-000000000001', p_person, ('e1000000-0000-4000-8000-00000000000' || right(p_id::text, 1))::uuid,
    'pending_payment', p_billing, p_waiver, 100, 100, 'mine', '{"monthly_minor":1}', 'upfront', now(), 'current',
    now() + interval '60 days', now() + interval '60 days 1 hour', now(), 9, '{"answer":"x"}');
  RESET ROLE;
END $$;

DO $$
DECLARE
  alice uuid := 'b0000000-0000-4000-8000-00000000000a';
  admin uuid := 'b0000000-0000-4000-8000-00000000000e';
  e record;
  changed int;
BEGIN
  -- Normal way: Alice's own enrolment, with her family's billing account and her signed form, is saved.
  PERFORM pg_temp.add_enrolment(alice, 'authenticated', '30000000-0000-4000-8000-000000000001',
    'c0000000-0000-4000-8000-00000000000a', '1a000000-0000-4000-8000-00000000000a', '2a000000-0000-4000-8000-00000000000a');
  SELECT * INTO e FROM engagements WHERE id = '30000000-0000-4000-8000-000000000001';
  IF e.id IS NULL THEN RAISE EXCEPTION 'FAIL a client''s own enrolment was not saved'; END IF;
  IF e.billing_account_id IS DISTINCT FROM '1a000000-0000-4000-8000-00000000000a' OR e.waiver_evidence_id IS DISTINCT FROM '2a000000-0000-4000-8000-00000000000a'
     OR e.booking_answer IS DISTINCT FROM '{"answer":"x"}'::jsonb OR e.status <> 'pending_payment' THEN
    RAISE EXCEPTION 'FAIL the client''s own links or answer were lost: %', row_to_json(e);
  END IF;
  RAISE NOTICE 'ok  a client''s own enrolment is saved with their own billing account, signed form and answer';

  -- Refusal, quietly: every studio-only value is dropped, not refused.
  IF e.own_monthly_minor IS NOT NULL OR e.own_upfront_minor IS NOT NULL OR e.own_price_note IS NOT NULL OR e.term_price IS NOT NULL
     OR e.pay_plan IS NOT NULL OR e.payment_received_at IS NOT NULL OR e.billing_status IS NOT NULL
     OR e.booked_starts_at IS NOT NULL OR e.booked_ends_at IS NOT NULL OR e.age_override_at IS NOT NULL
     OR e.payment_dunning_attempt_count <> 0 THEN
    RAISE EXCEPTION 'FAIL a client set a studio-only value: %', row_to_json(e);
  END IF;
  RAISE NOTICE 'ok  own prices, plan, payment state, time and age decision a client sends are dropped';

  -- Someone else's billing account or signed form: dropped, the enrolment is still saved.
  PERFORM pg_temp.add_enrolment(alice, 'authenticated', '30000000-0000-4000-8000-000000000002',
    'c0000000-0000-4000-8000-00000000000a', '1a000000-0000-4000-8000-00000000000b', '2a000000-0000-4000-8000-00000000000b');
  SELECT * INTO e FROM engagements WHERE id = '30000000-0000-4000-8000-000000000002';
  IF e.id IS NULL OR e.billing_account_id IS NOT NULL OR e.waiver_evidence_id IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL another family''s billing account or signed form was linked: %', row_to_json(e);
  END IF;
  RAISE NOTICE 'ok  another family''s billing account and signed form are dropped, the enrolment is kept';

  -- Second press: the same crafted call again gives the same cleaned row.
  PERFORM pg_temp.add_enrolment(alice, 'authenticated', '30000000-0000-4000-8000-000000000003',
    'c0000000-0000-4000-8000-00000000000a', NULL, NULL);
  SELECT * INTO e FROM engagements WHERE id = '30000000-0000-4000-8000-000000000003';
  IF e.id IS NULL OR e.own_monthly_minor IS NOT NULL OR e.booked_starts_at IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL a second crafted enrolment kept a studio-only value: %', row_to_json(e);
  END IF;
  RAISE NOTICE 'ok  a second press is cleaned the same way';

  -- A client can't change an enrolment afterwards (class, price, status): no rule lets them.
  PERFORM pg_temp.as_user(alice, 'authenticated');
  UPDATE engagements SET own_monthly_minor = 1, status = 'active', offering_id = 'e0000000-0000-4000-8000-000000000001'
  WHERE id = '30000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS changed = ROW_COUNT;
  RESET ROLE;
  IF changed <> 0 THEN RAISE EXCEPTION 'FAIL a client changed their enrolment after adding it'; END IF;
  RAISE NOTICE 'ok  a client can''t change an enrolment after adding it';

  -- The studio's admin still sets a client's own price and the rest.
  PERFORM pg_temp.add_enrolment(admin, 'authenticated', '30000000-0000-4000-8000-000000000004',
    'c0000000-0000-4000-8000-00000000000b', '1a000000-0000-4000-8000-00000000000b', NULL);
  SELECT * INTO e FROM engagements WHERE id = '30000000-0000-4000-8000-000000000004';
  IF e.own_monthly_minor IS DISTINCT FROM 100 OR e.own_upfront_minor IS DISTINCT FROM 100 OR e.pay_plan IS DISTINCT FROM 'upfront'
     OR e.billing_account_id IS DISTINCT FROM '1a000000-0000-4000-8000-00000000000b' THEN
    RAISE EXCEPTION 'FAIL the studio''s admin lost their own price for a client: %', row_to_json(e);
  END IF;
  PERFORM pg_temp.as_user(admin, 'authenticated');
  UPDATE engagements SET own_monthly_minor = 4200 WHERE id = '30000000-0000-4000-8000-000000000004';
  RESET ROLE;
  IF (SELECT own_monthly_minor FROM engagements WHERE id = '30000000-0000-4000-8000-000000000004') IS DISTINCT FROM 4200 THEN
    RAISE EXCEPTION 'FAIL the studio''s admin can''t change a client''s own price';
  END IF;
  RAISE NOTICE 'ok  the studio''s admin still sets and changes a client''s own price';

  -- The server key and the app's own database functions still decide these values.
  PERFORM pg_temp.add_enrolment(NULL, 'service_role', '30000000-0000-4000-8000-000000000005',
    'c0000000-0000-4000-8000-00000000000a', NULL, NULL);
  IF (SELECT own_monthly_minor FROM engagements WHERE id = '30000000-0000-4000-8000-000000000005') IS DISTINCT FROM 100 THEN
    RAISE EXCEPTION 'FAIL the server''s own write lost a value';
  END IF;
  PERFORM pg_temp.as_user(alice, 'authenticated');
  PERFORM public.test_app_books('30000000-0000-4000-8000-000000000006');
  RESET ROLE;
  SELECT * INTO e FROM engagements WHERE id = '30000000-0000-4000-8000-000000000006';
  IF e.booked_starts_at IS NULL OR e.own_monthly_minor IS DISTINCT FROM 5000 THEN
    RAISE EXCEPTION 'FAIL a booking made by the app''s own function lost its time or price: %', row_to_json(e);
  END IF;
  RAISE NOTICE 'ok  the server and the app''s own booking functions are untouched';
END $$;

-- The signed-form date and version: only the signing step (server) or the studio sets them.
DO $$
DECLARE
  alice uuid := 'b0000000-0000-4000-8000-00000000000a';
  admin uuid := 'b0000000-0000-4000-8000-00000000000e';
  p record;
BEGIN
  UPDATE people SET waiver_accepted_at = '2026-12-01', waiver_version = 'v1' WHERE id = 'c0000000-0000-4000-8000-00000000000a';

  -- A client changing their own details still works; the signed-form date and version stay as signed.
  PERFORM pg_temp.as_user(alice, 'authenticated');
  UPDATE people SET name = 'Alice B', waiver_accepted_at = '2027-01-01', waiver_version = 'v9' WHERE id = 'c0000000-0000-4000-8000-00000000000a';
  UPDATE people SET waiver_accepted_at = now(), waiver_version = 'v9' WHERE id = 'c0000000-0000-4000-8000-00000000000c';
  RESET ROLE;
  SELECT * INTO p FROM people WHERE id = 'c0000000-0000-4000-8000-00000000000a';
  IF p.name <> 'Alice B' THEN RAISE EXCEPTION 'FAIL a client''s own change of details was lost'; END IF;
  IF p.waiver_accepted_at <> '2026-12-01' OR p.waiver_version <> 'v1' THEN
    RAISE EXCEPTION 'FAIL a client changed their own signed-form date or version: %', row_to_json(p);
  END IF;
  IF (SELECT waiver_accepted_at FROM people WHERE id = 'c0000000-0000-4000-8000-00000000000c') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL a client marked a family member''s form as signed';
  END IF;
  RAISE NOTICE 'ok  a client''s own changes are saved; the signed-form date and version stay as signed';

  -- A child a client adds starts with no signed form.
  PERFORM pg_temp.as_user(alice, 'authenticated');
  INSERT INTO people (id, tenant_id, name, account_id, status, waiver_accepted_at, waiver_version)
  VALUES ('c0000000-0000-4000-8000-0000000000aa', 'a0000000-0000-4000-8000-000000000001', 'Child',
          'd0000000-0000-4000-8000-00000000000a', 'active', now(), 'v9');
  RESET ROLE;
  SELECT * INTO p FROM people WHERE id = 'c0000000-0000-4000-8000-0000000000aa';
  IF p.id IS NULL THEN RAISE EXCEPTION 'FAIL a client could no longer add a child'; END IF;
  IF p.waiver_accepted_at IS NOT NULL OR p.waiver_version IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL a child was added with a signed form nobody signed';
  END IF;
  RAISE NOTICE 'ok  a child a client adds is saved, with no signed form';

  -- The studio's admin and the signing step (server key) still set them.
  PERFORM pg_temp.as_user(admin, 'authenticated');
  UPDATE people SET waiver_version = 'v2' WHERE id = 'c0000000-0000-4000-8000-00000000000b';
  RESET ROLE;
  PERFORM pg_temp.as_user(NULL, 'service_role');
  UPDATE people SET waiver_accepted_at = '2027-01-01', waiver_version = 'v3' WHERE id = 'c0000000-0000-4000-8000-00000000000a';
  RESET ROLE;
  IF (SELECT waiver_version FROM people WHERE id = 'c0000000-0000-4000-8000-00000000000b') IS DISTINCT FROM 'v2'
     OR (SELECT waiver_version FROM people WHERE id = 'c0000000-0000-4000-8000-00000000000a') IS DISTINCT FROM 'v3' THEN
    RAISE EXCEPTION 'FAIL the studio or the signing step can no longer record a signed form';
  END IF;
  RAISE NOTICE 'ok  the studio and the signing step still record a signed form';
END $$;
