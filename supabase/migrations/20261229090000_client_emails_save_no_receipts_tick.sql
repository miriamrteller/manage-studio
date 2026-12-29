-- =============================================================================
-- Owner, 29 Dec 2026: "Do not ever want [a studio] to spend time putting in info
-- into the system and then it disappearing", and "I don't want certain clients to get any
-- communication for receipts whether it's an email with the receipt or login to get it".
--
-- 1. The email and "Paid by" a studio types on an imported payment are saved at once:
--    save_imported_income_email / save_imported_income_method. Before, they lived only on the
--    screen until a receipt was sent, so leaving the page lost them.
-- 2. people.no_receipts_or_sign_in: this client gets no receipt emails and can't sign in to the
--    studio's page (set_client_no_receipts). An imported payment not joined to a client yet
--    keeps the same tick on its row, and it goes with the row to the client it is joined to.
-- 3. get_my_profile() says when the signed-in client's sign-in is switched off.
--
-- Clients can edit their own people row (their details), so a guard keeps the tick the
-- studio's: only the studio's admins, OpalSwift and the server change it.
--
-- ADDITIVE: new columns with defaults, new functions, one more column in get_my_profile().
-- No saved record is changed.
-- =============================================================================

ALTER TABLE people
  ADD COLUMN no_receipts_or_sign_in BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN people.no_receipts_or_sign_in IS
  'The studio ticked "No receipts or sign-in for this client": no receipt emails or receipt links, and no sign-in to the studio''s page. Payment and quote links still work.';

ALTER TABLE imported_income
  ADD COLUMN no_receipts_or_sign_in BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN studio_method TEXT
    CHECK (studio_method IS NULL OR studio_method IN ('cash', 'bank_transfer', 'bit', 'paypal'));
COMMENT ON COLUMN imported_income.no_receipts_or_sign_in IS
  'The same tick for a payer who isn''t joined to a client yet. Goes to the client when the row is joined, and follows the client''s tick after.';
COMMENT ON COLUMN imported_income.studio_method IS
  'How it was paid, chosen by the studio. payment_method stays the sheet''s own words.';

CREATE INDEX idx_imported_income_no_receipts ON imported_income(tenant_id) WHERE no_receipts_or_sign_in;

-- ---------------------------------------------------------------- who may change the tick
CREATE OR REPLACE FUNCTION private.no_receipts_tick_is_the_studios()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- The server (no signed-in person) and OpalSwift's own functions.
  IF auth.uid() IS NULL OR is_super_admin() OR EXISTS (
    SELECT 1 FROM user_profiles up
    WHERE up.id = auth.uid() AND up.tenant_id = NEW.tenant_id AND 'tenant_admin' = ANY(up.role)
  ) THEN
    RETURN NEW;
  END IF;
  -- A client saving their own details: the tick stays as the studio left it.
  NEW.no_receipts_or_sign_in := CASE WHEN TG_OP = 'UPDATE' THEN OLD.no_receipts_or_sign_in ELSE false END;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.no_receipts_tick_is_the_studios() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER no_receipts_tick_is_the_studios_insert
  BEFORE INSERT ON people
  FOR EACH ROW
  WHEN (NEW.no_receipts_or_sign_in)
  EXECUTE FUNCTION private.no_receipts_tick_is_the_studios();
CREATE TRIGGER no_receipts_tick_is_the_studios_update
  BEFORE UPDATE OF no_receipts_or_sign_in ON people
  FOR EACH ROW
  WHEN (OLD.no_receipts_or_sign_in IS DISTINCT FROM NEW.no_receipts_or_sign_in)
  EXECUTE FUNCTION private.no_receipts_tick_is_the_studios();

-- ------------------------------------------------- the tick follows between row and client
-- The client's tick is the one that counts; their imported rows carry the same.
CREATE OR REPLACE FUNCTION private.imported_income_follows_client_tick()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE imported_income
  SET no_receipts_or_sign_in = NEW.no_receipts_or_sign_in
  WHERE person_id = NEW.id AND no_receipts_or_sign_in IS DISTINCT FROM NEW.no_receipts_or_sign_in;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.imported_income_follows_client_tick() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER imported_income_follows_client_tick
  AFTER UPDATE OF no_receipts_or_sign_in ON people
  FOR EACH ROW
  WHEN (OLD.no_receipts_or_sign_in IS DISTINCT FROM NEW.no_receipts_or_sign_in)
  EXECUTE FUNCTION private.imported_income_follows_client_tick();

