-- Server-only record for payment answers: a signed-in person may add only the audit notes the app
-- itself writes for them, as themselves. Every other note (payment answers, late payments, links
-- sent, emails sent, plans to retry...) is written by the server alone, so nothing the server
-- decides from a note can come from a person.
--
-- What signed-in people write today, as themselves (checked against every caller):
--   CREATE / UPDATE / DELETE  the app's own change log (services' logAudit, add_child_with_parent,
--                             the guardian backfill)
--   health_details_changed    the people_health_audit trigger (SECURITY INVOKER)
--   class_card.walk_in / class_card.booked   class_card_take (SECURITY INVOKER)
-- Every other function that writes a note is SECURITY DEFINER (runs as the table owner), and
-- server code writes with the service key: neither is limited by this policy.

SET lock_timeout = '10s';

DROP POLICY IF EXISTS audit_log_insert ON public.audit_log;
CREATE POLICY audit_log_insert ON public.audit_log FOR INSERT WITH CHECK (
  is_service_role()
  OR (
    tenant_id = get_my_tenant_id()
    AND actor_id = (SELECT auth.uid())
    AND action IN ('CREATE', 'UPDATE', 'DELETE', 'health_details_changed', 'class_card.walk_in', 'class_card.booked')
  )
);
