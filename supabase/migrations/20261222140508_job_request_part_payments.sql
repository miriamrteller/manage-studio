-- =============================================================================
-- Part of a payment due, recorded by the studio (owner, 22 Dec 2026).
--
-- Before: recording less than a payment due (a project deposit or balance, a booking's
-- balance, a class card, a shop order) marked the whole request paid, so the rest left
-- Owed to you and the payments panel counted money that never came in.
--
-- Now record-job-payment calls record_job_request_part when less than the request was
-- paid. In one transaction it:
--   1. saves the payment (what was received; the receipt is for that amount);
--   2. marks the request paid for what was received, keeping what it was for in
--      original_amount_minor (quotes and agreements are not touched);
--   3. opens a new payment due for the rest (rest_of_request_id = the first one), same
--      label, due date and creator, so it shows in Owed to you, reminders and its own pay
--      link. A booking's rest follows the booking like its balance did.
-- The request row is locked first, so pressing Save twice cannot make two rests: the
-- second call finds the request paid and changes nothing.
--
-- What the customer gets is unchanged: the first part settles the request as a full
-- payment did (a deposit confirms, a class card starts, a shop or photo order is paid).
-- The rest is a plain payment due on the same booking or project; it is not linked to the
-- card or order, so cancelling it never cancels them.
-- =============================================================================

ALTER TABLE public.job_payment_requests
  ADD COLUMN IF NOT EXISTS original_amount_minor INT
    CONSTRAINT job_payment_requests_original_positive CHECK (original_amount_minor IS NULL OR original_amount_minor > 0),
  ADD COLUMN IF NOT EXISTS rest_of_request_id UUID REFERENCES public.job_payment_requests(id);

COMMENT ON COLUMN public.job_payment_requests.original_amount_minor IS
  'Paid in part: what this request asked for before part of it was recorded. amount_minor is then what was received.';
COMMENT ON COLUMN public.job_payment_requests.rest_of_request_id IS
  'This request is the rest of that one, after part of it was paid.';

CREATE INDEX IF NOT EXISTS idx_job_payment_requests_rest_of
  ON public.job_payment_requests(rest_of_request_id) WHERE rest_of_request_id IS NOT NULL;

-- Service role only (record-job-payment checks the studio admin first).
CREATE OR REPLACE FUNCTION public.record_job_request_part(
  p_request_id   UUID,
  p_amount_minor INT,
  p_method       TEXT,
  p_paid_at      TIMESTAMPTZ,
  p_description  TEXT,
  p_actor        UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req      job_payment_requests%ROWTYPE;
  v_eng      RECORD;
  v_account  UUID;
  v_payment  UUID;
  v_rest     UUID;
  v_rest_amt INT;
BEGIN
  SELECT * INTO v_req FROM job_payment_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'request_not_found');
  END IF;
  IF v_req.status NOT IN ('pending', 'sent') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_collectable', 'status', v_req.status);
  END IF;
  IF p_amount_minor IS NULL OR p_amount_minor <= 0 OR p_amount_minor >= v_req.amount_minor THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_a_part');
  END IF;
  v_rest_amt := v_req.amount_minor - p_amount_minor;

  SELECT id, person_id, offering_id, billing_account_id INTO v_eng
  FROM engagements WHERE id = v_req.engagement_id AND tenant_id = v_req.tenant_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'job_not_found');
  END IF;
  SELECT account_id INTO v_account FROM people WHERE id = v_eng.person_id;

  INSERT INTO payments (
    tenant_id, account_id, person_id, offering_id, engagement_id, billing_account_id,
    job_payment_request_id, charge_type, provider, provider_payment_ref, payment_method,
    pretax_amount_minor, vat_rate, vat_amount_minor, total_amount_minor, currency, status,
    paid_at, description, created_by, approved_by
  ) VALUES (
    v_req.tenant_id, v_account, v_eng.person_id, v_eng.offering_id, v_eng.id, v_eng.billing_account_id,
    v_req.id, 'initial', 'manual', 'manual_jpr_' || v_req.id || '_' || floor(extract(epoch FROM clock_timestamp()) * 1000)::BIGINT,
    p_method, 0, 0, 0, p_amount_minor, upper(v_req.currency), 'succeeded',
    p_paid_at, p_description, p_actor, p_actor
  )
  RETURNING id INTO v_payment;

  -- What was received; the discount lines stay as they were (they explain the original).
  PERFORM set_config('opalswift.applying_class_coupon', 'on', true);
  UPDATE job_payment_requests
     SET status = 'paid',
         payment_id = v_payment,
         paid_at = now(),
         original_amount_minor = COALESCE(original_amount_minor, amount_minor),
         amount_minor = p_amount_minor
   WHERE id = v_req.id;

  INSERT INTO job_payment_requests (
    tenant_id, engagement_id, label, amount_minor, currency, due_date, max_installments,
    created_by, rest_of_request_id
  ) VALUES (
    v_req.tenant_id, v_req.engagement_id, v_req.label, v_rest_amt, v_req.currency, v_req.due_date,
    v_req.max_installments, v_req.created_by, v_req.id
  )
  RETURNING id INTO v_rest;
  -- The rest is what is left after the discount already given: no discount comes off it again.
  UPDATE job_payment_requests
     SET amount_minor = v_rest_amt, list_amount_minor = NULL, discount_lines = '[]'::jsonb, coupon_id = NULL
   WHERE id = v_rest;
  PERFORM set_config('opalswift.applying_class_coupon', 'off', true);

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, after_state)
  VALUES (v_req.tenant_id, p_actor, 'job_payment_request.part_paid', 'job_payment_request', v_req.id,
          jsonb_build_object('payment_id', v_payment, 'engagement_id', v_req.engagement_id,
                             'original_amount_minor', v_req.amount_minor, 'paid_minor', p_amount_minor,
                             'rest_minor', v_rest_amt, 'rest_request_id', v_rest, 'method', p_method,
                             'label', v_req.label));

  RETURN jsonb_build_object('ok', true, 'payment_id', v_payment, 'rest_request_id', v_rest, 'rest_minor', v_rest_amt);
END;
$$;

REVOKE ALL ON FUNCTION public.record_job_request_part(UUID, INT, TEXT, TIMESTAMPTZ, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_job_request_part(UUID, INT, TEXT, TIMESTAMPTZ, TEXT, UUID) TO service_role;
