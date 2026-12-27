-- "Ask for a payment" (owner, 23 Dec 2026: fewest steps possible to payment, for every way of
-- working). One request from the client's own page: what for, how much, then the pay link goes
-- out by email. It is an ordinary job_payment_requests row, so the public /pay/:token page,
-- receipts, reminders and Owed to you all work as they already do for projects.
--
-- Where the request hangs:
--   * p_engagement_id given (one of the client's own projects): on that project.
--   * otherwise: on the client's hidden pay-through engagement (private.shop_engagement_id),
--     the same never-shown record guest shop orders are paid through. Nothing new appears in
--     Classes, Projects or the Diary.
-- Amount, label and admin checks are create_job_payment_requests' own (one rule, one place).

CREATE OR REPLACE FUNCTION public.ask_for_payment(
  p_person_id     UUID,
  p_label         TEXT,
  p_amount_minor  INT,
  p_engagement_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id  UUID := get_my_tenant_id();
  v_engagement UUID;
  v_result     JSONB;
  v_request_id UUID;
  v_token      TEXT;
BEGIN
  IF v_tenant_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM user_profiles
     WHERE id = auth.uid() AND ('tenant_admin' = ANY(role) OR 'super_admin' = ANY(role))
  ) THEN
    RAISE EXCEPTION 'ask_for_payment: tenant_admin role required' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM people WHERE id = p_person_id AND tenant_id = v_tenant_id) THEN
    RAISE EXCEPTION 'ask_for_payment: client not found';
  END IF;

  IF p_engagement_id IS NOT NULL THEN
    SELECT e.id INTO v_engagement
      FROM engagements e
     WHERE e.id = p_engagement_id
       AND e.tenant_id = v_tenant_id
       AND e.person_id = p_person_id
       AND e.status NOT IN ('cancelled', 'withdrawn');
    IF v_engagement IS NULL THEN
      RAISE EXCEPTION 'ask_for_payment: project not found';
    END IF;
  ELSE
    v_engagement := private.shop_engagement_id(v_tenant_id, p_person_id);
  END IF;

  v_result := create_job_payment_requests(
    v_engagement,
    jsonb_build_array(jsonb_build_object('label', p_label, 'amount_minor', p_amount_minor, 'max_installments', 1))
  );
  -- create_job_payment_requests returns the new rows; we made exactly one.
  v_request_id := (v_result->0->>'id')::UUID;
  v_token := v_result->0->>'public_token';

  RETURN jsonb_build_object('request_id', v_request_id, 'public_token', v_token, 'engagement_id', v_engagement);
END;
$$;

REVOKE ALL ON FUNCTION public.ask_for_payment(UUID, TEXT, INT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ask_for_payment(UUID, TEXT, INT, UUID) TO authenticated, service_role;

COMMENT ON FUNCTION public.ask_for_payment(UUID, TEXT, INT, UUID) IS
  'Studio admin: one payment request for a client (on their project, or their hidden pay-through record). Returns request_id and public_token for /pay/:token.';

-- The client's hidden pay-through record, if they have one (studio admins only; never creates
-- it). Row security hides that record from every app read, so "Record a payment" uses this to
-- find what was asked for through it (Ask for a payment, shop orders) and settle the right item.
CREATE OR REPLACE FUNCTION public.pay_through_engagement_id(p_person_id UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT e.id
    FROM engagements e
    JOIN offerings o ON o.id = e.offering_id AND o.offering_type = 'shop'
   WHERE e.person_id = p_person_id
     AND e.tenant_id = get_my_tenant_id()
     AND e.status = 'shop'
     AND EXISTS (
       SELECT 1 FROM user_profiles
        WHERE id = auth.uid() AND ('tenant_admin' = ANY(role) OR 'super_admin' = ANY(role))
     )
   LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.pay_through_engagement_id(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pay_through_engagement_id(UUID) TO authenticated, service_role;
