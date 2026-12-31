-- Who "All" reaches in Messages › Compose (owner yes, 31 Dec 2026; found by the daily tester).
-- Runs after 20_notification_blast_test.sql (Alice and Bob enrolled in families; Carol, Erin and
-- Finn in families with no enrolment; Erin and Finn opted out).
--   Gail  adult, no family, active booking   -> 'all' and 'everyone' (left out of 'all' before)
--   Hana  adult, no family, no booking (past or imported) -> 'everyone' only
--   Ivy   a student in Carol's family, no booking -> 'everyone' reaches Carol once
SET session_replication_role = replica;
INSERT INTO people (id, tenant_id, name, email, account_id, status) VALUES
 ('c0000000-0000-4000-8000-0000000000e1','a0000000-0000-4000-8000-000000000001','Gail','gail@x.test',NULL,'active'),
 ('c0000000-0000-4000-8000-0000000000e2','a0000000-0000-4000-8000-000000000001','Hana','hana@x.test',NULL,'inactive'),
 ('c0000000-0000-4000-8000-0000000000e3','a0000000-0000-4000-8000-000000000001','Ivy',NULL,'d0000000-0000-4000-8000-0000000000c1','active');
INSERT INTO engagements (id, tenant_id, person_id, offering_id, status) VALUES
 ('f0000000-0000-4000-8000-0000000000e1','a0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-0000000000e1','e0000000-0000-4000-8000-000000000001','active');
SET session_replication_role = origin;

DO $$
DECLARE
  tenant1 CONSTANT UUID := 'a0000000-0000-4000-8000-000000000001';
  names TEXT[];
  n INT;
BEGIN
  -- 1. 'all': everyone with an active class or booking, a client with no family included.
  SELECT array_agg(recipient_name ORDER BY recipient_name) INTO names FROM resolve_notification_blast_recipients(
    tenant1, 'all', NULL, NULL, NULL, NULL);
  IF names IS DISTINCT FROM ARRAY['Alice','Bob','Gail'] THEN
    RAISE EXCEPTION 'FAIL all: got %, expected {Alice,Bob,Gail}', names;
  END IF;
  SELECT array_agg(recipient_name ORDER BY recipient_name) INTO names FROM resolve_notification_blast_recipients(
    tenant1, 'class', NULL, 'e0000000-0000-4000-8000-000000000001', NULL, NULL);
  IF names IS DISTINCT FROM ARRAY['Alice','Bob','Gail'] THEN
    RAISE EXCEPTION 'FAIL class: got %, expected {Alice,Bob,Gail}', names;
  END IF;
  RAISE NOTICE 'ok  "with a class or booking now" and one class include clients with no family';

  -- 2. 'everyone': every client with an email who hasn't opted out, past and imported too.
  SELECT array_agg(recipient_name ORDER BY recipient_name) INTO names FROM resolve_notification_blast_recipients(
    tenant1, 'everyone', NULL, NULL, NULL, NULL);
  IF names IS DISTINCT FROM ARRAY['Alice','Bob','Carol','Gail','Gil (no family)','Hana'] THEN
    RAISE EXCEPTION 'FAIL everyone: got %, expected {Alice,Bob,Carol,Gail,Gil (no family),Hana}', names;
  END IF;
  SELECT count(*) INTO n FROM resolve_notification_blast_recipients(tenant1, 'everyone', NULL, NULL, NULL, NULL)
  WHERE recipient_name = 'Carol' AND account_name = 'Carol family';
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL Carol should be reached once, with her family'; END IF;
  RAISE NOTICE 'ok  "everyone" reaches past and imported clients once each, opt-outs respected';

  -- 3. Another studio's clients are never in 'everyone'.
  SELECT count(*) INTO n FROM resolve_notification_blast_recipients(tenant1, 'everyone', NULL, NULL, NULL, NULL) r
  JOIN people p ON p.id = r.person_id WHERE p.tenant_id <> tenant1;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL everyone reached another studio'; END IF;
  RAISE NOTICE 'ok  "everyone" stays in the studio';

  -- 4. An unknown scope is refused.
  BEGIN
    PERFORM * FROM resolve_notification_blast_recipients(tenant1, 'nobody', NULL, NULL, NULL, NULL);
    RAISE EXCEPTION 'FAIL unknown scope accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Invalid scope%' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'ok  an unknown scope is refused';
