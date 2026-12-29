-- The comment on a receipt, and "Email me every receipt" (owner, 29 Dec 2026).
--
-- * payments.document_comment / imported_income.receipt_comment: what the receipt says it is for,
--   when the studio changed the wording it starts with (packages/shared/src/receiptComment.ts).
--   NULL (every row today) = the wording it starts with.
-- * save_imported_income_comment(): saves it on an imported row as it is typed, until its receipt is
--   made. After that the document is a legal record and the comment stays. (A payment is
--   append-only for everyone signed in, so its comment is saved by admin-resend-document.)
-- * tenants.email_every_receipt: the studio's own managers are emailed each receipt as it is made.
--   On for everyone. (receipt_email_studio stays as it is: it only remembered a tick.)
--
-- Additive: new columns, one new function. No saved record is changed.

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS document_comment TEXT
    CONSTRAINT payments_document_comment_length CHECK (char_length(document_comment) <= 200);
COMMENT ON COLUMN public.payments.document_comment IS
  'What this payment''s receipt says it is for, in the studio''s own words. NULL: the wording it starts with.';

ALTER TABLE public.imported_income
  ADD COLUMN IF NOT EXISTS receipt_comment TEXT
    CONSTRAINT imported_income_receipt_comment_length CHECK (char_length(receipt_comment) <= 200);
COMMENT ON COLUMN public.imported_income.receipt_comment IS
  'What this row''s receipt will say it is for, in the studio''s own words. NULL: the wording it starts with.';

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS email_every_receipt BOOLEAN NOT NULL DEFAULT true;
COMMENT ON COLUMN public.tenants.email_every_receipt IS
  'Finance: "Email me every receipt". Off: receipts made from then on aren''t emailed to the studio''s managers on their own.';
GRANT SELECT (email_every_receipt) ON TABLE public.tenants TO authenticated;

CREATE FUNCTION public.save_imported_income_comment(p_income_id UUID, p_comment TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := client_import_admin_tenant();
BEGIN
  UPDATE imported_income
  SET receipt_comment = NULLIF(left(btrim(regexp_replace(coalesce(p_comment, ''), '\s+', ' ', 'g')), 200), '')
  WHERE id = p_income_id AND tenant_id = v_tenant_id AND payment_id IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No income row waiting for its receipt';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.save_imported_income_comment(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_imported_income_comment(UUID, TEXT) TO authenticated;
