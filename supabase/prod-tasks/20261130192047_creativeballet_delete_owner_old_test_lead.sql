-- Creative Ballet (creativeballet), owner decision 30 Nov 2026: delete the owner's own test
-- sign-up from 2 Nov (made with her old personal email while trying the form), so it is not on
-- the Leads list and never gets family emails. Found by id; no personal data in this file.
-- Its consent record goes with it (ON DELETE CASCADE). The alert emails already sent stay in
-- the notification history, which records what was sent.
--
-- Expected: DELETE 1. Guard: refuses unless that one lead exists in creativeballet, was created
-- on 2 Nov 2026, and has no quote, job or form invite pointing at it.

DO $$
DECLARE
  v_lead CONSTANT uuid := '82afd289-d607-4a95-a897-bc2ea597c02c';
  v_rows int;
BEGIN
  IF (SELECT count(*) FROM leads l JOIN tenants t ON t.id = l.tenant_id
       WHERE l.id = v_lead AND t.subdomain = 'creativeballet'
         AND l.created_at >= '2026-11-02' AND l.created_at < '2026-11-03') <> 1 THEN
    RAISE EXCEPTION 'delete_owner_old_test_lead: the test lead was not found as expected';
  END IF;
  IF EXISTS (SELECT 1 FROM quotes WHERE lead_id = v_lead)
     OR EXISTS (SELECT 1 FROM job_details WHERE lead_id = v_lead)
     OR EXISTS (SELECT 1 FROM lead_form_invites WHERE lead_id = v_lead) THEN
    RAISE EXCEPTION 'delete_owner_old_test_lead: something points at this lead; not a plain test lead';
  END IF;

  DELETE FROM leads WHERE id = v_lead;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN
    RAISE EXCEPTION 'delete_owner_old_test_lead: deleted % rows, expected 1', v_rows;
  END IF;
END $$;
