SET lock_timeout = '10s';

-- =============================================================================
-- Owner, 30 Dec 2026: a client's address, phone and business number are kept, and go on their
-- receipts, under their name.
--
-- * client_receipt_details: one row per client, filled in by the studio where a receipt is made or on
--   the client's page. For a child it is the parent's, who holds the family account and pays.
-- * receipt_details_of(): the one rule for what goes on a receipt, for every invoicing service. What
--   the studio filled in, else what OpalSwift already has: the client's own phone, and the business
--   number kept on their billing account. NULL: never filled in here. '': emptied on purpose, so it
--   is left off.
-- * A business number changed under Finance > Accounts changes here too, and one kept there follows
--   what is saved here, so there is never an older one that prints. An account without one stays without.
--
-- The number may be a personal ID number: only the studio's admins read it, through a function that
-- checks who is asking, and it is never written to the audit log.
--
-- ADDITIVE: a new table and functions. No saved record is changed. To undo: drop the trigger, the
-- functions and the table.
-- =============================================================================
CREATE TABLE public.client_receipt_details (
  person_id  UUID        PRIMARY KEY REFERENCES public.people(id) ON DELETE CASCADE,
  tenant_id  UUID        NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  address    TEXT,
  phone      TEXT,
  tax_number TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT client_receipt_details_address_length CHECK (char_length(address) <= 200),
  CONSTRAINT client_receipt_details_phone_length CHECK (char_length(phone) <= 40),
  CONSTRAINT client_receipt_details_tax_number_length CHECK (char_length(tax_number) <= 200)
);
CREATE INDEX client_receipt_details_tenant ON public.client_receipt_details (tenant_id);
COMMENT ON TABLE public.client_receipt_details IS
  'A client''s address, phone and business or ID number for their receipts (owner, 30 Dec 2026). The studio''s admins only.';
COMMENT ON COLUMN public.client_receipt_details.tax_number IS
  'Business number or personal ID number. SENSITIVE: admins only, never in logs.';

ALTER TABLE public.client_receipt_details ENABLE ROW LEVEL SECURITY;
CREATE POLICY client_receipt_details_admin ON public.client_receipt_details
  FOR SELECT TO authenticated
  USING (
    tenant_id = (SELECT get_my_tenant_id())
    AND EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE up.id = (SELECT auth.uid()) AND 'tenant_admin' = ANY(up.role)
    )
  );
-- Written only by the functions below.
REVOKE ALL ON TABLE public.client_receipt_details FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.client_receipt_details TO authenticated;
GRANT ALL ON TABLE public.client_receipt_details TO service_role;

-- ------------------------------------------------------------------ whose details a receipt carries
CREATE FUNCTION private.receipt_payer(p_tenant_id UUID, p_person_id UUID)
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(a.person_id, p.id)
  FROM people p
  LEFT JOIN accounts a ON a.id = p.account_id AND a.tenant_id = p.tenant_id
  WHERE p.id = p_person_id AND p.tenant_id = p_tenant_id;
$$;
REVOKE ALL ON FUNCTION private.receipt_payer(UUID, UUID) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------ what goes on the receipt
CREATE FUNCTION public.receipt_details_of(p_tenant_id UUID, p_person_id UUID)
RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'person_id', p.id,
    'name', NULLIF(btrim(p.name), ''),
    'address', NULLIF(btrim(d.address), ''),
    'phone', NULLIF(btrim(coalesce(
      d.phone,
      (SELECT c.whatsapp_number FROM contact_preferences c
        WHERE c.tenant_id = p.tenant_id AND NULLIF(btrim(c.whatsapp_number), '') IS NOT NULL
          AND (c.person_id = p.id OR c.account_member_id IN (
            SELECT m.id FROM account_members m WHERE m.person_id = p.id AND m.tenant_id = p.tenant_id))
        ORDER BY (c.person_id = p.id) DESC NULLS LAST, c.id LIMIT 1),
      -- people has no phone of its own: this one is the client's, unless it is kept with someone else's name.
      CASE WHEN coalesce(btrim(p.emergency_contact_name), '') = ''
             OR lower(btrim(p.emergency_contact_name)) = lower(btrim(p.name))
        THEN p.emergency_contact_phone END
    )), ''),
    'tax_number', NULLIF(btrim(coalesce(
      d.tax_number,
      (SELECT b.business_tax_id FROM billing_accounts b
        WHERE b.tenant_id = p.tenant_id AND NULLIF(btrim(b.business_tax_id), '') IS NOT NULL
          AND (b.person_id = p.id OR b.account_id IN (
            SELECT a.id FROM accounts a WHERE a.person_id = p.id AND a.tenant_id = p.tenant_id))
        ORDER BY (b.status = 'active') DESC, b.created_at, b.id LIMIT 1)
    )), '')
  )
  FROM people p
  LEFT JOIN client_receipt_details d ON d.person_id = p.id AND d.tenant_id = p.tenant_id
  WHERE p.tenant_id = p_tenant_id AND p.id = private.receipt_payer(p_tenant_id, p_person_id);
