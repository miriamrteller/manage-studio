-- More languages, database part (thread "Get the app ready for more languages").
-- The languages the database accepts were written as IN ('he', 'en') on nine columns and in four
-- functions. They now live once, in two functions, so a new language is one line here plus its
-- entry in packages/shared/src/i18n/languages.ts. sql-languages-one-list.test.ts checks that
-- these lists match LANGUAGES (every code, and the legalApproved ones) and that no later
-- migration writes the two codes by hand again.
-- Nothing changes for anyone today: both lists are still exactly 'en' and 'he'.

-- Every language the app has (LANGUAGES in languages.ts). NULL passes, as before: columns that
-- must have a language are NOT NULL already.
CREATE OR REPLACE FUNCTION public.is_language(p_code TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$ SELECT p_code = ANY (ARRAY['en', 'he']) $$;

-- Languages a lawyer has approved legal documents in (legalApproved in languages.ts). Terms,
-- consents, waivers and legal acceptances stay in these until a translation is approved.
CREATE OR REPLACE FUNCTION public.is_legal_language(p_code TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $$ SELECT p_code = ANY (ARRAY['en', 'he']) $$;

GRANT EXECUTE ON FUNCTION public.is_language(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_legal_language(TEXT) TO anon, authenticated, service_role;

-- The nine column checks (same names as before).

ALTER TABLE public.tenants DROP CONSTRAINT IF EXISTS tenants_language_default_check;
ALTER TABLE public.tenants ADD CONSTRAINT tenants_language_default_check CHECK (public.is_language(language_default));

ALTER TABLE public.user_profiles DROP CONSTRAINT IF EXISTS user_profiles_language_check;
ALTER TABLE public.user_profiles ADD CONSTRAINT user_profiles_language_check CHECK (public.is_language(language));

ALTER TABLE public.people DROP CONSTRAINT IF EXISTS people_language_check;
ALTER TABLE public.people ADD CONSTRAINT people_language_check CHECK (public.is_language(language));

ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS leads_language_check;
ALTER TABLE public.leads ADD CONSTRAINT leads_language_check CHECK (public.is_language(language));

ALTER TABLE public.tenant_email_customizations DROP CONSTRAINT IF EXISTS tenant_email_customizations_language_check;
ALTER TABLE public.tenant_email_customizations ADD CONSTRAINT tenant_email_customizations_language_check CHECK (public.is_language(language));

ALTER TABLE public.studio_feedback DROP CONSTRAINT IF EXISTS studio_feedback_idea_language_check;
ALTER TABLE public.studio_feedback ADD CONSTRAINT studio_feedback_idea_language_check CHECK (public.is_language(idea_language));

ALTER TABLE public.consent_templates DROP CONSTRAINT IF EXISTS consent_templates_language_check;
ALTER TABLE public.consent_templates ADD CONSTRAINT consent_templates_language_check CHECK (public.is_legal_language(language));

ALTER TABLE public.tenant_legal_documents DROP CONSTRAINT IF EXISTS tenant_legal_documents_language_check;
ALTER TABLE public.tenant_legal_documents ADD CONSTRAINT tenant_legal_documents_language_check CHECK (public.is_legal_language(language));

ALTER TABLE public.legal_acceptances DROP CONSTRAINT IF EXISTS legal_acceptances_language_check;
ALTER TABLE public.legal_acceptances ADD CONSTRAINT legal_acceptances_language_check CHECK (public.is_legal_language(language));


-- The four functions, unchanged apart from the language line.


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

  RETURN v_tenant_id;
END;
$$;


CREATE OR REPLACE FUNCTION public.create_self_serve_studio(
  p_user_id            UUID,
  p_name               TEXT,
  p_subdomain          TEXT,
  p_plan               TEXT,
  p_vertical           TEXT,
  p_language_default   TEXT,
  p_country            TEXT,
  p_currency           TEXT,
  p_phone_region       TEXT,
  p_payment_provider   TEXT,
  p_invoicing_provider TEXT,
  p_primary_color      TEXT,
  p_accent_color       TEXT,
  p_terms_version      TEXT,
  p_terms_language     TEXT,
  p_ip_address         INET DEFAULT NULL,
  p_user_agent         TEXT DEFAULT NULL,
  p_trial_ends_at      TIMESTAMPTZ DEFAULT NULL,
  p_bookings_close_at  TIMESTAMPTZ DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email     TEXT;
  v_confirmed TIMESTAMPTZ;
  v_tenant_id UUID;
BEGIN
  -- One request at a time per account, so two tabs cannot create two studios.
  PERFORM pg_advisory_xact_lock(hashtextextended('create_self_serve_studio:' || p_user_id::text, 0));

  SELECT lower(u.email), u.email_confirmed_at INTO v_email, v_confirmed
  FROM auth.users u WHERE u.id = p_user_id;

  IF v_email IS NULL THEN
    RAISE EXCEPTION 'account_not_found';
  END IF;
  IF v_confirmed IS NULL THEN
    RAISE EXCEPTION 'email_not_confirmed';
  END IF;

  -- One studio per account: any profile means the account already belongs to a
  -- studio (or is the platform owner).
  IF EXISTS (SELECT 1 FROM user_profiles p WHERE p.id = p_user_id)
     OR EXISTS (SELECT 1 FROM user_profiles p WHERE lower(p.email) = v_email) THEN
    RAISE EXCEPTION 'account_has_studio';
  END IF;

  IF p_terms_version IS NULL OR length(trim(p_terms_version)) NOT BETWEEN 1 AND 64 THEN
    RAISE EXCEPTION 'terms_not_accepted';
  END IF;
  IF NOT public.is_legal_language(p_terms_language) THEN
    RAISE EXCEPTION 'p_terms_language must be he or en';
  END IF;
  IF p_trial_ends_at IS NOT NULL AND (p_trial_ends_at <= now() OR p_trial_ends_at > now() + interval '62 days') THEN
    RAISE EXCEPTION 'p_trial_ends_at must be in the next 62 days';
  END IF;
  IF p_bookings_close_at IS NOT NULL AND (p_trial_ends_at IS NULL OR p_bookings_close_at < p_trial_ends_at) THEN
    RAISE EXCEPTION 'p_bookings_close_at must be after p_trial_ends_at';
  END IF;

  -- Validates everything else (name, reserved/taken subdomain, vertical, providers, colours).
  v_tenant_id := provision_studio(
    p_name, p_subdomain, p_plan, p_vertical, v_email,
    p_language_default, p_country, p_currency, p_phone_region,
    p_payment_provider, p_invoicing_provider, p_primary_color, p_accent_color
  );

  UPDATE tenants
     SET signup_source = 'self_serve',
         trial_ends_at = coalesce(p_trial_ends_at, trial_ends_at),
         bookings_close_at = coalesce(p_bookings_close_at, bookings_close_at)
   WHERE id = v_tenant_id;

  INSERT INTO user_profiles (id, tenant_id, role, email, language, created_at, updated_at)
  VALUES (p_user_id, v_tenant_id, ARRAY['tenant_admin'], v_email, p_language_default, now(), now());

  INSERT INTO legal_acceptances (
    tenant_id, user_id, document, document_version, language,
    accepted_by_role, ip_address, user_agent
  )
  SELECT v_tenant_id, p_user_id, d, trim(p_terms_version), p_terms_language,
         'tenant_admin', p_ip_address, left(p_user_agent, 500)
  FROM unnest(ARRAY['platform_terms', 'dpa', 'opalswift_privacy']) AS d;

  RETURN v_tenant_id;
END;
$$;


CREATE OR REPLACE FUNCTION public.acknowledge_studio_legal_pack(
  p_version  TEXT,
  p_language TEXT,
  p_drafts   TEXT[] DEFAULT NULL
)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid     UUID := auth.uid();
  v_tenant  UUID;
  v_headers JSONB;
  v_ip      INET;
  v_ua      TEXT;
  v_now     TIMESTAMPTZ := now();
  v_drafts  TEXT[];
  v_doc     TEXT;
BEGIN
  SELECT up.tenant_id INTO v_tenant
  FROM user_profiles up
  WHERE up.id = v_uid AND up.tenant_id IS NOT NULL AND 'tenant_admin' = ANY (up.role);
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'only a studio admin can acknowledge the legal pack';
  END IF;
  IF p_version IS NULL OR length(trim(p_version)) NOT BETWEEN 1 AND 64 THEN
    RAISE EXCEPTION 'version is required';
  END IF;
  IF NOT public.is_legal_language(p_language) THEN
    RAISE EXCEPTION 'language must be he or en';
  END IF;

  -- No list: everything is acknowledged as a draft (as before).
  v_drafts := coalesce(p_drafts, ARRAY['studio-privacy', 'enrolment-terms', 'accessibility', 'cookies', 'signed-forms']);
  FOREACH v_doc IN ARRAY v_drafts LOOP
    IF v_doc NOT IN ('studio-privacy', 'enrolment-terms', 'accessibility', 'cookies', 'signed-forms') THEN
      RAISE EXCEPTION 'unknown document %', v_doc;
    END IF;
  END LOOP;
  -- Strict gate: a document left out of the drafts must be lawyer-reviewed now.
  FOREACH v_doc IN ARRAY ARRAY['studio-privacy', 'enrolment-terms', 'accessibility', 'cookies'] LOOP
    IF NOT (v_doc = ANY (v_drafts))
       AND NOT EXISTS (SELECT 1 FROM tenant_legal_documents d
                       WHERE d.tenant_id = v_tenant AND d.document = v_doc AND d.status = 'active') THEN
      v_drafts := array_append(v_drafts, v_doc);
    END IF;
  END LOOP;
  IF NOT ('signed-forms' = ANY (v_drafts))
     AND EXISTS (SELECT 1 FROM consent_templates ct
                 WHERE ct.tenant_id = v_tenant AND ct.status = 'active' AND ct.lawyer_reviewed_at IS NULL) THEN
    v_drafts := array_append(v_drafts, 'signed-forms');
  END IF;

  BEGIN
    v_headers := current_setting('request.headers', true)::jsonb;
  EXCEPTION WHEN others THEN
    v_headers := NULL;
  END;
  IF v_headers IS NOT NULL THEN
    BEGIN
      v_ip := split_part(coalesce(v_headers->>'cf-connecting-ip', v_headers->>'x-forwarded-for', ''), ',', 1)::inet;
    EXCEPTION WHEN others THEN
      v_ip := NULL;
    END;
    v_ua := left(v_headers->>'user-agent', 512);
  END IF;

  INSERT INTO legal_acceptances (tenant_id, user_id, document, document_version, language, accepted_by_role, ip_address, user_agent)
  VALUES (v_tenant, v_uid, 'studio_legal_pack', trim(p_version), p_language, 'tenant_admin', v_ip, v_ua);

  -- Every studio type has forms (health declarations or a service agreement):
  -- none can go live without an active one.
  IF NOT EXISTS (SELECT 1 FROM consent_templates ct WHERE ct.tenant_id = v_tenant AND ct.status = 'active') THEN
    RAISE EXCEPTION 'signed_template_missing';
  END IF;

  UPDATE tenants
  SET legal_pack_acknowledged_at = v_now, legal_pages_published = true, legal_pack_ack_drafts = v_drafts
  WHERE id = v_tenant;

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, after_state)
  VALUES (v_tenant, v_uid, 'UPDATE', 'tenants', v_tenant,
          jsonb_build_object('legal_pack_acknowledged_at', v_now, 'version', trim(p_version), 'drafts', to_jsonb(v_drafts)));

  RETURN v_now;
END;
$$;


CREATE OR REPLACE FUNCTION record_legal_acceptance(
  p_tenant_id      UUID,
  p_documents      TEXT[],
  p_version        TEXT,
  p_language       TEXT DEFAULT NULL,
  p_engagement_id  UUID DEFAULT NULL,
  p_role           TEXT DEFAULT 'self'
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid        UUID := auth.uid();
  v_headers    JSONB;
  v_ip         INET;
  v_ua         TEXT;
  v_doc        TEXT;
  v_count      INTEGER := 0;
  v_is_admin   BOOLEAN := false;
BEGIN
  IF p_tenant_id IS NULL OR p_documents IS NULL OR cardinality(p_documents) = 0 THEN
    RAISE EXCEPTION 'tenant and documents are required';
  END IF;
  IF p_role NOT IN ('self', 'guardian', 'tenant_admin') THEN
    RAISE EXCEPTION 'invalid role';
  END IF;

  IF v_uid IS NOT NULL THEN
    -- A signed-in user records only for a tenant they belong to (or a new
    -- studio they just created, which makes them its member).
    IF NOT EXISTS (
      SELECT 1 FROM user_profiles up
      WHERE up.id = v_uid AND up.tenant_id = p_tenant_id
    ) AND NOT is_super_admin() THEN
      RAISE EXCEPTION 'not a member of this tenant';
    END IF;
    SELECT EXISTS (
      SELECT 1 FROM user_profiles up
      WHERE up.id = v_uid AND up.tenant_id = p_tenant_id AND 'tenant_admin' = ANY(up.role)
    ) INTO v_is_admin;
  ELSE
    IF p_engagement_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM engagements e
      WHERE e.id = p_engagement_id
        AND e.tenant_id = p_tenant_id
        AND e.status::text LIKE 'pending%'
    ) THEN
      RAISE EXCEPTION 'guest acceptance needs a pending engagement of this tenant';
    END IF;
  END IF;

  IF p_engagement_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM engagements e WHERE e.id = p_engagement_id AND e.tenant_id = p_tenant_id
  ) THEN
    RAISE EXCEPTION 'engagement does not belong to this tenant';
  END IF;

  BEGIN
    v_headers := current_setting('request.headers', true)::jsonb;
  EXCEPTION WHEN others THEN
    v_headers := NULL;
  END;
  IF v_headers IS NOT NULL THEN
    BEGIN
      v_ip := split_part(coalesce(v_headers->>'cf-connecting-ip', v_headers->>'x-forwarded-for', ''), ',', 1)::inet;
    EXCEPTION WHEN others THEN
      v_ip := NULL;
    END;
    v_ua := left(v_headers->>'user-agent', 512);
  END IF;

  FOREACH v_doc IN ARRAY p_documents LOOP
    IF v_doc IN ('platform_terms', 'dpa', 'opalswift_privacy') THEN
      IF v_uid IS NULL OR NOT (v_is_admin OR is_super_admin()) THEN
        RAISE EXCEPTION 'platform documents must be accepted by a tenant admin';
      END IF;
    ELSIF v_doc NOT IN ('enrolment_terms', 'studio_privacy') THEN
      RAISE EXCEPTION 'unknown document %', v_doc;
    END IF;

    INSERT INTO legal_acceptances (
      tenant_id, user_id, engagement_id, document, document_version,
      language, accepted_by_role, ip_address, user_agent
    ) VALUES (
      p_tenant_id, v_uid, p_engagement_id, v_doc, p_version,
      CASE WHEN public.is_legal_language(p_language) THEN p_language END,
      CASE WHEN v_doc IN ('platform_terms', 'dpa', 'opalswift_privacy') THEN 'tenant_admin' ELSE p_role END,
      v_ip, v_ua
    );
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;