-- A ticked row joined to a client ticks the client (never the other way round: joining an
-- unticked row never unticks anyone).
CREATE OR REPLACE FUNCTION private.imported_income_tick_goes_to_client()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  UPDATE people
  SET no_receipts_or_sign_in = true, updated_at = now()
  WHERE id = NEW.person_id AND tenant_id = NEW.tenant_id AND NOT no_receipts_or_sign_in;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.imported_income_tick_goes_to_client() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER imported_income_tick_goes_to_client
  AFTER UPDATE OF person_id ON imported_income
  FOR EACH ROW
  WHEN (NEW.person_id IS NOT NULL AND NEW.person_id IS DISTINCT FROM OLD.person_id AND NEW.no_receipts_or_sign_in)
  EXECUTE FUNCTION private.imported_income_tick_goes_to_client();

-- A later sheet with the same payer, still not joined to a client: ticked like the first.
CREATE OR REPLACE FUNCTION private.imported_income_keeps_payer_tick()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payer TEXT := imported_income_name_key(NEW.payer_name);
BEGIN
  IF v_payer <> '' AND EXISTS (
    SELECT 1 FROM imported_income x
    WHERE x.tenant_id = NEW.tenant_id AND x.no_receipts_or_sign_in AND x.person_id IS NULL
      AND imported_income_name_key(x.payer_name) = v_payer
  ) THEN
    NEW.no_receipts_or_sign_in := true;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.imported_income_keeps_payer_tick() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER imported_income_keeps_payer_tick
  BEFORE INSERT ON imported_income
  FOR EACH ROW
  WHEN (NEW.person_id IS NULL)
  EXECUTE FUNCTION private.imported_income_keeps_payer_tick();

-- ------------------------------------------------------------------ the studio's own saves
-- client_import_admin_tenant(): the signed-in admin's studio; raises for anyone else.

-- Saves the client's email typed on an imported payment. Nothing is sent.
--  * Joined to a client: it is that client's email (their page, their receipts, everywhere).
--  * Not joined yet: kept on this payer's payments that had none, or the one just changed.
--  * Another client already has it: not saved, and the answer names them ("in_use"), so a
--    typing mistake never sends one client's receipt to another. When that client has the
--    payer's own name it is them: the payment joins them.
-- An empty email clears it. Returns { ok, rows } or { ok: false, reason, name }.
CREATE FUNCTION public.save_imported_income_email(p_income_id UUID, p_email TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := client_import_admin_tenant();
  v_email     TEXT := NULLIF(lower(btrim(coalesce(p_email, ''))), '');
  v_row       imported_income%ROWTYPE;
  v_payer     TEXT;
  v_old       TEXT;
  v_other_id  UUID;
  v_other     TEXT;
  v_before    TEXT;
  v_count     INT := 0;
BEGIN
  IF v_email IS NOT NULL AND (char_length(v_email) > 320 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_an_email');
  END IF;

  SELECT * INTO v_row FROM imported_income x
  WHERE x.id = p_income_id AND x.tenant_id = v_tenant_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Income row not found';
  END IF;
  v_payer := imported_income_name_key(v_row.payer_name);

  IF v_email IS NOT NULL THEN
    SELECT p.id, p.name INTO v_other_id, v_other
    FROM people p
    WHERE p.tenant_id = v_tenant_id AND lower(btrim(p.email)) = v_email
      AND p.id IS DISTINCT FROM v_row.person_id
    ORDER BY p.created_at
    LIMIT 1;
    IF v_other_id IS NOT NULL AND NOT (
      v_row.person_id IS NULL AND v_payer <> '' AND (
        imported_income_name_key(v_other) = v_payer
        OR EXISTS (SELECT 1 FROM client_known_names k WHERE k.person_id = v_other_id AND k.name_key = v_payer)
      )
    ) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'in_use', 'name', v_other);
    END IF;
  END IF;

  IF v_row.person_id IS NOT NULL THEN
    SELECT p.email INTO v_before FROM people p WHERE p.id = v_row.person_id AND p.tenant_id = v_tenant_id;
    IF NULLIF(lower(btrim(coalesce(v_before, ''))), '') IS DISTINCT FROM v_email THEN
      BEGIN
        UPDATE people SET email = v_email, updated_at = now()
        WHERE id = v_row.person_id AND tenant_id = v_tenant_id;
      EXCEPTION WHEN unique_violation THEN
        SELECT p.name INTO v_other FROM people p
        WHERE p.tenant_id = v_tenant_id AND lower(btrim(p.email)) = v_email LIMIT 1;
        RETURN jsonb_build_object('ok', false, 'reason', 'in_use', 'name', v_other);
      END;
      INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, before_state, after_state)
      VALUES (v_tenant_id, auth.uid(), 'UPDATE', 'people', v_row.person_id,
        jsonb_build_object('email', v_before),
        jsonb_build_object('email', v_email, 'source', 'imported_income', 'imported_income_id', p_income_id));
    END IF;
    -- Their payments show the client's email; an older one from the sheet no longer counts.
    UPDATE imported_income SET payer_email = v_email
    WHERE tenant_id = v_tenant_id AND person_id = v_row.person_id AND payment_id IS NULL
      AND payer_email IS DISTINCT FROM v_email;
    SELECT count(*) INTO v_count FROM imported_income
    WHERE tenant_id = v_tenant_id AND person_id = v_row.person_id AND payment_id IS NULL;
    RETURN jsonb_build_object('ok', true, 'rows', greatest(v_count, 1));
  END IF;

  v_old := NULLIF(lower(btrim(coalesce(v_row.payer_email, ''))), '');
  UPDATE imported_income SET payer_email = v_email WHERE id = p_income_id;
  IF v_payer <> '' THEN
    UPDATE imported_income x SET payer_email = v_email
    WHERE x.tenant_id = v_tenant_id AND x.id <> p_income_id
      AND x.person_id IS NULL AND x.payment_id IS NULL
      AND imported_income_name_key(x.payer_name) = v_payer
      AND NULLIF(lower(btrim(coalesce(x.payer_email, ''))), '') IS NOT DISTINCT FROM v_old;
    GET DIAGNOSTICS v_count = ROW_COUNT;
  END IF;
  -- The email can make it certain who this is (the same rule as after an import).
  PERFORM link_imported_income(v_tenant_id);
  RETURN jsonb_build_object('ok', true, 'rows', v_count + 1);
