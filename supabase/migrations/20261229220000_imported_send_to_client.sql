SET lock_timeout = '10s';

-- =============================================================================
-- Owner, 29 Dec 2026: "can you default check all imported payments as not to send to client. old
-- system default doesn't get new system. also add a check at the top to check or uncheck all
-- imported".
--
-- imported_income.send_to_client: NULL until the studio chooses, and NULL means "don't send", so
-- every payment already imported and every new one starts that way with no saved record changed.
-- Only the studio's own choice is ever stored. Making a receipt still sends nothing; this says how
-- "Email to client" starts when the studio sends it, and who is left out when it sends several.
--
-- ADDITIVE: one nullable column and one function. To undo: drop both.
-- =============================================================================

ALTER TABLE public.imported_income ADD COLUMN IF NOT EXISTS send_to_client BOOLEAN;
COMMENT ON COLUMN public.imported_income.send_to_client IS
  'The studio''s choice for this payment''s receipt: true = send to the client, false = don''t. NULL: not chosen, so don''t.';

-- One payment, or every one the list shows. Rows of another studio are left alone.
CREATE FUNCTION public.save_imported_income_send(p_income_ids UUID[], p_send BOOLEAN)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := client_import_admin_tenant();
  v_count     INT;
BEGIN
  IF p_send IS NULL OR p_income_ids IS NULL THEN
    RAISE EXCEPTION 'Choose whether to send';
  END IF;
  UPDATE imported_income SET send_to_client = p_send
  WHERE tenant_id = v_tenant_id AND id = ANY(p_income_ids);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.save_imported_income_send(UUID[], BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_imported_income_send(UUID[], BOOLEAN) TO authenticated;
