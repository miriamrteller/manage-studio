-- =============================================================================
-- New client forms ask where the client came from (owner, 29 Dec 2026: "new
-- client form is missing where it came from").
--
-- * client_came_from_fill: one rule for every way a studio adds a client. It
--   fills "came from" and "who sent them" only where the client's own are empty,
--   like a lead that becomes a client and the client import (20261224115004).
-- * fill_client_came_from: the same, for the app, when the email typed on a
--   form is already a client's, and for a booking made for a client.
-- * create_job takes p_came_from, saved in the same transaction as the client
--   and the project: both are saved, or neither.
--
-- ADDITIVE: two new functions, and create_job with one more optional argument.
-- The app from before this keeps working: it does not send the argument.
-- =============================================================================

-- p_came_from: the client's columns as the app builds them (clientColumnsFor in
-- packages/shared/src/clientSources.ts). NULL = the studio left it empty.
CREATE OR REPLACE FUNCTION public.client_came_from_fill(
  p_tenant_id UUID,
  p_person_id UUID,
  p_came_from JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_channel TEXT := NULLIF(btrim(coalesce(p_came_from->>'came_from_channel', '')), '');
  v_source  UUID := NULLIF(p_came_from->>'came_from_source_id', '')::uuid;
  v_sender  UUID := NULLIF(p_came_from->>'referred_by_person_id', '')::uuid;
  v_name    TEXT := NULLIF(btrim(coalesce(p_came_from->>'referred_by_name', '')), '');
BEGIN
  IF p_came_from IS NULL OR p_person_id IS NULL THEN
    RETURN;
  END IF;
  IF v_channel IS NOT NULL OR v_source IS NOT NULL THEN
    UPDATE people p
    SET came_from_channel = CASE WHEN v_source IS NULL THEN v_channel END,
        came_from_source_id = v_source,
        updated_at = now()
    WHERE p.id = p_person_id AND p.tenant_id = p_tenant_id
      AND p.came_from_channel IS NULL AND p.came_from_source_id IS NULL;
  END IF;
  -- No one sends themselves (people_referred_by_not_self).
  IF (v_sender IS NOT NULL OR v_name IS NOT NULL) AND v_sender IS DISTINCT FROM p_person_id THEN
    UPDATE people p
    SET referred_by_person_id = v_sender,
        referred_by_name = CASE WHEN v_sender IS NULL THEN v_name END,
        updated_at = now()
    WHERE p.id = p_person_id AND p.tenant_id = p_tenant_id
      AND p.referred_by_person_id IS NULL AND p.referred_by_name IS NULL;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.client_came_from_fill(UUID, UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.client_came_from_fill(UUID, UUID, JSONB) TO service_role;

CREATE OR REPLACE FUNCTION public.fill_client_came_from(p_person_id UUID, p_came_from JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := get_my_tenant_id();
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF v_tenant_id IS NULL OR NOT is_my_studio_admin() THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM people p WHERE p.id = p_person_id AND p.tenant_id = v_tenant_id) THEN
    RAISE EXCEPTION 'Client not found';
  END IF;
  PERFORM client_came_from_fill(v_tenant_id, p_person_id, p_came_from);
END;
$$;
REVOKE ALL ON FUNCTION public.fill_client_came_from(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fill_client_came_from(UUID, JSONB) TO authenticated;

-- create_job as in 20261030000100, plus p_came_from. Dropped first: with both
-- signatures a call without p_came_from would fit either.
DROP FUNCTION IF EXISTS public.create_job(UUID, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.create_job(
  p_offering_id      UUID,
  p_person_id        UUID        DEFAULT NULL,
  p_client_name      TEXT        DEFAULT NULL,
  p_client_email     TEXT        DEFAULT NULL,
  p_client_phone     TEXT        DEFAULT NULL,
  p_booked_starts_at TIMESTAMPTZ DEFAULT NULL,
  p_booked_ends_at   TIMESTAMPTZ DEFAULT NULL,
  p_location         TEXT        DEFAULT NULL,
  p_notes            TEXT        DEFAULT NULL,
  p_came_from        JSONB       DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id     UUID;
  v_client        RECORD;
  v_engagement_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = auth.uid() AND ('tenant_admin' = ANY(role) OR 'super_admin' = ANY(role))
  ) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;
  v_tenant_id := get_my_tenant_id();
  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Tenant not found';
  END IF;
  IF p_offering_id IS NULL THEN
    RAISE EXCEPTION 'Package is required';
  END IF;
  IF p_booked_starts_at IS NOT NULL AND p_booked_ends_at IS NOT NULL
     AND p_booked_ends_at <= p_booked_starts_at THEN
    RAISE EXCEPTION 'End time must be after start time';
  END IF;

  SELECT * INTO v_client
  FROM job_resolve_client(v_tenant_id, p_person_id, p_client_name, p_client_email, p_client_phone);
  PERFORM client_came_from_fill(v_tenant_id, v_client.person_id, p_came_from);

  v_engagement_id := job_insert(
    v_tenant_id, v_client.person_id, p_offering_id,
    p_booked_starts_at, p_booked_ends_at, p_location, p_notes, NULL
  );

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, after_state)
  VALUES (
    v_tenant_id, auth.uid(), 'INSERT', 'job_details', v_engagement_id,
    jsonb_build_object(
      'person_id', v_client.person_id,
      'account_id', v_client.account_id,
      'offering_id', p_offering_id,
      'booked_starts_at', p_booked_starts_at,
      'client_created', v_client.created
    )
  );

  RETURN jsonb_build_object(
    'engagement_id', v_engagement_id,
    'person_id', v_client.person_id,
    'account_id', v_client.account_id,
    'client_created', v_client.created
  );
END;
$$;
REVOKE ALL ON FUNCTION public.create_job(UUID, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_job(UUID, UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, JSONB) TO authenticated;
