-- Two rules made as narrow as every other one, checked from now on for every table and every
-- file store by supabase/tests/studio-separation. No data changes, and nothing in the app
-- works differently: both are used only by the server.
SET lock_timeout = '10s';

-- Stored documents open only through the server, which checks who asks and gives a link that
-- soon stops working (job-contract-pdf-link, payment receipts). The browser never reads the
-- file store itself, so it needs no rule of its own.
DROP POLICY IF EXISTS "legal_documents_admin_select" ON storage.objects;

-- The message log takes entries only for the writer's own studio.
ALTER POLICY notification_log_service_insert ON public.notification_log
  WITH CHECK (
    is_service_role()
    OR (tenant_id = (SELECT get_my_tenant_id()) AND (SELECT is_my_studio_admin()))
  );
