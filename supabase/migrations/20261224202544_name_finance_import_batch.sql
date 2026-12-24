-- Money import, as the client import (20261224195602): the save sends only the rows (and the
-- file's fingerprint, which finds a sheet imported before). An internet filter answered a client
-- save that also carried the file name, tab name and headings with its own page. This names the
-- batch afterwards; if it can't get through, the money is still saved and the history says
-- "spreadsheet".
CREATE OR REPLACE FUNCTION public.name_finance_import_batch(
  p_batch_id   UUID,
  p_file_name  TEXT,
  p_sheet_name TEXT,
  p_mapping    JSONB
)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := client_import_admin_tenant();
  v_named     INT;
BEGIN
  IF p_batch_id IS NULL THEN
    RETURN 0;
  END IF;
  UPDATE finance_import_batches b
  SET file_name  = left(coalesce(nullif(trim(p_file_name), ''), b.file_name), 255),
      sheet_name = left(nullif(trim(p_sheet_name), ''), 255),
      mapping    = CASE WHEN jsonb_typeof(p_mapping) = 'object' THEN p_mapping ELSE b.mapping END
  WHERE b.id = p_batch_id
    AND b.tenant_id = v_tenant_id
    AND b.created_by = auth.uid();
  GET DIAGNOSTICS v_named = ROW_COUNT;
  RETURN v_named;
END;
$$;

REVOKE ALL ON FUNCTION public.name_finance_import_batch(UUID, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.name_finance_import_batch(UUID, TEXT, TEXT, JSONB) TO authenticated;
