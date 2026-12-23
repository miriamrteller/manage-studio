-- A paid place kept past its form deadline without a signed form still shows the form as owed
-- (engagements.form_missing_since), so the family's link opens the form and the studio sees
-- "Form not signed yet". Kept places used to turn plain 'active' and the missing form was hidden
-- from everyone (#767).
SELECT count(*)
FROM engagements e
WHERE e.status = 'active'
  AND e.form_missing_since IS NULL
  AND EXISTS (
    SELECT 1 FROM audit_log a
    WHERE a.action = 'waiver_unsigned_place_kept'
      AND a.entity_type = 'engagement'
      AND a.entity_id = e.id
      AND a.tenant_id = e.tenant_id
  )
  AND NOT EXISTS (
    SELECT 1 FROM waiver_evidence w
    WHERE w.tenant_id = e.tenant_id
      AND w.person_id = e.person_id
      AND (w.offering_id = e.offering_id OR w.offering_id IS NULL)
      AND w.created_at >= e.created_at
  );
