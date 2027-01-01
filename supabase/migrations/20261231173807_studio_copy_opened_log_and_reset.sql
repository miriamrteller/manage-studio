-- The copy test (20261231162900): each change is on the security log, under HQ, and the platform
-- owner can start it again when the backup key is replaced. Every studio is then held again until
-- a copy made with the new key has been opened.
SET lock_timeout = '10s';

CREATE OR REPLACE FUNCTION public.platform_studio_copy_opened()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hq UUID := private.platform_hq_tenant();
BEGIN
  PERFORM private.platform_owner_only();
  IF NOT EXISTS (SELECT 1 FROM platform_billing_settings WHERE id) THEN
    RAISE EXCEPTION 'the billing settings are missing';
  END IF;
  -- A second press keeps the first day and logs nothing.
  UPDATE platform_billing_settings SET studio_copy_opened_at = now(), updated_at = now()
   WHERE id AND studio_copy_opened_at IS NULL;
  IF FOUND THEN
    INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id)
    VALUES (v_hq, auth.uid(), 'studio_copy_opened', 'tenant', v_hq);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_studio_copy_opened() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_studio_copy_opened() TO authenticated;

CREATE OR REPLACE FUNCTION public.platform_studio_copy_test_again()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hq UUID := private.platform_hq_tenant();
BEGIN
  PERFORM private.platform_owner_only();
  UPDATE platform_billing_settings SET studio_copy_opened_at = NULL, updated_at = now()
   WHERE id AND studio_copy_opened_at IS NOT NULL;
  IF FOUND THEN
    INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id)
    VALUES (v_hq, auth.uid(), 'studio_copy_test_again', 'tenant', v_hq);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.platform_studio_copy_test_again() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_studio_copy_test_again() TO authenticated;
