-- =============================================================================
-- Takbull PR 8 (docs/plans/TAKBULL-INTEGRATION.md): Takbull as the default for NEW studios.
--
-- * platform_billing_settings.takbull_launched: the launch switch. Off. While it is off,
--   nothing changes for anyone: the setup wizard keeps showing Takbull as "Coming soon".
--   It is turned on only through a reviewed prod-task, once OpalSwift's own Takbull account
--   is live (owner, 7 Dec 2026).
-- * is_takbull_launched(): the wizard reads the switch (anon + authenticated: self-serve
--   signup can run before the studio exists). It returns only true / false.
-- * provision_studio: also accepts 'takbull' for payments and documents, and only while the
--   switch is on. Existing studios are never changed here (owner rule, 7 Dec 2026: a live
--   studio makes its own payment switch).
-- =============================================================================

ALTER TABLE platform_billing_settings
  ADD COLUMN IF NOT EXISTS takbull_launched BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN platform_billing_settings.takbull_launched IS
  'Takbull offered (and pre-selected) to NEW studios in the setup wizard. Off until the owner launches it through a reviewed prod-task. Never changes an existing studio.';

CREATE OR REPLACE FUNCTION public.is_takbull_launched()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((SELECT s.takbull_launched FROM platform_billing_settings s WHERE s.id), false);
$$;
COMMENT ON FUNCTION public.is_takbull_launched() IS
  'Whether new studios are offered Takbull (platform_billing_settings.takbull_launched). Returns only a boolean.';
REVOKE ALL ON FUNCTION public.is_takbull_launched() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_takbull_launched() TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.provision_studio(
  p_name               TEXT,
  p_subdomain          TEXT,
  p_plan               TEXT,
  p_vertical           TEXT,
  p_owner_email        TEXT,
  p_language_default   TEXT DEFAULT 'en',
  p_country            TEXT DEFAULT 'IL',
  p_currency           TEXT DEFAULT 'ILS',
  p_phone_region       TEXT DEFAULT 'IL',
  p_payment_provider   TEXT DEFAULT 'grow',
  p_invoicing_provider TEXT DEFAULT 'grow',
  p_primary_color      TEXT DEFAULT '#5B6CFF',
  p_accent_color       TEXT DEFAULT '#21D1C2'
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID;
  v_subdomain TEXT;
  v_email     TEXT;
BEGIN
  IF p_name IS NULL OR trim(p_name) = '' THEN
    RAISE EXCEPTION 'p_name is required';
  END IF;

  v_email := lower(trim(coalesce(p_owner_email, '')));
  IF v_email = '' OR position('@' IN v_email) < 2 THEN
    RAISE EXCEPTION 'p_owner_email is not a valid email address: %', p_owner_email;
  END IF;

  v_subdomain := lower(trim(coalesce(p_subdomain, '')));
  IF v_subdomain !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?$' THEN
    RAISE EXCEPTION 'Invalid subdomain format';
  END IF;
  IF is_reserved_subdomain(v_subdomain) THEN
    RAISE EXCEPTION 'Subdomain is reserved: %', v_subdomain;
  END IF;
  IF EXISTS (SELECT 1 FROM tenants t WHERE t.subdomain = v_subdomain) THEN
    RAISE EXCEPTION 'Subdomain already taken: %', v_subdomain;
  END IF;

  IF p_plan NOT IN ('essential', 'professional') THEN
    RAISE EXCEPTION 'p_plan must be ''essential'' or ''professional'', got: %', p_plan;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM verticals WHERE id = p_vertical AND is_active = true) THEN
    RAISE EXCEPTION 'Unknown or inactive vertical: %', p_vertical;
  END IF;

  IF p_language_default NOT IN ('he', 'en') THEN
    RAISE EXCEPTION 'p_language_default must be he or en, got: %', p_language_default;
  END IF;
  IF p_country NOT IN ('IL', 'US') THEN
    RAISE EXCEPTION 'p_country must be IL or US, got: %', p_country;
  END IF;
  IF p_currency !~ '^[A-Z]{3}$' OR p_phone_region !~ '^[A-Z]{2}$' THEN
    RAISE EXCEPTION 'Invalid currency or phone region';
  END IF;

  -- Live providers only. Never 'mock' (test-only) or 'stripe' (dormant).
  IF p_payment_provider NOT IN ('offline', 'grow', 'icount', 'invoice4u', 'ypay', 'tranzila', 'takbull') THEN
    RAISE EXCEPTION 'Unsupported payment provider: %', p_payment_provider;
  END IF;
  IF p_invoicing_provider NOT IN ('none', 'grow', 'icount', 'invoice4u', 'ypay', 'tranzila', 'yesh', 'green_invoice', 'takbull') THEN
    RAISE EXCEPTION 'Unsupported invoicing provider: %', p_invoicing_provider;
  END IF;
  -- Takbull only once it is launched for new studios (is_takbull_launched).
  IF (p_payment_provider = 'takbull' OR p_invoicing_provider = 'takbull') AND NOT public.is_takbull_launched() THEN
    RAISE EXCEPTION 'Takbull is not offered to new studios yet';
  END IF;

  IF p_primary_color !~ '^#[0-9A-Fa-f]{6}$' OR p_accent_color !~ '^#[0-9A-Fa-f]{6}$' THEN
    RAISE EXCEPTION 'Colours must be #RRGGBB';
  END IF;

  INSERT INTO tenants (
    name, subdomain, plan, skin,
    language_default, country, currency, phone_region,
    contact_email,
    payment_provider, invoicing_provider,
    primary_color, accent_color
  )
  VALUES (
    trim(p_name), v_subdomain, p_plan::tenant_plan, p_vertical,
    p_language_default, p_country, p_currency, p_phone_region,
    -- Reply-To for every outbound email (see provision_tenant).
    v_email,
    p_payment_provider, p_invoicing_provider,
    p_primary_color, p_accent_color
  )
  RETURNING id INTO v_tenant_id;

  -- Same default expense categories as provision_tenant.
  INSERT INTO expense_categories (tenant_id, name, description, is_vat_eligible, sort_order)
  SELECT v_tenant_id, c.name, c.description, c.is_vat_eligible, c.sort_order
  FROM (VALUES
    ('שכירות סטודיו',     'Studio rent',                    true,  1),
    ('שכר מורים',         'Teacher wages',                  false, 2),
    ('ציוד',              'Equipment and supplies',         true,  3),
    ('שיווק',             'Marketing and advertising',      true,  4),
    ('תוכנה ומנויים',     'Software subscriptions',         true,  5),
    ('ביטוח',             'Insurance',                      true,  6),
    ('חשמל ומים',         'Utilities',                      true,  7),
    ('שירותים מקצועיים',  'Accountant, lawyer, consultant', true,  8),
    ('אחר',               'Other',                          true,  9)
  ) AS c(name, description, is_vat_eligible, sort_order)
  ON CONFLICT (tenant_id, name) DO NOTHING;

  RETURN v_tenant_id;
END;
$$;

COMMENT ON FUNCTION public.provision_studio(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) IS
  'Creates a studio with its settings and no owner yet (the owner is invited by email). service_role only: called by the provision-studio Edge Function after it checks the caller is super_admin.';

REVOKE ALL ON FUNCTION public.provision_studio(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provision_studio(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;

