-- =============================================================================
-- Nothing in a sheet ever stops an import (owner, 24 Dec 2026: "you need to be
-- able to upload anything, you should never block the upload" and "never get
-- stuck on the date or something").
--
-- A money row with no readable date, no amount, or no income/expense type used to
-- be left out of the import. It now comes in as a WAITING row: kept with the full
-- row from the sheet, shown on the import page under "Still to do", and turned
-- into income or an expense only when the studio fills in what's missing. Until
-- then it counts nowhere (totals, reports, receipts), so the money figures stay
-- right.
--
-- * import_waiting_rows: the waiting rows, per import batch.
-- * finance_import_row(): one row in, as before (income, expense, receipt). The
--   import and "fill in" both use it, so the rule is written once.
-- * import_finance_rows: same signature. A row carrying "waiting" is kept as a
--   waiting row; a waiting row already imported (same sheet text) is skipped.
-- * complete_import_waiting_rows / leave_out_import_waiting_rows: the studio
--   fills rows in (several at once) or leaves them out.
-- * Undoing an import removes its waiting rows too.
--
-- ADDITIVE: new table and functions; import_finance_rows keeps its signature and
-- does exactly what it did for every complete row.
-- =============================================================================

CREATE TABLE import_waiting_rows (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  batch_id      UUID        NOT NULL REFERENCES finance_import_batches(id) ON DELETE CASCADE,
  row_number    INT         CHECK (row_number IS NULL OR row_number > 0),
  needs         TEXT[]      NOT NULL CHECK (cardinality(needs) > 0 AND needs <@ ARRAY['type', 'date', 'amount']::text[]),
  date_reason   TEXT        CHECK (date_reason IS NULL OR date_reason IN ('no_date', 'future_date')),
  row_data      JSONB       NOT NULL CHECK (jsonb_typeof(row_data) = 'object'),
  cells         JSONB       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(cells) = 'array'),
  fingerprint   TEXT        NOT NULL CHECK (char_length(fingerprint) BETWEEN 1 AND 128),
  outcome       TEXT        CHECK (outcome IS NULL OR outcome IN ('income', 'expense', 'matched', 'skipped', 'left_out')),
  done_at       TIMESTAMPTZ,
  done_by       UUID        REFERENCES user_profiles(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((done_at IS NULL) = (outcome IS NULL))
);

CREATE INDEX idx_import_waiting_rows_open ON import_waiting_rows(tenant_id, created_at) WHERE done_at IS NULL;
CREATE INDEX idx_import_waiting_rows_batch ON import_waiting_rows(batch_id);
CREATE INDEX idx_import_waiting_rows_fp ON import_waiting_rows(tenant_id, fingerprint);
CREATE INDEX idx_import_waiting_rows_done_by ON import_waiting_rows(done_by);

COMMENT ON TABLE import_waiting_rows IS
  'Money rows from a studio''s sheet that still need a type, date or amount. Shown on the import page; counted nowhere until filled in (then they become imported_income or expenses rows of the same batch).';
COMMENT ON COLUMN import_waiting_rows.row_data IS 'The row as the import page read it (payer, method, job, receipt, category, extra...), without the missing values.';
COMMENT ON COLUMN import_waiting_rows.cells IS 'Every column of the sheet row, [{"label": sheet column name, "value": text}], so the studio sees the full row.';

ALTER TABLE import_waiting_rows ENABLE ROW LEVEL SECURITY;

CREATE POLICY import_waiting_rows_admin_read ON import_waiting_rows
  FOR SELECT TO authenticated
  USING (
    tenant_id = get_my_tenant_id()
    AND EXISTS (SELECT 1 FROM user_profiles WHERE id = (SELECT auth.uid()) AND 'tenant_admin' = ANY(role))
  );

CREATE POLICY import_waiting_rows_super_admin ON import_waiting_rows
  FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM user_profiles WHERE id = (SELECT auth.uid()) AND 'super_admin' = ANY(role)));

GRANT SELECT ON import_waiting_rows TO authenticated;