END;
$$;
REVOKE ALL ON FUNCTION public.save_imported_income_email(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_imported_income_email(UUID, TEXT) TO authenticated;

-- Saves how an imported payment was paid. The sheet's own words stay as they are.
CREATE FUNCTION public.save_imported_income_method(p_income_id UUID, p_method TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := client_import_admin_tenant();
BEGIN
  UPDATE imported_income SET studio_method = NULLIF(btrim(coalesce(p_method, '')), '')
  WHERE id = p_income_id AND tenant_id = v_tenant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Income row not found';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.save_imported_income_method(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_imported_income_method(UUID, TEXT) TO authenticated;

-- The tick, from the client's page (p_person_id) or from an imported payment (p_income_id).
-- A payment not joined to a client ticks every payment from the same payer.
CREATE FUNCTION public.set_client_no_receipts(p_on BOOLEAN, p_person_id UUID DEFAULT NULL, p_income_id UUID DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := client_import_admin_tenant();
  v_person_id UUID := p_person_id;
  v_payer     TEXT;
BEGIN
  IF p_on IS NULL OR (p_person_id IS NULL) = (p_income_id IS NULL) THEN
    RAISE EXCEPTION 'Choose a client';
  END IF;

  IF p_income_id IS NOT NULL THEN
    SELECT x.person_id, imported_income_name_key(x.payer_name) INTO v_person_id, v_payer
    FROM imported_income x WHERE x.id = p_income_id AND x.tenant_id = v_tenant_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Income row not found';
    END IF;
    IF v_person_id IS NULL THEN
      UPDATE imported_income x SET no_receipts_or_sign_in = p_on
      WHERE x.tenant_id = v_tenant_id
        AND (x.id = p_income_id
          OR (v_payer <> '' AND x.person_id IS NULL AND imported_income_name_key(x.payer_name) = v_payer));
      INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, after_state)
      VALUES (v_tenant_id, auth.uid(), 'UPDATE', 'imported_income', p_income_id,
        jsonb_build_object('no_receipts_or_sign_in', p_on));
      RETURN;
    END IF;
  END IF;

  UPDATE people SET no_receipts_or_sign_in = p_on, updated_at = now()
  WHERE id = v_person_id AND tenant_id = v_tenant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Client not found';
  END IF;
  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, after_state)
  VALUES (v_tenant_id, auth.uid(), 'UPDATE', 'people', v_person_id,
    jsonb_build_object('no_receipts_or_sign_in', p_on));
END;
$$;
REVOKE ALL ON FUNCTION public.set_client_no_receipts(BOOLEAN, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_client_no_receipts(BOOLEAN, UUID, UUID) TO authenticated;

-- ------------------------------------------------------------------------ sign-in switched off
-- Everything 20261226233000_profile_carries_name.sql returns, plus sign_in_off: true when the
-- studio ticked this client. Never for the studio's own people (admins, staff, OpalSwift).
DROP FUNCTION IF EXISTS public.get_my_profile();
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
  full_name           TEXT,
  sign_in_off         BOOLEAN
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
    , '')), ''),
    NOT (up.role && ARRAY['tenant_admin', 'super_admin', 'staff']) AND EXISTS (
      SELECT 1 FROM people p
      WHERE p.tenant_id = up.tenant_id AND p.no_receipts_or_sign_in
        AND (p.user_profile_id = up.id OR p.id = up.person_id
          OR lower(btrim(p.email)) = lower(btrim(up.email)))
    )
  FROM public.user_profiles up
  WHERE up.id = auth.uid();
END;
$$;
REVOKE ALL ON FUNCTION public.get_my_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_profile() TO authenticated;
