-- Bug (24 Dec 2026): the client save now carries only the rows (an internet filter blocked the
-- save that also carried the file name and headings). name_client_import_batch adds the name
-- afterwards: only to the caller's own batches in their own studio.
DO $$
DECLARE
  v ids%ROWTYPE;
  v_res jsonb;
  v_batch uuid;
  v_n int;
  v_b client_import_batches%ROWTYPE;
BEGIN
  SELECT * INTO v FROM ids;
  PERFORM pg_temp.act_as(v.lens_admin);
  v_res := import_clients('', '', '{}', jsonb_build_array(jsonb_build_object('name', 'Rows Only Client')));
  v_batch := (v_res->>'batch_id')::uuid;
  SELECT * INTO v_b FROM client_import_batches WHERE id = v_batch;
  IF v_b.file_name <> 'spreadsheet' OR v_b.sheet_name IS NOT NULL OR v_b.mapping <> '{}'::jsonb THEN
    RAISE EXCEPTION 'FAIL rows-only batch: % % %', v_b.file_name, v_b.sheet_name, v_b.mapping;
  END IF;
  RAISE NOTICE 'ok  a rows-only save is kept as "spreadsheet"';

  -- Another studio's admin can't rename it.
  PERFORM pg_temp.act_as(v.other_admin);
  v_n := name_client_import_batch(ARRAY[v_batch], 'other.xlsx', 'X', '{"A":"name"}');
  IF v_n <> 0 OR (SELECT file_name FROM client_import_batches WHERE id = v_batch) <> 'spreadsheet' THEN
    RAISE EXCEPTION 'FAIL another studio named the batch';
  END IF;
  RAISE NOTICE 'ok  another studio can''t name the batch';

  PERFORM pg_temp.act_as(v.parent);
  IF pg_temp.error_of(format('SELECT name_client_import_batch(ARRAY[%L::uuid], ''x'', '''', ''{}'')', v_batch)) IS NULL THEN
    RAISE EXCEPTION 'FAIL a parent could call name_client_import_batch';
  END IF;
  RAISE NOTICE 'ok  only studio admins can name a batch';

  PERFORM pg_temp.act_as(v.lens_admin);
  v_n := name_client_import_batch(ARRAY[v_batch], 'Clients 2026.xlsx', 'Sheet1', '{"Full name":"name"}');
  SELECT * INTO v_b FROM client_import_batches WHERE id = v_batch;
  IF v_n <> 1 OR v_b.file_name <> 'Clients 2026.xlsx' OR v_b.sheet_name <> 'Sheet1' OR v_b.mapping <> '{"Full name":"name"}'::jsonb THEN
    RAISE EXCEPTION 'FAIL naming: % % % %', v_n, v_b.file_name, v_b.sheet_name, v_b.mapping;
  END IF;
  RAISE NOTICE 'ok  the studio''s own batch gets its file name, tab and headings';

  IF name_client_import_batch(ARRAY[]::uuid[], 'x', '', '{}') <> 0 THEN
    RAISE EXCEPTION 'FAIL empty list';
  END IF;
  RAISE NOTICE 'ok  nothing to name is fine';
END;
$$;
