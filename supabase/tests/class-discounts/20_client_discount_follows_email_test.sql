-- Bug "discount lost when the client's email changes" (easy to find, step 6,
-- 24 Dec 2026): the discount follows the client to the new email; a shared
-- new email that has its own discount keeps its own.
CREATE TEMP TABLE fe AS SELECT
  gen_random_uuid() AS studio, gen_random_uuid() AS other_studio,
  gen_random_uuid() AS solo,
  gen_random_uuid() AS has_own, gen_random_uuid() AS stranger;

INSERT INTO tenants (id, name, subdomain, contact_email, payment_provider, invoicing_provider)
SELECT studio, 'Follow', 'fe-' || substr(md5(random()::text), 1, 8), 'f@example.test', 'grow', 'grow' FROM fe
UNION ALL SELECT other_studio, 'Other', 'fe-o-' || substr(md5(random()::text), 1, 8), 'o@example.test', 'grow', 'grow' FROM fe;

INSERT INTO people (id, tenant_id, name, email)
SELECT solo, studio, 'Solo', 'solo@example.test' FROM fe
UNION ALL SELECT has_own, studio, 'Has own', 'before@example.test' FROM fe
UNION ALL SELECT stranger, other_studio, 'Stranger', 'solo@example.test' FROM fe;

INSERT INTO class_discount_clients (tenant_id, email, unit, value)
SELECT studio, 'solo@example.test', 'percent', 10 FROM fe
UNION ALL SELECT studio, 'before@example.test', 'percent', 20 FROM fe
UNION ALL SELECT studio, 'taken@example.test', 'percent', 5 FROM fe
UNION ALL SELECT other_studio, 'solo@example.test', 'percent', 30 FROM fe;

UPDATE people SET email = ' Solo.New@Example.test ' WHERE id = (SELECT solo FROM fe);
UPDATE people SET email = 'taken@example.test' WHERE id = (SELECT has_own FROM fe);

DO $$
DECLARE v fe%ROWTYPE; n int;
BEGIN
  SELECT * INTO v FROM fe;
  -- Moved with the client, lower-cased like every saved discount email.
  SELECT count(*) INTO n FROM class_discount_clients
  WHERE tenant_id = v.studio AND email = 'solo.new@example.test' AND value = 10;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: discount did not follow the new email'; END IF;
  -- Another studio's discount on the same address is untouched.
  SELECT count(*) INTO n FROM class_discount_clients
  WHERE tenant_id = v.other_studio AND email = 'solo@example.test' AND value = 30;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: another studio''s discount moved'; END IF;
  -- The new email already had its own: both stay as the studio set them.
  SELECT count(*) INTO n FROM class_discount_clients
  WHERE tenant_id = v.studio AND ((email = 'taken@example.test' AND value = 5) OR (email = 'before@example.test' AND value = 20));
  IF n <> 2 THEN RAISE EXCEPTION 'FAIL: a discount on the new email was overwritten'; END IF;
  RAISE NOTICE 'client discount follows email: OK';
END;
$$;
