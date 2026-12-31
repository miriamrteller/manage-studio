-- Bug 30-31 Dec 2026 (daily app tester, dev): "Add" on Students saved a student and their parent in
-- four separate saves from the browser (parent, family, family member, student). Leaving the page or
-- losing the network part-way left a parent with no student, and the typed student was lost.
-- Now it is one function, so either everything is saved or nothing is.
-- SECURITY INVOKER: the studio admin's own row security applies, exactly as for the saves it replaces.
-- To undo: DROP FUNCTION public.add_child_with_parent(TEXT, DATE, UUID, TEXT, TEXT, TEXT, JSONB);
SET lock_timeout = '10s';

CREATE OR REPLACE FUNCTION public.add_child_with_parent(
  p_child_name    TEXT,
  p_child_dob     DATE DEFAULT NULL,
  p_account_id    UUID DEFAULT NULL,
  p_parent_name   TEXT DEFAULT NULL,
  p_parent_email  TEXT DEFAULT NULL,
  p_parent_phone  TEXT DEFAULT NULL,
  p_came_from     JSONB DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_tenant_id   UUID := get_my_tenant_id();
  v_actor       UUID := (SELECT auth.uid());
  v_child_name  TEXT := left(NULLIF(trim(coalesce(p_child_name, '')), ''), 200);
  v_parent_name TEXT := left(NULLIF(trim(coalesce(p_parent_name, '')), ''), 200);
  v_email       TEXT := NULLIF(lower(trim(coalesce(p_parent_email, ''))), '');
  v_phone       TEXT := NULLIF(trim(coalesce(p_parent_phone, '')), '');
  v_account_id  UUID := p_account_id;
  v_parent_id   UUID;
  v_child       people%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Not signed in to a studio' USING ERRCODE = '42501';
  END IF;
  -- Only the studio's own admin adds clients here (row security alone would also let others in).
  IF NOT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = v_actor AND tenant_id = v_tenant_id AND 'tenant_admin' = ANY(role)
  ) THEN
    RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501';
  END IF;
  IF v_child_name IS NULL THEN
    RAISE EXCEPTION 'Names required' USING ERRCODE = '22023';
  END IF;

  IF v_account_id IS NOT NULL THEN
    -- A family already here (found by the parent's email): it must be this studio's.
    IF NOT EXISTS (SELECT 1 FROM accounts WHERE id = v_account_id AND tenant_id = v_tenant_id) THEN
      RAISE EXCEPTION 'Family not found' USING ERRCODE = '42501';
    END IF;
  ELSE
    IF v_parent_name IS NULL THEN
      RAISE EXCEPTION 'Names required' USING ERRCODE = '22023';
    END IF;
    INSERT INTO people (
      tenant_id, name, email, emergency_contact_phone, status,
      came_from_channel, came_from_source_id, referred_by_person_id, referred_by_name
    )
    VALUES (
      v_tenant_id, v_parent_name, v_email, v_phone, 'active',
      p_came_from->>'came_from_channel',
      NULLIF(p_came_from->>'came_from_source_id', '')::uuid,
      NULLIF(p_came_from->>'referred_by_person_id', '')::uuid,
      NULLIF(p_came_from->>'referred_by_name', '')
    )
    RETURNING id INTO v_parent_id;

    INSERT INTO accounts (tenant_id, name, person_id)
    VALUES (v_tenant_id, v_parent_name || ' family', v_parent_id)
    RETURNING id INTO v_account_id;

    INSERT INTO account_members (tenant_id, account_id, person_id, role, user_profile_id)
    VALUES (v_tenant_id, v_account_id, v_parent_id, 'account_holder', NULL);

    INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id)
    VALUES (v_tenant_id, v_actor, 'CREATE', 'people', v_parent_id),
           (v_tenant_id, v_actor, 'CREATE', 'accounts', v_account_id);
  END IF;

  INSERT INTO people (tenant_id, name, date_of_birth, account_id, status)
  VALUES (v_tenant_id, v_child_name, p_child_dob, v_account_id, 'active')
  RETURNING * INTO v_child;

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id)
  VALUES (v_tenant_id, v_actor, 'CREATE', 'people', v_child.id);

  RETURN jsonb_build_object('child', to_jsonb(v_child), 'account_id', v_account_id);
END;
$$;

REVOKE ALL ON FUNCTION public.add_child_with_parent(TEXT, DATE, UUID, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_child_with_parent(TEXT, DATE, UUID, TEXT, TEXT, TEXT, JSONB) TO authenticated;
