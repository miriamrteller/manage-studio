-- Bug (24 Dec 2026): a studio's sheet was refused because rows had no date.
-- Nothing in a sheet may stop an import: rows missing a type, date or amount come in
-- as waiting rows, count nowhere until the studio fills them in, and never twice.
CREATE TEMP TABLE ids AS SELECT
  gen_random_uuid() AS studio, gen_random_uuid() AS other_studio,
  gen_random_uuid() AS admin, gen_random_uuid() AS other_admin;
GRANT SELECT ON ids TO authenticated;

INSERT INTO tenants (id, name, subdomain, contact_email)
SELECT studio, 'Waiting studio', 'wr-' || substr(md5(random()::text), 1, 8), 'w@example.test' FROM ids
UNION ALL
SELECT other_studio, 'Other studio', 'wr-o-' || substr(md5(random()::text), 1, 8), 'o@example.test' FROM ids;

INSERT INTO auth.users (id, email)
SELECT admin, 'wr-admin@example.test' FROM ids
UNION ALL SELECT other_admin, 'wr-other@example.test' FROM ids;

INSERT INTO user_profiles (id, tenant_id, role, email)
SELECT admin, studio, ARRAY['tenant_admin'], 'wr-admin@example.test' FROM ids
UNION ALL SELECT other_admin, other_studio, ARRAY['tenant_admin'], 'wr-other@example.test' FROM ids
ON CONFLICT (id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, role = EXCLUDED.role, email = EXCLUDED.email;

CREATE FUNCTION pg_temp.act_as(p_user uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, false);
  SELECT set_config('request.jwt.claim.sub', p_user::text, false);
$$;

CREATE FUNCTION pg_temp.error_of(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RETURN SQLERRM;
END;
$$;

DO $$
DECLARE
  v ids%ROWTYPE;
  v_rows jsonb;
  v_res jsonb;
  v_sum record;
  v_a uuid;
  v_b uuid;
  v_c uuid;
  v_err text;
  v_count int;
  v_batch uuid;
BEGIN
  SELECT * INTO v FROM ids;
  PERFORM pg_temp.act_as(v.admin);

  v_rows := jsonb_build_array(
    jsonb_build_object('kind', 'income', 'date', '2025-02-01', 'amount_minor', 10000, 'name', 'Client A', 'fingerprint', 'ok1', 'extra', '[]'::jsonb),
    -- No date we can read.
    jsonb_build_object('kind', 'income', 'amount_minor', 45000, 'name', 'Client B', 'payment_method', 'Cash',
      'fingerprint', 'w-a', 'extra', '[]'::jsonb,
      'waiting', jsonb_build_object('needs', jsonb_build_array('date'), 'date_reason', 'no_date', 'row_number', 3,
        'cells', jsonb_build_array(jsonb_build_object('label', 'Date', 'value', 'end of Feb'),
                                   jsonb_build_object('label', 'Amount', 'value', '450')))),
    -- No type and no amount.
    jsonb_build_object('date', '2025-02-03', 'name', 'Print shop', 'fingerprint', 'w-b', 'extra', '[]'::jsonb,
      'waiting', jsonb_build_object('needs', jsonb_build_array('type', 'amount'), 'row_number', 4, 'cells', '[]'::jsonb)),
    -- No date, to be left out.
    jsonb_build_object('kind', 'income', 'amount_minor', 300, 'fingerprint', 'w-c', 'extra', '[]'::jsonb,
      'waiting', jsonb_build_object('needs', jsonb_build_array('date'), 'row_number', 5, 'cells', '[]'::jsonb))
  );

  -- 1. The sheet comes in: one income row, three waiting rows, nothing refused.
  v_res := import_finance_rows('book.xlsx', 'Entries', 'fpw', '{}', v_rows);
  IF (v_res->>'income')::int <> 1 OR (v_res->>'waiting')::int <> 3 THEN
    RAISE EXCEPTION 'FAIL import with waiting rows: %', v_res;
  END IF;
  v_batch := (v_res->>'batch_id')::uuid;
  SELECT * INTO v_sum FROM get_finance_summary('2025-01-01', '2025-12-31');
  IF v_sum.net_revenue_minor <> 10000 OR v_sum.net_expenses_minor <> 0 THEN
    RAISE EXCEPTION 'FAIL waiting rows counted in totals: revenue %, expenses %', v_sum.net_revenue_minor, v_sum.net_expenses_minor;
  END IF;
  IF (SELECT cells->0->>'value' FROM import_waiting_rows WHERE fingerprint = 'w-a') <> 'end of Feb' THEN
    RAISE EXCEPTION 'FAIL full row from the sheet not kept';
  END IF;
  RAISE NOTICE 'ok  rows with no date, type or amount come in waiting and count nowhere';

  -- 2. Importing the same sheet again adds nothing twice.
  v_res := import_finance_rows('book.xlsx', 'Entries', 'fpw', '{}', v_rows);
  IF (v_res->>'income')::int <> 0 OR (v_res->>'waiting')::int <> 0 OR (v_res->>'skipped')::int <> 4 THEN
    RAISE EXCEPTION 'FAIL re-import: %', v_res;
  END IF;
  RAISE NOTICE 'ok  importing the same sheet again adds nothing twice';

  SELECT id INTO v_a FROM import_waiting_rows WHERE fingerprint = 'w-a' AND batch_id = v_batch;
  SELECT id INTO v_b FROM import_waiting_rows WHERE fingerprint = 'w-b' AND batch_id = v_batch;
  SELECT id INTO v_c FROM import_waiting_rows WHERE fingerprint = 'w-c' AND batch_id = v_batch;

  -- 3. Another studio can neither see nor fill them in.
  PERFORM pg_temp.act_as(v.other_admin);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_count FROM import_waiting_rows;
  RESET ROLE;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL other studio sees % waiting rows', v_count; END IF;
  v_err := pg_temp.error_of(format('SELECT complete_import_waiting_rows(%L::jsonb)',
    jsonb_build_array(jsonb_build_object('id', v_a, 'date', '2025-02-27'))));
  IF v_err IS NULL OR v_err NOT LIKE '%not found%' THEN RAISE EXCEPTION 'FAIL other studio filled in a row: %', v_err; END IF;
  PERFORM pg_temp.act_as(v.admin);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO v_count FROM import_waiting_rows;
  RESET ROLE;
  IF v_count <> 3 THEN RAISE EXCEPTION 'FAIL admin sees % waiting rows', v_count; END IF;
  RAISE NOTICE 'ok  waiting rows are private to the studio';

  -- 4. Filling in: only what was missing is taken; the rest stays as the sheet had it.
  v_res := complete_import_waiting_rows(jsonb_build_array(
    jsonb_build_object('id', v_a, 'date', '2025-02-27', 'amount_minor', 1, 'fingerprint', 'filled-a'),
    jsonb_build_object('id', v_b, 'kind', 'expense', 'amount_minor', -2500, 'category_name', 'Other')
  ));
  IF (v_res->>'income')::int <> 1 OR (v_res->>'expenses')::int <> 1 THEN
    RAISE EXCEPTION 'FAIL fill in: %', v_res;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM imported_income WHERE fingerprint = 'filled-a' AND income_date = '2025-02-27'
                 AND amount_minor = 45000 AND payment_method = 'Cash' AND batch_id = v_batch) THEN
    RAISE EXCEPTION 'FAIL filled-in income row wrong';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM expenses WHERE import_batch_id = v_batch AND total_amount_minor = 2500
                 AND expense_date = '2025-02-03' AND supplier_name = 'Print shop') THEN
    RAISE EXCEPTION 'FAIL filled-in expense row wrong';
  END IF;
  SELECT * INTO v_sum FROM get_finance_summary('2025-01-01', '2025-12-31');
  IF v_sum.net_revenue_minor <> 55000 OR v_sum.net_expenses_minor <> 2500 THEN
    RAISE EXCEPTION 'FAIL totals after filling in: revenue %, expenses %', v_sum.net_revenue_minor, v_sum.net_expenses_minor;
  END IF;
  IF (SELECT income_count FROM finance_import_batches WHERE id = v_batch) <> 2 THEN
    RAISE EXCEPTION 'FAIL batch income count not updated';
  END IF;
  v_err := pg_temp.error_of(format('SELECT complete_import_waiting_rows(%L::jsonb)',
    jsonb_build_array(jsonb_build_object('id', v_a, 'date', '2025-02-27'))));
  IF v_err IS NULL OR v_err NOT LIKE '%already done%' THEN RAISE EXCEPTION 'FAIL row filled in twice: %', v_err; END IF;
  RAISE NOTICE 'ok  filling in turns rows into income or expenses, once';

  -- 5. The corrected sheet, imported later, doesn't add the filled-in row again.
  v_res := import_finance_rows('book-fixed.xlsx', 'Entries', 'fpw2', '{}', jsonb_build_array(
    jsonb_build_object('kind', 'income', 'date', '2025-02-27', 'amount_minor', 45000, 'name', 'Client B', 'fingerprint', 'filled-a', 'extra', '[]'::jsonb)));
  IF (v_res->>'skipped')::int <> 1 THEN RAISE EXCEPTION 'FAIL corrected sheet added the row again: %', v_res; END IF;
  RAISE NOTICE 'ok  the corrected sheet doesn''t add a filled-in row twice';

  -- 6. A future date can't be filled in.
  v_err := pg_temp.error_of(format('SELECT complete_import_waiting_rows(%L::jsonb)',
    jsonb_build_array(jsonb_build_object('id', v_c, 'date', '2099-01-01'))));
  IF v_err IS NULL OR v_err NOT LIKE '%future%' THEN RAISE EXCEPTION 'FAIL future date accepted: %', v_err; END IF;

  -- 7. Leaving a row out: it stops waiting, and counts nowhere.
  IF leave_out_import_waiting_rows(ARRAY[v_c]) <> 1 THEN RAISE EXCEPTION 'FAIL leave out'; END IF;
  IF EXISTS (SELECT 1 FROM import_waiting_rows WHERE batch_id = v_batch AND done_at IS NULL) THEN
    RAISE EXCEPTION 'FAIL rows still waiting';
  END IF;
  RAISE NOTICE 'ok  rows can be left out';

  -- 8. Undo takes it all away: income, expense (corrected) and waiting rows.
  PERFORM undo_finance_import(v_batch);
  IF EXISTS (SELECT 1 FROM import_waiting_rows WHERE batch_id = v_batch) THEN
    RAISE EXCEPTION 'FAIL waiting rows left after undo';
  END IF;
  SELECT * INTO v_sum FROM get_finance_summary('2025-01-01', '2025-12-31');
  IF v_sum.net_revenue_minor <> 0 OR v_sum.net_expenses_minor <> 0 THEN
    RAISE EXCEPTION 'FAIL totals after undo: revenue %, expenses %', v_sum.net_revenue_minor, v_sum.net_expenses_minor;
  END IF;
  RAISE NOTICE 'ok  undo removes waiting rows and what they became';
END;
$$;
