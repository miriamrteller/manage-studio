-- A client's own write can't set what only the studio or the server decides.
--
-- A signed-in client may add an enrolment for themselves or a child, and update their own people row,
-- straight through the API. The row rules check who and which studio, not the columns. Checkout and the
-- monthly plan read the enrolment's studio-only columns (own price, kept term price, billing account)
-- with the server key, and the signed-form date and version stand for a health form really signed.
--
-- Rule: on a client's own direct write (the API roles, not a studio admin), the studio-only columns
-- are quietly put back (an update) or left empty (an insert), and links to a billing account or a
-- signed form count only when they are that person's own. Nothing is refused, so no family is blocked.
-- Writes made inside the app's own database functions (run as their owner) and by the server key are
-- untouched: those already decide these values themselves.
SET lock_timeout = '10s';

-- True when the caller is not an admin of this studio (nor a platform admin). The triggers below ask
-- it only for a write straight from the API roles; inside the app's own definer functions current_user
-- is their owner, so they never get here.
CREATE OR REPLACE FUNCTION public.is_client_direct_write(p_tenant_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN NOT (
    is_super_admin()
    OR EXISTS (
      SELECT 1 FROM user_profiles up
      WHERE up.id = auth.uid() AND up.tenant_id = p_tenant_id AND 'tenant_admin' = ANY(up.role)
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.is_client_direct_write(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_client_direct_write(uuid) TO authenticated, anon, service_role;

-- Whether a billing account and a signed form belong to this person (or their family account). It
-- answers only about the caller's own people, so it tells nobody anything about another family.
-- Both helpers are in public because the triggers run as the caller, who can't use the private schema.
CREATE OR REPLACE FUNCTION public.client_links_are_own(
  p_tenant_id uuid, p_person_id uuid, p_billing_account_id uuid, p_waiver_evidence_id uuid
)
RETURNS TABLE (billing_ok boolean, waiver_ok boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH me AS (
    SELECT p.account_id FROM people p
    WHERE p.id = p_person_id AND p.tenant_id = p_tenant_id AND p.tenant_id = get_my_tenant_id()
      AND (p.id = get_my_person_id() OR p.account_id IN (SELECT get_my_account_ids()))
  )
  SELECT
    p_billing_account_id IS NULL OR (EXISTS (SELECT 1 FROM me) AND EXISTS (
      SELECT 1 FROM billing_accounts b
      WHERE b.id = p_billing_account_id AND b.tenant_id = p_tenant_id
        AND (
          b.person_id = p_person_id
          OR (b.account_id IS NOT NULL AND b.account_id = (SELECT account_id FROM me))
          OR b.person_id IN (
            SELECT p2.id FROM people p2
            WHERE p2.tenant_id = p_tenant_id AND p2.account_id = (SELECT account_id FROM me)
          )
        )
    )),
    p_waiver_evidence_id IS NULL OR (EXISTS (SELECT 1 FROM me) AND EXISTS (
      SELECT 1 FROM waiver_evidence w
      WHERE w.id = p_waiver_evidence_id AND w.tenant_id = p_tenant_id AND w.person_id = p_person_id
    ));
$$;
REVOKE ALL ON FUNCTION public.client_links_are_own(uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.client_links_are_own(uuid, uuid, uuid, uuid) TO authenticated, anon, service_role;

-- Enrolments a client adds: only who, which class and term, the booking answer and (when their own)
-- the billing account and signed form are theirs to give. Prices, plans, payment state, times,
-- cancellations and age decisions are the studio's or the server's, and start empty.
-- Runs as the caller (not definer) so current_user tells a direct API write from the app's own functions.
CREATE OR REPLACE FUNCTION private.client_enrolment_keeps_studio_fields()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_links record;
BEGIN
  -- Two steps: SQL doesn't promise to stop at the first part of an OR, and other roles need no check.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF NOT public.is_client_direct_write(NEW.tenant_id) THEN
    RETURN NEW;
  END IF;

  NEW.own_monthly_minor := NULL;
  NEW.own_upfront_minor := NULL;
  NEW.own_price_note := NULL;
  NEW.term_price := NULL;
  NEW.pay_plan := NULL;
  NEW.payment_received_at := NULL;
  NEW.billing_status := NULL;
  NEW.provider_customer_ref := NULL;
  NEW.payment_dunning_attempt_count := 0;
  NEW.payment_dunning_next_at := NULL;
  NEW.penalty_applied_at := NULL;
  NEW.cancelled_at := NULL;
  NEW.cancellation_reason := NULL;
  NEW.cancelled_by := NULL;
  NEW.age_override_at := NULL;
  NEW.age_override_by := NULL;
  NEW.age_override_reason := NULL;
  NEW.age_review_note := NULL;
  NEW.waiver_deadline := NULL;
  NEW.waiver_48h_reminded_at := NULL;
  NEW.waiver_5d_reminded_at := NULL;
  NEW.form_missing_since := NULL;
  -- A time is only ever taken under the booking lock, in the app's own functions.
  NEW.booked_starts_at := NULL;
  NEW.booked_ends_at := NULL;
  NEW.scheduling_hold_id := NULL;
  NEW.google_event_id := NULL;
  NEW.created_at := now();
  NEW.updated_at := now();

  SELECT * INTO v_links
  FROM public.client_links_are_own(NEW.tenant_id, NEW.person_id, NEW.billing_account_id, NEW.waiver_evidence_id);
  IF NOT COALESCE(v_links.billing_ok, false) THEN
    NEW.billing_account_id := NULL;  -- checkout finds the family's own one
  END IF;
  IF NOT COALESCE(v_links.waiver_ok, false) THEN
    NEW.waiver_evidence_id := NULL;
  END IF;
  RETURN NEW;
END;
$$;

-- Named to run first ("aa"), so the discount and own-price triggers see the cleaned row.
DROP TRIGGER IF EXISTS engagements_aa_client_keeps_studio_fields ON public.engagements;
CREATE TRIGGER engagements_aa_client_keeps_studio_fields
  BEFORE INSERT ON public.engagements
  FOR EACH ROW
  EXECUTE FUNCTION private.client_enrolment_keeps_studio_fields();

-- A person's signed-form date and version: only the signing step (server) or the studio sets them.
CREATE OR REPLACE FUNCTION private.client_person_keeps_signed_form()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Two steps: SQL doesn't promise to stop at the first part of an OR, and other roles need no check.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;
  IF NOT public.is_client_direct_write(NEW.tenant_id) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    NEW.waiver_accepted_at := OLD.waiver_accepted_at;
    NEW.waiver_version := OLD.waiver_version;
  ELSE
    NEW.waiver_accepted_at := NULL;
    NEW.waiver_version := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS people_client_keeps_signed_form ON public.people;
CREATE TRIGGER people_client_keeps_signed_form
  BEFORE INSERT OR UPDATE OF waiver_accepted_at, waiver_version ON public.people
  FOR EACH ROW
  EXECUTE FUNCTION private.client_person_keeps_signed_form();
