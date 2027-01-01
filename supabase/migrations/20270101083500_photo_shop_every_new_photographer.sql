-- =============================================================================
-- The photo shop for every new photographer (owner, 1 Jan 2027).
--
--   * 'billing:photo_shop' stays opt_in (an override switches it on). provision_studio, which both
--     self-serve sign-up and the platform owner's "new studio" use, now adds that override when the
--     new studio is a photographer.
--   * Studios that already exist are not touched: no row is added, changed or removed for them.
--   * Nothing shows to a client until the studio adds a shoot's photos. SmugMug and card payments
--     are both optional: photos can be uploaded, and clients can pay the studio directly.
--   * provision_studio is otherwise the same as in 20261225191335.
--
-- To undo: run provision_studio from 20261225191335 again. Studios that got the shop keep it.
-- DEPENDENCIES: 20261104171055 (the feature), 20261225191335 (provision_studio)
-- =============================================================================

SET lock_timeout = '10s';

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

  IF NOT public.is_language(p_language_default) THEN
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

  -- Every new photographer starts with the photo shop on. Studios of other kinds still get it
  -- only from the platform owner (Platform > Features).
  IF p_vertical = 'photographer' THEN
    INSERT INTO tenant_feature_overrides (tenant_id, feature_key, is_enabled, set_by, note)
    VALUES (v_tenant_id, 'billing:photo_shop', true, 'system', 'On for every new photographer')
    ON CONFLICT (tenant_id, feature_key) DO NOTHING;
  END IF;

  RETURN v_tenant_id;
END;
$$;