-- -----------------------------------------------------------------------------
-- One complete money row into a batch. Returns what happened to it:
-- 'income' | 'expense' | 'expense_new_category' | 'matched' | 'skipped'.
-- Internal: called only by import_finance_rows and complete_import_waiting_rows.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finance_import_row(
  p_tenant_id UUID,
  p_uid       UUID,
  p_batch_id  UUID,
  p_row       JSONB,
  p_label     TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_currency     TEXT;
  v_today        DATE;
  v_kind         TEXT;
  v_date         DATE;
  v_amount       BIGINT;
  v_name         TEXT;
  v_email        TEXT;
  v_fp           TEXT;
  v_extra        JSONB;
  v_desc         TEXT;
  v_category_id  UUID;
  v_cat_name     TEXT;
  v_match_id     UUID;
  v_book         TEXT;
  v_number       TEXT;
  v_new_cat      BOOLEAN := false;
  v_sort         INT;
BEGIN
  SELECT t.currency INTO v_currency FROM tenants t WHERE t.id = p_tenant_id;
  v_today := (now() AT TIME ZONE 'Asia/Jerusalem')::date;

  v_kind := p_row->>'kind';
  IF v_kind IS NULL OR v_kind NOT IN ('income', 'expense', 'receipt') THEN
    RAISE EXCEPTION '%: kind must be income, expense or receipt', p_label;
  END IF;

  BEGIN
    v_date := (p_row->>'date')::date;
    v_amount := (p_row->>'amount_minor')::bigint;
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION '%: invalid date or amount', p_label;
  END;
  IF v_date IS NULL OR v_amount IS NULL THEN
    RAISE EXCEPTION '%: date and amount are required', p_label;
  END IF;
  IF v_date > v_today THEN
    RAISE EXCEPTION '%: date is in the future', p_label;
  END IF;

  v_fp := left(nullif(trim(p_row->>'fingerprint'), ''), 128);
  IF v_fp IS NULL THEN
    RAISE EXCEPTION '%: fingerprint is required', p_label;
  END IF;

  v_name  := left(nullif(trim(p_row->>'name'), ''), 200);
  -- Payer email (income / receipt): kept only when it looks like an address.
  v_email := lower(left(nullif(trim(p_row->>'email'), ''), 320));
  IF v_email IS NOT NULL AND v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    v_email := NULL;
  END IF;
  v_desc  := nullif(trim(p_row->>'description'), '');
  v_book  := left(nullif(trim(p_row->>'receipt_book'), ''), 50);
  v_number := left(nullif(trim(p_row->>'receipt_number'), ''), 50);
  v_extra := CASE WHEN jsonb_typeof(p_row->'extra') = 'array' THEN p_row->'extra' ELSE '[]'::jsonb END;

  IF v_kind = 'expense' THEN
    IF v_amount <= 0 OR v_amount > 2147483647 THEN
      RAISE EXCEPTION '%: expense amount must be positive', p_label;
    END IF;

    -- Already imported (and not undone)? Skip.
    IF EXISTS (
      SELECT 1 FROM expenses e
      JOIN finance_import_batches b ON b.id = e.import_batch_id
      WHERE e.tenant_id = p_tenant_id AND e.import_fingerprint = v_fp AND b.undone_at IS NULL
    ) THEN
      RETURN 'skipped';
    END IF;

    v_category_id := NULL;
    IF nullif(p_row->>'category_id', '') IS NOT NULL THEN
      SELECT id INTO v_category_id FROM expense_categories
      WHERE id = (p_row->>'category_id')::uuid AND tenant_id = p_tenant_id AND is_active;
      IF v_category_id IS NULL THEN
        RAISE EXCEPTION '%: invalid or inactive expense category', p_label;
      END IF;
    ELSE
      v_cat_name := left(nullif(trim(p_row->>'category_name'), ''), 100);
      IF v_cat_name IS NULL THEN
        RAISE EXCEPTION '%: expense category is required', p_label;
      END IF;
      SELECT id INTO v_category_id FROM expense_categories
      WHERE tenant_id = p_tenant_id AND lower(name) = lower(v_cat_name)
      ORDER BY is_active DESC, sort_order LIMIT 1;
      IF v_category_id IS NOT NULL THEN
        -- A hidden category with this name: show it again rather than add a twin.
        UPDATE expense_categories SET is_active = true, updated_at = now()
        WHERE id = v_category_id AND NOT is_active;
      ELSE
        SELECT coalesce(max(sort_order), 0) + 1 INTO v_sort FROM expense_categories WHERE tenant_id = p_tenant_id;
        INSERT INTO expense_categories (tenant_id, name, sort_order)
        VALUES (p_tenant_id, v_cat_name, v_sort)
        RETURNING id INTO v_category_id;
        v_new_cat := true;
      END IF;
    END IF;

    INSERT INTO expenses (
      id, tenant_id, category_id, description,
      pretax_amount_minor, vat_amount_minor, total_amount_minor, currency,
      supplier_name, expense_date, created_by,
      import_batch_id, import_extra, import_fingerprint
    ) VALUES (
      gen_random_uuid(), p_tenant_id, v_category_id,
      left(coalesce(v_desc, v_name, 'Imported expense'), 500),
      v_amount, 0, v_amount, v_currency,
      v_name, v_date, p_uid,
      p_batch_id,
      v_extra
        || CASE WHEN nullif(trim(p_row->>'payment_method'), '') IS NOT NULL
             THEN jsonb_build_array(jsonb_build_object('label', 'payment_method', 'value', trim(p_row->>'payment_method')))
             ELSE '[]'::jsonb END
        || CASE WHEN nullif(trim(p_row->>'job_name'), '') IS NOT NULL
             THEN jsonb_build_array(jsonb_build_object('label', 'job_name', 'value', trim(p_row->>'job_name')))
             ELSE '[]'::jsonb END
        || CASE WHEN nullif(p_row->>'original_amount_minor', '') IS NOT NULL
             THEN jsonb_build_array(jsonb_build_object(
               'label', 'original_amount',
               'value', concat_ws(' ', p_row->>'original_amount_minor', p_row->>'original_currency', p_row->>'exchange_rate')))
             ELSE '[]'::jsonb END,
      v_fp
    );
    RETURN CASE WHEN v_new_cat THEN 'expense_new_category' ELSE 'expense' END;
  END IF;

  -- income / receipt
  IF v_amount = 0 THEN
    RAISE EXCEPTION '%: amount cannot be zero', p_label;
  END IF;

  IF EXISTS (SELECT 1 FROM imported_income WHERE tenant_id = p_tenant_id AND fingerprint = v_fp) THEN
    RETURN 'skipped';
  END IF;

  IF v_kind = 'receipt' THEN
    -- Same receipt already on file? Skip.
    IF v_number IS NOT NULL AND EXISTS (
      SELECT 1 FROM imported_income
      WHERE tenant_id = p_tenant_id AND receipt_number = v_number
        AND receipt_book IS NOT DISTINCT FROM v_book
    ) THEN
      RETURN 'skipped';
    END IF;

    v_match_id := NULL;
    SELECT id INTO v_match_id FROM imported_income
    WHERE tenant_id = p_tenant_id AND income_date = v_date AND amount_minor = v_amount
      AND receipt_number IS NULL AND receipt_book IS NULL
      AND v_name IS NOT NULL AND lower(trim(payer_name)) = lower(v_name)
    ORDER BY created_at, id LIMIT 1;

    IF v_match_id IS NULL THEN
      -- No name match: take the only income row with this date and amount.
      SELECT min(id::text)::uuid INTO v_match_id FROM imported_income
      WHERE tenant_id = p_tenant_id AND income_date = v_date AND amount_minor = v_amount
        AND receipt_number IS NULL AND receipt_book IS NULL
      HAVING count(*) = 1;
    END IF;

    IF v_match_id IS NOT NULL THEN
      UPDATE imported_income
      SET receipt_book = v_book,
          receipt_number = v_number,
          receipt_batch_id = p_batch_id,
          receipt_extra = v_extra
            || CASE WHEN v_desc IS NOT NULL
                 THEN jsonb_build_array(jsonb_build_object('label', 'description', 'value', v_desc))
                 ELSE '[]'::jsonb END,
          payer_name = coalesce(payer_name, v_name),
          payer_email = coalesce(payer_email, v_email)
      WHERE id = v_match_id;
      RETURN 'matched';
    END IF;
  END IF;

  INSERT INTO imported_income (
    tenant_id, batch_id, income_date, amount_minor,
    original_amount_minor, original_currency, exchange_rate,
    payer_name, payer_email, payment_method, job_name, description,
    receipt_book, receipt_number, receipt_batch_id, extra, fingerprint
  ) VALUES (
    p_tenant_id, p_batch_id, v_date, v_amount,
    nullif(p_row->>'original_amount_minor', '')::bigint,
    nullif(upper(trim(p_row->>'original_currency')), ''),
    nullif(p_row->>'exchange_rate', '')::numeric,
    v_name,
    v_email,
    left(nullif(trim(p_row->>'payment_method'), ''), 100),
    left(nullif(trim(p_row->>'job_name'), ''), 200),
    left(v_desc, 1000),
    v_book, v_number,
    CASE WHEN v_kind = 'receipt' THEN p_batch_id END,
    v_extra, v_fp
  );
  RETURN 'income';
END;
$$;
REVOKE ALL ON FUNCTION public.finance_import_row(UUID, UUID, UUID, JSONB, TEXT) FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Keeps one waiting row. Returns false when the same sheet row is already waiting
-- or was already filled in (same studio, import not undone).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finance_import_keep_waiting(
  p_tenant_id UUID,
  p_batch_id  UUID,
  p_row       JSONB,
  p_label     TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_fp     TEXT := left(nullif(trim(p_row->>'fingerprint'), ''), 128);
  v_w      JSONB := p_row->'waiting';
  v_needs  TEXT[];
  v_rownum INT;
BEGIN
  IF v_fp IS NULL THEN
    RAISE EXCEPTION '%: fingerprint is required', p_label;
  END IF;
  IF jsonb_typeof(v_w->'needs') <> 'array' THEN
    RAISE EXCEPTION '%: waiting row must say what it needs', p_label;
  END IF;
  SELECT array_agg(DISTINCT n) INTO v_needs
  FROM jsonb_array_elements_text(v_w->'needs') n
  WHERE n IN ('type', 'date', 'amount');
  IF v_needs IS NULL THEN
    RAISE EXCEPTION '%: waiting row must say what it needs', p_label;
  END IF;

  IF EXISTS (
    SELECT 1 FROM import_waiting_rows w
    JOIN finance_import_batches b ON b.id = w.batch_id
    WHERE w.tenant_id = p_tenant_id AND w.fingerprint = v_fp AND b.undone_at IS NULL
      AND (w.outcome IS DISTINCT FROM 'left_out')
  ) THEN
    RETURN false;
  END IF;

  BEGIN
    v_rownum := nullif(v_w->>'row_number', '')::int;
  EXCEPTION WHEN others THEN
    v_rownum := NULL;
  END;

  INSERT INTO import_waiting_rows (tenant_id, batch_id, row_number, needs, date_reason, row_data, cells, fingerprint)
  VALUES (
    p_tenant_id, p_batch_id,
    CASE WHEN v_rownum > 0 THEN v_rownum END,
    v_needs,
    CASE WHEN v_w->>'date_reason' IN ('no_date', 'future_date') THEN v_w->>'date_reason' END,
    p_row - 'waiting',
    CASE WHEN jsonb_typeof(v_w->'cells') = 'array' THEN v_w->'cells' ELSE '[]'::jsonb END,
    v_fp
  );
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.finance_import_keep_waiting(UUID, UUID, JSONB, TEXT) FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- The import. Same signature and result as before, plus "waiting".
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.import_finance_rows(
  p_file_name         TEXT,
  p_sheet_name        TEXT,
  p_file_fingerprint  TEXT,
  p_mapping           JSONB,
  p_rows              JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid          UUID := auth.uid();
  v_tenant_id    UUID;
  v_batch_id     UUID;
  v_row          JSONB;
  v_idx          INT := 0;
  v_outcome      TEXT;
  v_income       INT := 0;
  v_expense      INT := 0;
  v_matched      INT := 0;
  v_skipped      INT := 0;
  v_new_cats     INT := 0;
  v_waiting      INT := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = v_uid AND ('tenant_admin' = ANY(role) OR 'super_admin' = ANY(role))
  ) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  v_tenant_id := get_my_tenant_id();
  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Tenant not found';
  END IF;

  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'rows must be an array';
  END IF;
  IF jsonb_array_length(p_rows) = 0 THEN
    RAISE EXCEPTION 'no rows to import';
  END IF;
  IF jsonb_array_length(p_rows) > 10000 THEN
    RAISE EXCEPTION 'at most 10000 rows per import';
  END IF;

  INSERT INTO finance_import_batches (tenant_id, file_name, sheet_name, file_fingerprint, mapping, created_by)
  VALUES (
    v_tenant_id,
    left(coalesce(nullif(trim(p_file_name), ''), 'spreadsheet'), 255),
    left(nullif(trim(p_sheet_name), ''), 255),
    left(nullif(trim(p_file_fingerprint), ''), 128),
    coalesce(p_mapping, '{}'::jsonb),
    v_uid
  )
  RETURNING id INTO v_batch_id;

  FOR v_row IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    v_idx := v_idx + 1;
    IF jsonb_typeof(v_row) <> 'object' THEN
      RAISE EXCEPTION 'row %: must be an object', v_idx;
    END IF;

    IF jsonb_typeof(v_row->'waiting') = 'object' THEN
      IF public.finance_import_keep_waiting(v_tenant_id, v_batch_id, v_row, format('row %s', v_idx)) THEN
        v_waiting := v_waiting + 1;
      ELSE
        v_skipped := v_skipped + 1;
      END IF;
      CONTINUE;
    END IF;

    v_outcome := public.finance_import_row(v_tenant_id, v_uid, v_batch_id, v_row, format('row %s', v_idx));
    CASE v_outcome
      WHEN 'income' THEN v_income := v_income + 1;
      WHEN 'expense' THEN v_expense := v_expense + 1;
      WHEN 'expense_new_category' THEN v_expense := v_expense + 1; v_new_cats := v_new_cats + 1;
      WHEN 'matched' THEN v_matched := v_matched + 1;
      ELSE v_skipped := v_skipped + 1;
    END CASE;
  END LOOP;

  UPDATE finance_import_batches
  SET income_count = v_income, expense_count = v_expense,
      receipts_matched_count = v_matched, skipped_count = v_skipped
  WHERE id = v_batch_id;

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id)
  VALUES (v_tenant_id, v_uid, 'CREATE', 'finance_import_batches', v_batch_id);

  RETURN jsonb_build_object(
    'batch_id', v_batch_id,
    'income', v_income,
    'expenses', v_expense,
    'receipts_matched', v_matched,
    'skipped', v_skipped,
    'new_categories', v_new_cats,
    'waiting', v_waiting
  );
END;
$$;
REVOKE ALL ON FUNCTION public.import_finance_rows(TEXT, TEXT, TEXT, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.import_finance_rows(TEXT, TEXT, TEXT, JSONB, JSONB) TO authenticated;

-- -----------------------------------------------------------------------------
-- The studio fills in waiting rows, one or several at once.
-- p_items: [{"id", "kind"?, "date"?, "amount_minor"?, "category_name"?, "fingerprint"?}]
-- Only what the row needs is taken from the item; everything else stays as the sheet had it.
-- Returns {"income", "expenses", "receipts_matched", "skipped", "new_categories"}.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.complete_import_waiting_rows(p_items JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid       UUID := auth.uid();
  v_tenant_id UUID;
  v_item      JSONB;
  v_w         import_waiting_rows%ROWTYPE;
  v_row       JSONB;
  v_outcome   TEXT;
  v_label     TEXT;
  v_income    INT := 0;
  v_expense   INT := 0;
  v_matched   INT := 0;
  v_skipped   INT := 0;
  v_new_cats  INT := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = v_uid AND ('tenant_admin' = ANY(role) OR 'super_admin' = ANY(role))
  ) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  v_tenant_id := get_my_tenant_id();
  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Tenant not found';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'nothing to fill in';
  END IF;
  IF jsonb_array_length(p_items) > 1000 THEN
    RAISE EXCEPTION 'at most 1000 rows at once';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    SELECT w.* INTO v_w
    FROM import_waiting_rows w
    JOIN finance_import_batches b ON b.id = w.batch_id
    WHERE w.id = nullif(v_item->>'id', '')::uuid
      AND w.tenant_id = v_tenant_id AND w.done_at IS NULL AND b.undone_at IS NULL
    FOR UPDATE OF w;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'row not found or already done';
    END IF;
    v_label := format('row %s', coalesce(v_w.row_number::text, '?'));

    v_row := v_w.row_data;
    IF 'type' = ANY(v_w.needs) THEN
      v_row := v_row || jsonb_build_object('kind', v_item->>'kind');
    END IF;
    IF 'date' = ANY(v_w.needs) THEN
      v_row := v_row || jsonb_build_object('date', v_item->>'date');
    END IF;
    IF 'amount' = ANY(v_w.needs) THEN
      v_row := v_row || jsonb_build_object('amount_minor', v_item->'amount_minor');
    END IF;
    IF v_row->>'kind' = 'expense' THEN
      IF nullif(v_row->>'amount_minor', '') IS NOT NULL THEN
        v_row := v_row || jsonb_build_object('amount_minor', abs((v_row->>'amount_minor')::bigint));
      END IF;
      IF nullif(v_row->>'category_id', '') IS NULL AND nullif(trim(v_row->>'category_name'), '') IS NULL THEN
        v_row := v_row || jsonb_build_object('category_name', coalesce(nullif(trim(v_item->>'category_name'), ''), 'Other'));
      END IF;
    END IF;
    -- The fingerprint the row would have had with these values in the sheet, so importing the
    -- corrected sheet later doesn't add it twice.
    v_row := v_row || jsonb_build_object('fingerprint', coalesce(nullif(trim(v_item->>'fingerprint'), ''), v_w.fingerprint));

    v_outcome := public.finance_import_row(v_tenant_id, v_uid, v_w.batch_id, v_row, v_label);
    CASE v_outcome
      WHEN 'income' THEN v_income := v_income + 1;
      WHEN 'expense' THEN v_expense := v_expense + 1;
      WHEN 'expense_new_category' THEN v_expense := v_expense + 1; v_new_cats := v_new_cats + 1;
      WHEN 'matched' THEN v_matched := v_matched + 1;
      ELSE v_skipped := v_skipped + 1;
    END CASE;

    UPDATE import_waiting_rows
    SET done_at = now(), done_by = v_uid,
        outcome = CASE WHEN v_outcome = 'expense_new_category' THEN 'expense' ELSE v_outcome END
    WHERE id = v_w.id;

    UPDATE finance_import_batches
    SET income_count = income_count + CASE WHEN v_outcome = 'income' THEN 1 ELSE 0 END,
        expense_count = expense_count + CASE WHEN v_outcome LIKE 'expense%' THEN 1 ELSE 0 END,
        receipts_matched_count = receipts_matched_count + CASE WHEN v_outcome = 'matched' THEN 1 ELSE 0 END
    WHERE id = v_w.batch_id;
  END LOOP;

  RETURN jsonb_build_object(
    'income', v_income,
    'expenses', v_expense,
    'receipts_matched', v_matched,
    'skipped', v_skipped,
    'new_categories', v_new_cats
  );
END;
$$;
REVOKE ALL ON FUNCTION public.complete_import_waiting_rows(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_import_waiting_rows(JSONB) TO authenticated;

-- -----------------------------------------------------------------------------
-- The studio leaves waiting rows out. They stay listed as left out (not deleted),
-- and importing the same sheet again offers them again.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.leave_out_import_waiting_rows(p_ids UUID[])
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid       UUID := auth.uid();
  v_tenant_id UUID;
  v_count     INT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = v_uid AND ('tenant_admin' = ANY(role) OR 'super_admin' = ANY(role))
  ) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  v_tenant_id := get_my_tenant_id();

  UPDATE import_waiting_rows
  SET done_at = now(), done_by = v_uid, outcome = 'left_out'
  WHERE tenant_id = v_tenant_id AND id = ANY(coalesce(p_ids, '{}')) AND done_at IS NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.leave_out_import_waiting_rows(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.leave_out_import_waiting_rows(UUID[]) TO authenticated;

-- -----------------------------------------------------------------------------
-- Undoing an import takes its waiting rows away too (undo_finance_import already
-- removes the income and corrects the expenses that filled-in rows became).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.import_waiting_rows_follow_undo()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM import_waiting_rows WHERE batch_id = NEW.id;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.import_waiting_rows_follow_undo() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER trg_import_waiting_rows_follow_undo
  AFTER UPDATE OF undone_at ON finance_import_batches
  FOR EACH ROW
  WHEN (OLD.undone_at IS NULL AND NEW.undone_at IS NOT NULL)
  EXECUTE FUNCTION public.import_waiting_rows_follow_undo();
