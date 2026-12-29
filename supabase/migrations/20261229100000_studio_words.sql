-- =============================================================================
-- The studio's own words for its work (owner, 29 Dec 2026).
--
-- A studio picks what it calls its projects and its appointments (Shoots, Jobs,
-- Treatments, or a word it types) in the set-up and in Settings > How you work.
-- The choice is kept in tenants.labels.words, beside the studio's other wording:
--   {"project": {"word": "jobs"}, "appointment": {"own": {"en": {"one", "many"},
--    "he": {"one", "many", "gender": "m" | "f"}}}}
-- The list of words lives in one place, packages/shared/src/config/studio-words.ts:
-- here only the shape is checked, and the app reads an unknown word as not chosen.
--
-- NO DATA CHANGE: a studio without a choice reads exactly as before.
-- ADDITIVE MIGRATION: one new function; set_business_profile() gains one parameter,
-- so the old signature is dropped (calls without the new parameter work unchanged).
-- DEPENDENCIES: 20261222084000 (set_business_profile)
-- =============================================================================

-- True when a value is a studio's word choices in the shape above.
CREATE OR REPLACE FUNCTION public.is_studio_words(p_words JSONB)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT COALESCE(pg_catalog.jsonb_typeof(p_words) = 'object', false)
     AND NOT EXISTS (
       SELECT 1
         FROM pg_catalog.jsonb_each(CASE WHEN pg_catalog.jsonb_typeof(p_words) = 'object' THEN p_words ELSE '{}'::jsonb END) AS c(kind, choice)
        WHERE c.kind NOT IN ('project', 'appointment')
           OR NOT COALESCE(
                CASE
                  WHEN c.choice ? 'word' THEN
                    c.choice ->> 'word' ~ '^[a-z]{1,30}$'
                  ELSE
                    c.choice #>> '{own,he,gender}' IN ('m', 'f')
                    AND NOT EXISTS (
                      SELECT 1
                        FROM (VALUES ('{own,en,one}'::text[]), ('{own,en,many}'), ('{own,he,one}'), ('{own,he,many}')) AS f(path)
                       WHERE COALESCE(pg_catalog.jsonb_typeof(c.choice #> f.path), '') <> 'string'
                          OR pg_catalog.char_length(pg_catalog.btrim(c.choice #>> f.path)) NOT BETWEEN 1 AND 30
                    )
                END, false)
     )
$$;

COMMENT ON FUNCTION public.is_studio_words(JSONB) IS
  'Checks the shape of tenants.labels.words (packages/shared/src/config/studio-words.ts holds the list of words).';
REVOKE ALL ON FUNCTION public.is_studio_words(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_studio_words(JSONB) TO authenticated, service_role;

-- ── set_business_profile: one more setting ─────────────────────────────────
DROP FUNCTION IF EXISTS set_business_profile(UUID, TEXT, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN);
CREATE FUNCTION set_business_profile(
  p_tenant_id          UUID,
  p_payment_flow       TEXT    DEFAULT NULL,
  p_teaches_classes    BOOLEAN DEFAULT NULL,
  p_family_accounts    BOOLEAN DEFAULT NULL,
  p_client_booking     BOOLEAN DEFAULT NULL,
  p_health_declaration BOOLEAN DEFAULT NULL,
  p_sports_fitness     BOOLEAN DEFAULT NULL,
  p_words              JSONB   DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before JSONB;
  v_after  JSONB;
BEGIN
  -- is_super_admin() is NULL for anonymous callers.
  IF NOT COALESCE(is_super_admin(), false) AND (
       auth.uid() IS NULL
       OR p_tenant_id IS DISTINCT FROM get_my_tenant_id()
       OR NOT EXISTS (SELECT 1 FROM user_profiles WHERE id = auth.uid() AND 'tenant_admin' = ANY(role))
     ) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_payment_flow IS NOT NULL AND p_payment_flow NOT IN ('recurring', 'project', 'both') THEN
    RAISE EXCEPTION 'payment_flow must be recurring, project or both';
  END IF;
  IF p_words IS NOT NULL AND NOT is_studio_words(p_words) THEN
    RAISE EXCEPTION 'words must be a choice for project and/or appointment';
  END IF;

  SELECT jsonb_build_object('payment_flow', payment_flow, 'teaches_classes', teaches_classes,
                            'family_accounts', family_accounts, 'client_booking', client_booking,
                            'health_declaration', health_declaration, 'sports_fitness', sports_fitness,
                            'words', labels -> 'words')
    INTO v_before FROM tenants WHERE id = p_tenant_id FOR UPDATE;
  IF v_before IS NULL THEN
    RAISE EXCEPTION 'Studio not found';
  END IF;

  UPDATE tenants SET
    payment_flow       = COALESCE(p_payment_flow, payment_flow),
    teaches_classes    = COALESCE(p_teaches_classes, teaches_classes),
    family_accounts    = COALESCE(p_family_accounts, family_accounts),
    client_booking     = COALESCE(p_client_booking, client_booking),
    health_declaration = COALESCE(p_health_declaration, health_declaration),
    sports_fitness     = COALESCE(p_sports_fitness, sports_fitness),
    labels             = CASE WHEN p_words IS NULL THEN labels
                              ELSE CASE WHEN jsonb_typeof(labels) = 'object' THEN labels ELSE '{}'::jsonb END
                                   || jsonb_build_object('words', p_words) END,
    updated_at         = now()
  WHERE id = p_tenant_id
  RETURNING jsonb_build_object('payment_flow', payment_flow, 'teaches_classes', teaches_classes,
                               'family_accounts', family_accounts, 'client_booking', client_booking,
                               'health_declaration', health_declaration, 'sports_fitness', sports_fitness,
                               'words', labels -> 'words')
    INTO v_after;

  IF v_after IS DISTINCT FROM v_before THEN
    INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, before_state, after_state)
    VALUES (p_tenant_id, auth.uid(), 'UPDATE', 'business_profile', p_tenant_id, v_before, v_after);
  END IF;

  RETURN v_after;
END;
$$;

REVOKE ALL ON FUNCTION set_business_profile(UUID, TEXT, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION set_business_profile(UUID, TEXT, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN, JSONB) TO authenticated, service_role;
