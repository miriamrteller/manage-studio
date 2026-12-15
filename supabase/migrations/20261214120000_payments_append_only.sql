-- =============================================================================
-- Payments are append-only for everyone who signs in.
--
-- Before: payments_admin_all (and payments_super_admin) were FOR ALL policies, so a
-- studio admin's sign-in passed RLS for UPDATE and DELETE on their studio's payments.
-- The May 25 grants migration meant payments to be immutable for signed-in users
-- (SELECT only), but nothing revoked the UPDATE/DELETE rights that Supabase's older
-- default privileges gave anon and authenticated on tables made back then, and the
-- FOR ALL policies were never narrowed to match. Only the audit log recorded changes.
--
-- After, three layers, each enough on its own:
--   1. Table rights: anon and authenticated can't INSERT, UPDATE, DELETE or TRUNCATE.
--   2. RLS: studio admins and the platform owner get SELECT policies only.
--   3. Trigger: a signed-in caller can never UPDATE or DELETE a payment, by any route
--      (including a SECURITY DEFINER function they call). Server code (service role)
--      may still move a payment through its life (pending -> succeeded/failed,
--      provider refs, tax document fields, refund totals), but nobody can change who
--      paid, which studio, what for, or how much. A service-role DELETE is allowed
--      only for a row with no tax document and no legal hold (send-imported-receipts
--      takes back a payment it made seconds earlier when it loses a race).
--
-- Corrections and refunds are new rows: process-refund already inserts a
-- charge_type 'refund' row with a negative total that points at the original
-- (refunds_payment_id); 'adjustment' rows work the same way.
-- =============================================================================

-- 1. Table rights ------------------------------------------------------------
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.payments FROM anon, authenticated;

-- 2. RLS: read-only policies for admins and the platform owner -----------------
DROP POLICY IF EXISTS payments_admin_all   ON public.payments;
DROP POLICY IF EXISTS payments_super_admin ON public.payments;

CREATE POLICY payments_admin_select ON public.payments
  FOR SELECT
  USING (((tenant_id = get_my_tenant_id()) AND (EXISTS ( SELECT 1
   FROM user_profiles
  WHERE ((user_profiles.id = (select auth.uid())) AND ('tenant_admin'::text = ANY (user_profiles.role)))))));

CREATE POLICY payments_super_admin_select ON public.payments
  FOR SELECT
  USING (is_super_admin());

-- 3. Trigger -------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_payments_append_only()
RETURNS TRIGGER LANGUAGE plpgsql
SET search_path = public AS $$
DECLARE
  v_jwt_role TEXT := coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'role';
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    RAISE EXCEPTION 'payments are append-only: TRUNCATE is not allowed'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Anyone signed in (studio admin, client, platform owner), directly or through a
  -- definer function they called: never.
  IF current_user IN ('anon', 'authenticated') OR v_jwt_role IN ('anon', 'authenticated') THEN
    RAISE EXCEPTION 'payments are append-only: record a refund or adjustment as a new payment instead'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.external_document_id IS NULL
       AND OLD.invoice_issued_at IS NULL
       AND OLD.document_pdf_path IS NULL
       AND NOT OLD.legal_hold THEN
      RETURN OLD;  -- server takes back a payment no document was issued for
    END IF;
    RAISE EXCEPTION 'payments are append-only: a payment with a tax document or legal hold cannot be deleted'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- UPDATE by server code: the payment's life may move on; the money facts may not.
  IF NEW.id                  IS DISTINCT FROM OLD.id
  OR NEW.tenant_id           IS DISTINCT FROM OLD.tenant_id
  OR NEW.account_id          IS DISTINCT FROM OLD.account_id
  OR NEW.person_id           IS DISTINCT FROM OLD.person_id
  OR NEW.offering_id         IS DISTINCT FROM OLD.offering_id
  OR NEW.engagement_id       IS DISTINCT FROM OLD.engagement_id
  OR NEW.billing_account_id  IS DISTINCT FROM OLD.billing_account_id
  OR NEW.charge_type         IS DISTINCT FROM OLD.charge_type
  OR NEW.provider            IS DISTINCT FROM OLD.provider
  OR NEW.pretax_amount_minor IS DISTINCT FROM OLD.pretax_amount_minor
  OR NEW.vat_rate            IS DISTINCT FROM OLD.vat_rate
  OR NEW.vat_amount_minor    IS DISTINCT FROM OLD.vat_amount_minor
  OR NEW.total_amount_minor  IS DISTINCT FROM OLD.total_amount_minor
  OR NEW.currency            IS DISTINCT FROM OLD.currency
  OR NEW.refunds_payment_id  IS DISTINCT FROM OLD.refunds_payment_id
  OR NEW.created_by          IS DISTINCT FROM OLD.created_by
  OR NEW.created_at          IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'payments are append-only: who paid, what for and how much cannot change; record an adjustment instead'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.protect_payments_append_only() IS
  'Payments are append-only: signed-in callers never update or delete; server code may only move status, provider refs, document and refund fields. Corrections are new refund/adjustment rows.';

DROP TRIGGER IF EXISTS payments_append_only ON public.payments;
CREATE TRIGGER payments_append_only
  BEFORE UPDATE OR DELETE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.protect_payments_append_only();

DROP TRIGGER IF EXISTS payments_no_truncate ON public.payments;
CREATE TRIGGER payments_no_truncate
  BEFORE TRUNCATE ON public.payments
  FOR EACH STATEMENT EXECUTE FUNCTION public.protect_payments_append_only();

-- The function is a trigger only; nobody calls it directly.
REVOKE EXECUTE ON FUNCTION public.protect_payments_append_only() FROM PUBLIC, anon, authenticated;
