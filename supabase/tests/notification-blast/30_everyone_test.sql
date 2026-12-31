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
  RAISE NOTICE 'ok  "with a class or booking now" includes clients with no family';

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

SELECT 'notification blast everyone: all checks passed' AS result;
