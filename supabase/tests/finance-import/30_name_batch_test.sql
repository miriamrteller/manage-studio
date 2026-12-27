-- Prevention for the client import bug of 24 Dec 2026: the money save now carries only the rows
-- and the fingerprint; name_finance_import_batch adds the file name afterwards, only to the
-- caller's own batches in their own studio. Runs after 10_finance_import_test.sql (same session).
DO $$
DECLARE
  v ids%ROWTYPE;
  v_res jsonb;
  v_batch uuid;
  v_b finance_import_batches%ROWTYPE;
BEGIN
  SELECT * INTO v FROM ids;
  PERFORM pg_temp.act_as(v.admin);
  v_res := import_finance_rows('', '', 'fp-rows-only', '{}', jsonb_build_array(
    jsonb_build_object('kind', 'income', 'date', '2025-04-01', 'amount_minor', 5000, 'name', 'Client C', 'fingerprint', 'rows-only-1')));
  v_batch := (v_res->>'batch_id')::uuid;
  SELECT * INTO v_b FROM finance_import_batches WHERE id = v_batch;
  IF v_b.file_name <> 'spreadsheet' OR v_b.sheet_name IS NOT NULL OR v_b.file_fingerprint <> 'fp-rows-only' THEN
    RAISE EXCEPTION 'FAIL rows-only money batch: % % %', v_b.file_name, v_b.sheet_name, v_b.file_fingerprint;
  END IF;
  RAISE NOTICE 'ok  a rows-only money save keeps its fingerprint and is called "spreadsheet"';

  PERFORM pg_temp.act_as(v.other_admin);
  IF name_finance_import_batch(v_batch, 'other.xlsx', '', '{}') <> 0 THEN
    RAISE EXCEPTION 'FAIL another studio named the money batch';
  END IF;
  PERFORM pg_temp.act_as(v.parent);
  IF pg_temp.error_of(format('SELECT name_finance_import_batch(%L::uuid, ''x'', '''', ''{}'')', v_batch)) IS NULL THEN
    RAISE EXCEPTION 'FAIL a parent could name a money batch';
  END IF;
  RAISE NOTICE 'ok  only the studio''s own admin can name a money batch';

  PERFORM pg_temp.act_as(v.admin);
  IF name_finance_import_batch(v_batch, 'Income 2025.xlsx', 'Entries', '{"Date":"date"}') <> 1 THEN
    RAISE EXCEPTION 'FAIL naming the money batch';
  END IF;
  SELECT * INTO v_b FROM finance_import_batches WHERE id = v_batch;
  IF v_b.file_name <> 'Income 2025.xlsx' OR v_b.sheet_name <> 'Entries' OR v_b.mapping <> '{"Date":"date"}'::jsonb THEN
    RAISE EXCEPTION 'FAIL money batch name: % % %', v_b.file_name, v_b.sheet_name, v_b.mapping;
  END IF;
  RAISE NOTICE 'ok  the money batch gets its file name, tab and headings';
END;
$$;
