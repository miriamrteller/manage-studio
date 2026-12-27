-- =============================================================================
-- get_my_profile() now returns the signed-in person's name (full_name).
--
-- Bug (26 Dec 2026): on the public booking page a signed-in client's email was
-- filled in but their name was not, so they had to type it before paying. The
-- app reads the name as profile.full_name, but user_profiles has no name column
-- and get_my_profile() returned the bare table row, so full_name was always
-- empty, for every form that pre-fills from the signed-in person (booking, shop,
-- enquiry, shoot request, enrolment), the waiver signer fallback, the platform
-- welcome and the legal-page owner name.
--
-- Root fix: the name lives on the person's own people record, so the profile
-- read returns it. Order: the people row linked to this login
-- (people.user_profile_id), then user_profiles.person_id, then the person on
-- this login's account_members row. All in the caller's own tenant; NULL when
-- there is none. Same rows and columns as before plus full_name, so every
-- existing caller keeps working. Already listed in
-- supabase/security/definer-execute.json (authenticated tier).
-- =============================================================================

DROP FUNCTION IF EXISTS public.get_my_profile();

-- Keeps everything 20261111084600_teacher_logins.sql added: links a teacher
-- login first (VOLATILE because that writes; supabase.rpc calls it with POST).
CREATE FUNCTION public.get_my_profile()
RETURNS TABLE (
  id                  UUID,
  tenant_id           UUID,
  role                TEXT[],
  person_id           UUID,
  email               TEXT,
  language            TEXT,
  country             TEXT,
  created_at          TIMESTAMPTZ,
  updated_at          TIMESTAMPTZ,
  is_platform_support BOOLEAN,
  full_name           TEXT
)
LANGUAGE plpgsql SECURITY DEFINER VOLATILE SET search_path = public AS $$
BEGIN
  PERFORM public.link_my_teacher_login();
  RETURN QUERY
  SELECT
    up.id, up.tenant_id, up.role, up.person_id, up.email, up.language, up.country,
    up.created_at, up.updated_at, up.is_platform_support,
    NULLIF(trim(coalesce(
      (SELECT p.name FROM people p
        WHERE p.user_profile_id = up.id AND p.tenant_id = up.tenant_id
        ORDER BY p.created_at LIMIT 1),
      (SELECT p.name FROM people p
        WHERE p.id = up.person_id AND p.tenant_id = up.tenant_id),
      (SELECT p.name FROM account_members am JOIN people p ON p.id = am.person_id
        WHERE am.user_profile_id = up.id AND am.tenant_id = up.tenant_id
        ORDER BY am.created_at LIMIT 1)
    , '')), '')
  FROM public.user_profiles up
  WHERE up.id = auth.uid();
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_profile() TO authenticated;
