-- HELD: run only when the coordinator says the owner chose to test "Charge now" (26 Dec 2026).
--
-- Proves on live that a SAVED card can be charged again without the client there (every plan
-- renewal depends on it). Platform → Billing's "Turn monthly charging on" is locked on the
-- live site until prices go live, and "Charge now (testing)" needs charging on.
-- This switches platform_billing_settings.charging_enabled on, but only while the ONE studio
-- with a saved plan card is the owner's private test studio (by id), so the daily run
-- (04:41 UTC) can't charge anyone else. Prices aren't live, so the charge is ₪1.
-- Afterwards, in this order: Platform → Billing → "Charge now (testing)" on the test studio
-- (shown on live while charging is on, same PR)
-- (before Cancel plan: a cancelled plan is skipped), then "Turn monthly charging off" (not
-- locked on live). Expects exactly 1 row, else it rolls back.
DO $$
DECLARE
  v_tenant constant uuid := 'ebf2da3c-42a6-4004-bacd-723124cac101';
  v_rows int;
BEGIN
  IF EXISTS (SELECT 1 FROM studio_subscriptions
             WHERE card_last4 IS NOT NULL AND tenant_id <> v_tenant) THEN
    RAISE EXCEPTION 'charging_on: another studio has a saved plan card; refusing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM studio_subscriptions
                 WHERE tenant_id = v_tenant AND card_last4 IS NOT NULL) THEN
    RAISE EXCEPTION 'charging_on: the test studio has no saved plan card yet (pay ₪1 first)';
  END IF;
  IF EXISTS (SELECT 1 FROM tenants WHERE id = v_tenant
             AND subdomain IN ('creativeballet', 'saraduncanphotography', 'hq')) THEN
    RAISE EXCEPTION 'charging_on: refusing an existing studio';
  END IF;

  UPDATE platform_billing_settings SET charging_enabled = true, updated_at = now();
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'charging_on: % rows, expected 1', v_rows;
  END IF;
  RAISE NOTICE 'charging_on: monthly charging switched on (turn it off on Platform → Billing after the test)';
END $$;
