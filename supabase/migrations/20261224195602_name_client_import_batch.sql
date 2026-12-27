-- Client import, 24 Dec 2026: a studio's internet filter answered the save with its own page,
-- while the duplicate check (the same names, emails and phones) got through. The only things
-- the save carried that the check didn't were the file name, the tab name and the column
-- headings. The save now sends only the rows; this names the batch afterwards, in its own small
-- call. If that call can't get through, the clients are still saved and the history says
-- "spreadsheet".
CREATE OR REPLACE FUNCTION public.name_client_import_batch(
  p_batch_ids  UUID[],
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
  IF p_batch_ids IS NULL OR cardinality(p_batch_ids) = 0 THEN
    RETURN 0;
  END IF;
  UPDATE client_import_batches b
  SET file_name  = left(coalesce(nullif(trim(p_file_name), ''), b.file_name), 255),
      sheet_name = left(nullif(trim(p_sheet_name), ''), 255),
      mapping    = CASE WHEN jsonb_typeof(p_mapping) = 'object' THEN p_mapping ELSE b.mapping END
  WHERE b.id = ANY(p_batch_ids)
    AND b.tenant_id = v_tenant_id
    AND b.created_by = auth.uid();
  GET DIAGNOSTICS v_named = ROW_COUNT;
  RETURN v_named;
END;
$$;

REVOKE ALL ON FUNCTION public.name_client_import_batch(UUID[], TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.name_client_import_batch(UUID[], TEXT, TEXT, JSONB) TO authenticated;
