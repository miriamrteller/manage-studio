-- Payments are append-only. Fixture: client-portal seed; admin …0e runs studio …01.
-- Hosted projects made before Supabase changed its defaults may still give
-- authenticated full table rights, so the rights are put back first: the RLS policies
-- and the trigger must hold even then.

SELECT set_config('request.jwt.claims', '', false), set_config('request.jwt.claim.sub', '', false);

INSERT INTO payments (id, tenant_id, person_id, charge_type, provider, payment_method,
                      pretax_amount_minor, total_amount_minor, status, paid_at)
VALUES
  ('f1000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001',
   'c0000000-0000-4000-8000-00000000000a', 'initial', 'manual', 'cash', 50000, 50000, 'succeeded', now()),
  ('f1000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001',
   'c0000000-0000-4000-8000-00000000000b', 'initial', 'takbull', 'card', 30000, 30000, 'pending', NULL);
UPDATE payments SET external_document_id = 'doc-1', invoice_issued_at = now()
 WHERE id = 'f1000000-0000-4000-8000-000000000001';

-- 1. Table rights: signed-in roles can read but not write.
DO $$
BEGIN
  IF has_table_privilege('authenticated', 'public.payments', 'UPDATE')
  OR has_table_privilege('authenticated', 'public.payments', 'DELETE')
  OR has_table_privilege('authenticated', 'public.payments', 'INSERT')
  OR has_table_privilege('anon', 'public.payments', 'UPDATE') THEN
    RAISE EXCEPTION 'FAIL signed-in roles still have write rights on payments';
  END IF;
  IF NOT has_table_privilege('authenticated', 'public.payments', 'SELECT') THEN
    RAISE EXCEPTION 'FAIL authenticated lost SELECT on payments';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'payments' AND cmd <> 'SELECT') THEN
    RAISE EXCEPTION 'FAIL a payments policy allows more than SELECT';
  END IF;
  RAISE NOTICE 'ok  signed-in roles have read rights only; every payments policy is SELECT';
END $$;

-- Simulate old hosted defaults.
GRANT INSERT, UPDATE, DELETE ON payments TO authenticated;

-- 2. A studio admin reads their payments but can't change, delete or add one.
SET ROLE authenticated;
DO $$
DECLARE n INT;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', false);
  PERFORM set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-00000000000e', false);
  SELECT count(*) INTO n FROM payments WHERE tenant_id = 'a0000000-0000-4000-8000-000000000001';
  IF n <> 2 THEN RAISE EXCEPTION 'FAIL admin sees % of 2 payments', n; END IF;

  UPDATE payments SET total_amount_minor = 1 WHERE id = 'f1000000-0000-4000-8000-000000000001';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL admin changed a payment amount'; END IF;
  UPDATE payments SET status = 'refunded' WHERE id = 'f1000000-0000-4000-8000-000000000002';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL admin changed a payment status'; END IF;
  DELETE FROM payments WHERE id = 'f1000000-0000-4000-8000-000000000002';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL admin deleted a payment'; END IF;
  BEGIN
    INSERT INTO payments (tenant_id, person_id, pretax_amount_minor, total_amount_minor, status)
    VALUES ('a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-00000000000a', 100, 100, 'succeeded');
    RAISE EXCEPTION 'FAIL admin inserted a payment from the browser';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'ok  a studio admin reads payments but cannot change, delete or add one';
END $$;
RESET ROLE;

-- 3. The trigger alone: even a signed-in call that gets past RLS (here, run as the
--    table owner with the admin's sign-in, like a definer function) is refused.
DO $$
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', false);
  BEGIN
    UPDATE payments SET status = 'refunded' WHERE id = 'f1000000-0000-4000-8000-000000000002';
    RAISE EXCEPTION 'FAIL a signed-in definer call changed a payment';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    DELETE FROM payments WHERE id = 'f1000000-0000-4000-8000-000000000002';
    RAISE EXCEPTION 'FAIL a signed-in definer call deleted a payment';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'ok  the trigger refuses signed-in callers by any route';
END $$;

-- 4. Server code (service role): the life of a payment moves on, money facts don't.
SET ROLE service_role;
DO $$
DECLARE n INT;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', false);
  PERFORM set_config('request.jwt.claim.sub', '', false);

  -- Webhook: pending -> succeeded with provider ref and method.
  UPDATE payments SET status = 'succeeded', paid_at = now(), provider_payment_ref = 'tb-1', payment_method = 'card'
   WHERE id = 'f1000000-0000-4000-8000-000000000002' AND status = 'pending';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL webhook could not settle a pending payment'; END IF;

  -- Refund: the original gets refund totals; the refund itself is a new row.
  UPDATE payments SET status = 'partially_refunded', refund_amount_minor = 10000, refunded_at = now()
   WHERE id = 'f1000000-0000-4000-8000-000000000001';
  INSERT INTO payments (tenant_id, person_id, charge_type, provider, pretax_amount_minor, total_amount_minor,
                        status, paid_at, refunds_payment_id)
  VALUES ('a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-00000000000a', 'refund', 'manual',
          0, -10000, 'succeeded', now(), 'f1000000-0000-4000-8000-000000000001');

  BEGIN
    UPDATE payments SET total_amount_minor = 1 WHERE id = 'f1000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL server code changed a payment amount';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE payments SET person_id = 'c0000000-0000-4000-8000-00000000000b' WHERE id = 'f1000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL server code changed who paid';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    DELETE FROM payments WHERE id = 'f1000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL server code deleted a payment that has a tax document';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    TRUNCATE payments CASCADE;
    RAISE EXCEPTION 'FAIL payments were truncated';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'ok  server code settles and refunds by new rows; amounts, payer and documented rows are fixed';
END $$;

-- 5. Server code may take back a payment it just made with no document (lost race).
DO $$
DECLARE v UUID; n INT;
BEGIN
  INSERT INTO payments (tenant_id, person_id, charge_type, provider, pretax_amount_minor, total_amount_minor, status)
  VALUES ('a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-00000000000a', 'initial', 'manual', 100, 100, 'succeeded')
  RETURNING id INTO v;
  DELETE FROM payments WHERE id = v;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL server could not take back an undocumented payment'; END IF;
  RAISE NOTICE 'ok  server code can take back a payment no document was issued for';
END $$;
RESET ROLE;
