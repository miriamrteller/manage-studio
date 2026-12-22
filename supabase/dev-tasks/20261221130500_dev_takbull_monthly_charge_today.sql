-- DEV ONLY (run by the dev-task workflow on the dev project, never on prod).
--
-- Sandbox check for Takbull monthly fees (PR 662, owner 21 Dec 2026). Run it AFTER the owner has
-- enrolled a test client in a monthly class on a dev studio paid with Takbull and paid the
-- first month with the sandbox test card (that saves the card).
--
-- It makes the next month due today, so tonight's monthly run (23:00 UTC) charges the saved card
-- with ChargeToken. Then: the payment shows as paid when Takbull answered status 3; it stays
-- pending for any other answer (fail closed), which tells us the paid answer is different.
--
-- Only active monthly plans of dev studios on Takbull that have a saved Takbull card.
-- Idempotent: safe to re-run (a new file is needed to run it again).
DO $$
DECLARE
  v_rows int;
BEGIN
  UPDATE billing_schedules s
     SET next_billing_date = (now() AT TIME ZONE 'Asia/Jerusalem')::date,
         next_attempt_at = NULL,
         attempt_count = 0,
         last_error = NULL
    FROM tenants t
   WHERE t.id = s.tenant_id
     AND t.payment_provider = 'takbull'
     AND s.status = 'active'
     AND EXISTS (
       SELECT 1 FROM payment_method_tokens p
        WHERE p.billing_account_id = s.billing_account_id
          AND p.provider = 'takbull'
          AND p.revoked_at IS NULL
     );
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN
    RAISE EXCEPTION 'dev_takbull_monthly_charge_today: no Takbull monthly plan with a saved card yet';
  END IF;
  RAISE NOTICE 'dev_takbull_monthly_charge_today: % monthly plans due today', v_rows;
END $$;
