-- Expenses keep the VAT printed on the receipt (owner, 23 Dec 2026: "the VAT needs to be
-- separated so the licensed dealer can record it").
--
-- Until now expenses were gross-only: create_expense refused any VAT and pretax had to equal
-- the total. From now on the studio may enter the VAT shown on the receipt (typed, or read from
-- a receipt photo). The total stays what was paid, so every total and profit figure is unchanged:
--   total_amount_minor = pretax_amount_minor + vat_amount_minor   (as the table already checks)
-- VAT is optional (0 when the receipt shows none) and is never worked out by the app.
-- [[ACCOUNTANT: confirm]] how exempt dealers treat it and what a licensed dealer may claim back.

-- A correction reverses an expense, so its VAT is zero or negative (expenses_correction_sign
-- already says so). The old column check (VAT >= 0) blocked that; corrections had no VAT before.
ALTER TABLE expenses DROP CONSTRAINT IF EXISTS expenses_vat_amount_minor_check;
ALTER TABLE expenses ADD CONSTRAINT expenses_vat_sign CHECK (
  corrects_expense_id IS NOT NULL OR (vat_amount_minor >= 0 AND pretax_amount_minor >= 0)
);

COMMENT ON TABLE expenses IS
  'Immutable expense rows. total_amount_minor is what was paid; vat_amount_minor is the VAT printed on the receipt (0 if none); pretax_amount_minor = total - VAT.';

CREATE OR REPLACE FUNCTION public.create_expense(
  p_expense_id            UUID,
  p_category_id           UUID,
  p_description           TEXT,
  p_pretax_amount_minor   INT,
  p_vat_amount_minor      INT,
  p_total_amount_minor    INT,
  p_currency              TEXT,
  p_supplier_name         TEXT,
  p_supplier_vat_number   TEXT,
  p_receipt_storage_path  TEXT,
  p_expense_date          DATE,
  p_corrects_expense_id   UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id       UUID;
  v_currency        TEXT;
  v_today           DATE;
  v_receipt_pattern TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = auth.uid()
      AND ('tenant_admin' = ANY(role) OR 'super_admin' = ANY(role))
  ) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  v_tenant_id := get_my_tenant_id();
  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Tenant not found';
  END IF;

  IF EXISTS (SELECT 1 FROM expenses WHERE id = p_expense_id) THEN
    RAISE EXCEPTION 'expense id already exists';
  END IF;

  IF char_length(trim(p_description)) < 1 OR char_length(p_description) > 500 THEN
    RAISE EXCEPTION 'description must be 1-500 characters';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM expense_categories
    WHERE id = p_category_id AND tenant_id = v_tenant_id AND is_active = true
  ) THEN
    RAISE EXCEPTION 'invalid or inactive expense category';
  END IF;

  SELECT t.currency INTO v_currency
  FROM tenants t
  WHERE t.id = v_tenant_id;

  IF p_currency IS DISTINCT FROM v_currency THEN
    RAISE EXCEPTION 'currency must match tenant currency';
  END IF;

  v_today := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
  IF p_expense_date > v_today THEN
    RAISE EXCEPTION 'expense_date cannot be in the future';
  END IF;

  IF p_corrects_expense_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM expenses
      WHERE id = p_corrects_expense_id AND tenant_id = v_tenant_id
    ) THEN
      RAISE EXCEPTION 'corrects_expense_id not found for tenant';
    END IF;
    IF p_description NOT LIKE '[Correction]%' THEN
      RAISE EXCEPTION 'correction description must start with [Correction]';
    END IF;
    IF p_pretax_amount_minor > 0 OR p_vat_amount_minor > 0 OR p_total_amount_minor > 0 THEN
      RAISE EXCEPTION 'correction amounts must be zero or negative';
    END IF;
  ELSE
    IF p_total_amount_minor <= 0 THEN
      RAISE EXCEPTION 'expense amount must be positive';
    END IF;
    IF p_vat_amount_minor < 0 OR p_pretax_amount_minor < 0 THEN
      RAISE EXCEPTION 'vat must be between zero and the total';
    END IF;
  END IF;

  IF p_pretax_amount_minor + p_vat_amount_minor <> p_total_amount_minor THEN
    RAISE EXCEPTION 'pretax plus vat must equal the total';
  END IF;

  IF p_receipt_storage_path IS NOT NULL THEN
    v_receipt_pattern := v_tenant_id::text || '/' || p_expense_id::text || '/receipt.';
    IF left(p_receipt_storage_path, length(v_receipt_pattern)) <> v_receipt_pattern THEN
      RAISE EXCEPTION 'invalid receipt_storage_path';
    END IF;
  END IF;

  INSERT INTO expenses (
    id, tenant_id, category_id, description,
    pretax_amount_minor, vat_amount_minor, total_amount_minor, currency,
    supplier_name, supplier_vat_number, receipt_storage_path,
    expense_date, corrects_expense_id, created_by
  ) VALUES (
    p_expense_id, v_tenant_id, p_category_id, trim(p_description),
    p_pretax_amount_minor, p_vat_amount_minor, p_total_amount_minor, p_currency,
    NULLIF(trim(p_supplier_name), ''), NULLIF(trim(p_supplier_vat_number), ''),
    p_receipt_storage_path, p_expense_date, p_corrects_expense_id, auth.uid()
  );

  INSERT INTO audit_log (
    tenant_id, actor_id, action, entity_type, entity_id
  ) VALUES (
    v_tenant_id, auth.uid(), 'CREATE', 'expenses', p_expense_id
  );

  RETURN p_expense_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_expense(
  UUID, UUID, TEXT, INT, INT, INT, TEXT, TEXT, TEXT, TEXT, DATE, UUID
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_expense(
  UUID, UUID, TEXT, INT, INT, INT, TEXT, TEXT, TEXT, TEXT, DATE, UUID
) TO authenticated;