END $$;

-- The studio's own staff: left out of 'everyone' unless they are also a client.
--   Jo   staff login, no class or booking -> left out
--   Kim  staff login, with a booking      -> in
SET session_replication_role = replica;
INSERT INTO auth.users (id, email) VALUES
 ('b0000000-0000-4000-8000-0000000000f1','jo@x.test'),
 ('b0000000-0000-4000-8000-0000000000f2','kim@x.test');
INSERT INTO user_profiles (id, tenant_id, role, email) VALUES
 ('b0000000-0000-4000-8000-0000000000f1','a0000000-0000-4000-8000-000000000001','{staff}','jo@x.test'),
 ('b0000000-0000-4000-8000-0000000000f2','a0000000-0000-4000-8000-000000000001','{staff}','kim@x.test');
INSERT INTO people (id, tenant_id, name, email, user_profile_id) VALUES
 ('c0000000-0000-4000-8000-0000000000f1','a0000000-0000-4000-8000-000000000001','Jo','jo@x.test','b0000000-0000-4000-8000-0000000000f1'),
 ('c0000000-0000-4000-8000-0000000000f2','a0000000-0000-4000-8000-000000000001','Kim','kim@x.test','b0000000-0000-4000-8000-0000000000f2');
INSERT INTO engagements (id, tenant_id, person_id, offering_id, status) VALUES
 ('f0000000-0000-4000-8000-0000000000f2','a0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-0000000000f2','e0000000-0000-4000-8000-000000000001','withdrawn');
-- Gail said yes to news and offers; Hana said yes and then no.
INSERT INTO consent_records (tenant_id, person_id, kind, granted, source, created_at) VALUES
 ('a0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-0000000000e1','marketing_email',true,'portal', now()),
 ('a0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-0000000000e2','marketing_email',true,'portal', now() - interval '2 days'),
 ('a0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-0000000000e2','marketing_email',false,'portal', now() - interval '1 day');
SET session_replication_role = origin;

DO $$
DECLARE names TEXT[];
BEGIN
  SELECT array_agg(recipient_name ORDER BY recipient_name) INTO names FROM resolve_notification_blast_recipients(
    'a0000000-0000-4000-8000-000000000001', 'everyone', NULL, NULL, NULL, NULL)
  WHERE recipient_name IN ('Jo', 'Kim');
  IF names IS DISTINCT FROM ARRAY['Kim'] THEN
    RAISE EXCEPTION 'FAIL staff: got %, expected {Kim}', names;
  END IF;
  RAISE NOTICE 'ok  staff are left out of "everyone" unless they are also a client';
END $$;

-- News and offers: the admin sees exactly who said yes, in their own studio only.
SELECT set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-00000000000e', false);
DO $$
DECLARE ids UUID[];
BEGIN
  SELECT array_agg(x) INTO ids FROM preview_marketing_optins(ARRAY[
    'c0000000-0000-4000-8000-0000000000e1', 'c0000000-0000-4000-8000-0000000000e2',
    'c0000000-0000-4000-8000-00000000000d']::uuid[]) x;
  IF ids IS DISTINCT FROM ARRAY['c0000000-0000-4000-8000-0000000000e1']::uuid[] THEN
    RAISE EXCEPTION 'FAIL marketing opt-ins: got %', ids;
  END IF;
  RAISE NOTICE 'ok  news-and-offers opt-ins: latest answer, own studio only';
END $$;
SELECT set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-00000000000a', false);
DO $$
BEGIN
  PERFORM * FROM preview_marketing_optins(ARRAY['c0000000-0000-4000-8000-0000000000e1']::uuid[]);
  RAISE EXCEPTION 'FAIL opt-ins allowed a non-admin';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM <> 'Forbidden' THEN RAISE; END IF;
  RAISE NOTICE 'ok  news-and-offers opt-ins refuse non-admins';
END $$;

SELECT 'notification blast everyone: all checks passed' AS result;