$$;
REVOKE ALL ON FUNCTION public.receipt_details_of(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.receipt_details_of(UUID, UUID) TO service_role;

-- ------------------------------------------------------------------------------- the studio's screens
-- client_import_admin_tenant(): the signed-in admin's studio; raises for anyone else.
CREATE FUNCTION public.get_client_receipt_details(p_person_id UUID)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_details JSONB := receipt_details_of(client_import_admin_tenant(), p_person_id);
BEGIN
  IF v_details IS NULL THEN
    RAISE EXCEPTION 'Client not found';
  END IF;
  RETURN v_details;
END;
$$;
REVOKE ALL ON FUNCTION public.get_client_receipt_details(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_client_receipt_details(UUID) TO authenticated;

-- Saves one of the three. Nothing is made or sent. Returns { ok } or { ok: false, reason }.
CREATE FUNCTION public.save_client_receipt_detail(p_person_id UUID, p_field TEXT, p_value TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := client_import_admin_tenant();
  v_client    UUID := private.receipt_payer(v_tenant_id, p_person_id);
  v_value     TEXT := btrim(regexp_replace(coalesce(p_value, ''), '\s+', ' ', 'g'));
BEGIN
  IF v_client IS NULL THEN
    RAISE EXCEPTION 'Client not found';
  END IF;

  IF p_field = 'address' THEN
    IF char_length(v_value) > 200 THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'too_long');
    END IF;
  ELSIF p_field = 'phone' THEN
    IF v_value <> '' AND (v_value !~ '^[0-9+() .-]{7,25}$'
       OR char_length(regexp_replace(v_value, '[^0-9]', '', 'g')) NOT BETWEEN 7 AND 15) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'not_a_phone');
    END IF;
  ELSIF p_field = 'tax_number' THEN
    -- A business number has the same check digit as an ID number.
    v_value := regexp_replace(v_value, '[ -]', '', 'g');
    IF v_value <> '' THEN
      IF NOT is_valid_israeli_id(v_value) THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'not_a_number');
      END IF;
      v_value := lpad(v_value, 9, '0');
    END IF;
  ELSE
    RAISE EXCEPTION 'Unknown detail';
  END IF;

  INSERT INTO client_receipt_details AS d (person_id, tenant_id, address, phone, tax_number)
  VALUES (
    v_client, v_tenant_id,
    CASE WHEN p_field = 'address' THEN v_value END,
    CASE WHEN p_field = 'phone' THEN v_value END,
    CASE WHEN p_field = 'tax_number' THEN v_value END
  )
  ON CONFLICT (person_id) DO UPDATE SET
    address    = CASE WHEN p_field = 'address' THEN EXCLUDED.address ELSE d.address END,
    phone      = CASE WHEN p_field = 'phone' THEN EXCLUDED.phone ELSE d.phone END,
    tax_number = CASE WHEN p_field = 'tax_number' THEN EXCLUDED.tax_number ELSE d.tax_number END,
    updated_at = now();

  -- Only where a number is kept already: kept the same, or emptied with it.
  IF p_field = 'tax_number' THEN
    UPDATE billing_accounts b SET business_tax_id = NULLIF(v_value, ''), updated_at = now()
    WHERE b.tenant_id = v_tenant_id
      AND (b.person_id = v_client OR b.account_id IN (
        SELECT a.id FROM accounts a WHERE a.person_id = v_client AND a.tenant_id = v_tenant_id))
      AND NULLIF(btrim(b.business_tax_id), '') IS NOT NULL
      AND b.business_tax_id IS DISTINCT FROM NULLIF(v_value, '');
  END IF;

  -- Which one, never what it says: the number may be an ID number.
  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, after_state)
  VALUES (v_tenant_id, auth.uid(), 'UPDATE', 'people', v_client,
    jsonb_build_object('receipt_detail', p_field, 'filled_in', v_value <> ''));
  RETURN jsonb_build_object('ok', true);
END;
$$;
REVOKE ALL ON FUNCTION public.save_client_receipt_detail(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_client_receipt_detail(UUID, TEXT, TEXT) TO authenticated;

-- ---------------------------------------------------- a number changed under Finance > Accounts
CREATE FUNCTION private.receipt_number_follows_billing_account()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_client UUID := coalesce(
    (SELECT a.person_id FROM accounts a WHERE a.id = NEW.account_id AND a.tenant_id = NEW.tenant_id),
    private.receipt_payer(NEW.tenant_id, NEW.person_id));
BEGIN
  IF v_client IS NOT NULL THEN
    INSERT INTO client_receipt_details (person_id, tenant_id, tax_number)
    VALUES (v_client, NEW.tenant_id, left(coalesce(btrim(NEW.business_tax_id), ''), 200))
    ON CONFLICT (person_id) DO UPDATE SET tax_number = EXCLUDED.tax_number, updated_at = now();
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION private.receipt_number_follows_billing_account() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER receipt_number_follows_billing_account
  AFTER UPDATE OF business_tax_id ON public.billing_accounts
  FOR EACH ROW
  WHEN (OLD.business_tax_id IS DISTINCT FROM NEW.business_tax_id)
  EXECUTE FUNCTION private.receipt_number_follows_billing_account();
