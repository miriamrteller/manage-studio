-- A paid place kept past the form deadline still owes its form (bug fix, 23 Dec 2026).
--
-- Owner rule: a paid place is kept when the form deadline passes. send-waiver-reminder then
-- switched the place to 'active', and from that moment the signing link said "already signed",
-- the link token had expired, and the studio could no longer see that the form was missing.
--
-- form_missing_since marks such a place. The place stays active. While it is set:
--   - the family's existing link still opens the form (get-waiver-engagement, waiver-viewed,
--     accept-waiver accept the expired token for this engagement only);
--   - the studio sees "Form not signed" on the enrolment and can send a fresh link.
-- accept-waiver clears it when the form is signed.

ALTER TABLE public.engagements
  ADD COLUMN IF NOT EXISTS form_missing_since TIMESTAMPTZ;

COMMENT ON COLUMN public.engagements.form_missing_since IS
  'Paid place kept past the form deadline without a signed form. Cleared on signing.';

-- Places already kept before this fix: the kept-place audit row says when, and there is no form
-- signed for that person and class since the booking.
UPDATE public.engagements e
SET form_missing_since = a.created_at
FROM public.audit_log a
WHERE a.action = 'waiver_unsigned_place_kept'
  AND a.entity_type = 'engagement'
  AND a.entity_id = e.id
  AND a.tenant_id = e.tenant_id
  AND e.status = 'active'
  AND e.form_missing_since IS NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.waiver_evidence w
    WHERE w.tenant_id = e.tenant_id
      AND w.person_id = e.person_id
      AND (w.offering_id = e.offering_id OR w.offering_id IS NULL)
      AND w.created_at >= e.created_at
  );
