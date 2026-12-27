-- The owner's private live test studio (by id): bookings close 5 days after its trial ended,
-- not 14 (owner, 26 Dec 2026: TRIAL_GRACE_DAYS is now 5). Run after the release with the change.
-- Refuses the three existing studios. Expects exactly 1 row, else it rolls back.
DO $$
DECLARE
  v_tenant constant uuid := 'ebf2da3c-42a6-4004-bacd-723124cac101';
  v_rows int;
BEGIN
  IF EXISTS (SELECT 1 FROM tenants WHERE id = v_tenant
             AND subdomain IN ('creativeballet', 'saraduncanphotography', 'hq')) THEN
    RAISE EXCEPTION 'test_studio_grace: refusing an existing studio';
  END IF;
  UPDATE tenants
     SET bookings_close_at = trial_ends_at + interval '5 days'
   WHERE id = v_tenant AND trial_ends_at IS NOT NULL AND created_at >= '2026-12-26 21:00:00+00';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'test_studio_grace: % rows, expected 1', v_rows;
  END IF;
  RAISE NOTICE 'test_studio_grace: bookings close 5 days after the trial ended';
END $$;
