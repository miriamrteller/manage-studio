-- Choosing the client for one old income row applies to every row from the same payer
-- (owner, 24 Dec 2026: "we need this to all work together smoothly"). A studio with 70 payers
-- picks each payer once, not each payment. Rows the studio already chose stay as they are.
-- Returns how many rows it set (this row included), so the screen can say so.
DROP FUNCTION public.set_imported_income_client(UUID, UUID);
CREATE FUNCTION public.set_imported_income_client(p_income_id UUID, p_person_id UUID)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID;
  v_payer     TEXT;
  v_more      INT := 0;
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
  IF p_person_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM people p WHERE p.id = p_person_id AND p.tenant_id = v_tenant_id
  ) THEN
    RAISE EXCEPTION 'Client not found';
  END IF;

  SELECT imported_income_name_key(x.payer_name) INTO v_payer
  FROM imported_income x WHERE x.id = p_income_id AND x.tenant_id = v_tenant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Income row not found';
  END IF;

  UPDATE imported_income
  SET person_id = p_person_id, person_set_by_studio = true, suggested_person_id = NULL
  WHERE id = p_income_id AND tenant_id = v_tenant_id;

  -- The same payer's other rows, unless the studio already chose for them.
  IF v_payer <> '' THEN
    UPDATE imported_income x
    SET person_id = p_person_id, person_set_by_studio = true, suggested_person_id = NULL
    WHERE x.tenant_id = v_tenant_id
      AND x.id <> p_income_id
      AND NOT x.person_set_by_studio
      AND imported_income_name_key(x.payer_name) = v_payer;
    GET DIAGNOSTICS v_more = ROW_COUNT;
  END IF;
  RETURN 1 + v_more;
END;
$$;
REVOKE ALL ON FUNCTION public.set_imported_income_client(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_imported_income_client(UUID, UUID) TO authenticated;
