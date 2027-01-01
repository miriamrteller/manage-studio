-- =============================================================================
-- Takbull on for studios (owner, 29 Dec 2026: "takbul needs to be on"; "not for trials").
--
-- OpalSwift pays Takbull for every studio account it opens, so:
-- * card_account_open_for(studio): the one rule for who may have one. A studio on a paid plan,
--   or one the platform owner ticked ("Card account without a paid plan", Platform -> Features)
--   while its free time lasts. takbull-open-account asks it before anything is sent to Takbull;
--   the studio's own screens ask the same through my_card_account_open().
-- * begin_takbull_account(): one opening at a time for a studio, and none while it is unknown
--   whether the last one was paid for.
-- * Asking for card payments at sign-up stays open to every studio: it only remembers the wish.
-- * A studio that already has its own Takbull account connects it and turns cards on itself.
-- * settle_card_accounts(): the daily billing run asks which accounts OpalSwift should stop (or
--   start again) paying for. When a studio that stopped paying takes no new bookings any more
--   (28 days, the last gentle pause step), its card payments switch off too.
-- * card_provider_connected(studio): whether its card provider's keys are saved, wherever that
--   provider keeps them. The setup guide's "Connect payments" step and OpalSwift's "What's left"
--   email ask it; they looked in one place only, so the step never ticked on Takbull.
-- * "Already using invoicing software?" (sign-up): tenants.invoicing_elsewhere remembers "Yes,
--   something else", and YPay can be connected for receipts only.
-- * A studio that gives its business number starts with Takbull as its choice for cards and receipts
--   (owner, 30 Dec 2026), unless it chose otherwise. Only the wish: no account is opened by it.
-- * Once a studio's receipts software (YPay or Takbull) is connected, the studio can't change it to
--   another (owner, 30 Dec 2026). It can switch receipts off and on. OpalSwift still can change it.
-- No data is changed. To undo: card_onboarding_live() answering false closes it for every studio.
-- =============================================================================
SET lock_timeout = '10s';

CREATE OR REPLACE FUNCTION card_onboarding_live()
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT true $$;

-- One switch, in code: new studios may keep Takbull receipts exactly when card set-up is live.
CREATE OR REPLACE FUNCTION public.is_takbull_launched()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$ SELECT card_onboarding_live() $$;
COMMENT ON FUNCTION public.is_takbull_launched() IS
  'Whether new studios may use Takbull: the same answer as card_onboarding_live(). Returns only a boolean.';
COMMENT ON COLUMN platform_billing_settings.takbull_launched IS
  'No longer read (29 Dec 2026): is_takbull_launched() follows card_onboarding_live().';

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS invoicing_elsewhere BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS card_account_unpaid_since DATE,
  ADD COLUMN IF NOT EXISTS takbull_account_opening_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS card_account_notice TEXT CHECK (card_account_notice IN ('stop', 'resume')),
  ADD COLUMN IF NOT EXISTS card_payments_declined_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS invoicing_locked_to TEXT;
COMMENT ON COLUMN tenants.invoicing_locked_to IS
  'The connected receipts software of a studio that switched receipts off: it can only switch back to this one. Set by guard_invoicing_software.';
COMMENT ON COLUMN tenants.card_payments_declined_at IS
  'When the studio said no to card payments (unticked at sign-up, or "Not now"): its business number then never asks for them by itself.';
COMMENT ON COLUMN tenants.invoicing_elsewhere IS
  'The studio makes its receipts in software that does not connect to OpalSwift ("Already using invoicing software?").';
COMMENT ON COLUMN tenants.card_account_unpaid_since IS
  'The day OpalSwift stopped paying for this studio''s Takbull account (28 days after its plan ended). NULL while OpalSwift pays. Set by settle_card_accounts.';
COMMENT ON COLUMN tenants.takbull_account_opening_at IS
  'When the request to open this studio''s Takbull account was sent, until Takbull refuses it. Kept when the answer is unknown, so OpalSwift never pays twice. Set by begin_takbull_account.';
COMMENT ON COLUMN tenants.card_account_notice IS
  'What OpalSwift still has to be emailed about paying for this studio''s Takbull account; cleared once the email went. Set by settle_card_accounts.';
GRANT SELECT (invoicing_elsewhere, card_account_unpaid_since, takbull_account_opening_at, card_account_notice, card_payments_declined_at, invoicing_locked_to) ON TABLE public.tenants TO authenticated;

UPDATE feature_definitions
   SET description = 'Card account without a paid plan (the platform owner''s tick for one studio); on the dev website also the Takbull test forms'
 WHERE key = 'billing:takbull_testing';

-- On a paid plan now: a card saved with a first payment, and not cancelled-and-over.
CREATE OR REPLACE FUNCTION private.studio_plan_running(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM studio_subscriptions s
     WHERE s.tenant_id = p_tenant_id
       AND s.card_token_enc IS NOT NULL
       AND private.studio_plan_ended_on(p_tenant_id) IS NULL
  );
$$;
REVOKE ALL ON FUNCTION private.studio_plan_running(UUID) FROM PUBLIC, anon, authenticated;

-- Whether OpalSwift pays for this studio's account: a plan, or the platform owner's tick.
CREATE OR REPLACE FUNCTION private.card_account_paid_for(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT card_onboarding_live() AND (
    private.studio_plan_running(p_tenant_id)
    OR EXISTS (
      SELECT 1 FROM tenant_feature_overrides o
        JOIN tenants t ON t.id = o.tenant_id
       WHERE o.tenant_id = p_tenant_id
         AND o.feature_key = 'billing:takbull_testing'
         AND o.is_enabled
         AND (t.trial_ends_at IS NULL OR t.trial_ends_at > now()))
  );
$$;
REVOKE ALL ON FUNCTION private.card_account_paid_for(UUID) FROM PUBLIC, anon, authenticated;

-- How long card payments stay on after a studio stops paying: as long as its client pages take new
-- bookings (owner, 31 Dec 2026: one gentle pause for every studio that stops paying; 28 days,
-- TRIAL_GRACE_DAYS). OpalSwift keeps paying for the account until then. A new account is not opened.
CREATE OR REPLACE FUNCTION private.card_account_kept(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT private.card_account_paid_for(p_tenant_id)
      OR (card_onboarding_live() AND (
        private.studio_plan_ended_on(p_tenant_id) + 28 >= (now() AT TIME ZONE 'Asia/Jerusalem')::date
        OR EXISTS (
          SELECT 1 FROM tenant_feature_overrides o
            JOIN tenants t ON t.id = o.tenant_id
           WHERE o.tenant_id = p_tenant_id
             AND o.feature_key = 'billing:takbull_testing'
             AND o.is_enabled
             AND t.trial_ends_at + interval '28 days' > now())
      ) IS TRUE);
$$;
REVOKE ALL ON FUNCTION private.card_account_kept(UUID) FROM PUBLIC, anon, authenticated;

-- A new account also needs a plan whose card works: after 3 declined tries (RETRY_DAYS) the plan
-- isn't being paid. Cards already on stay on, so a family's payment is never stopped by it.
CREATE OR REPLACE FUNCTION card_account_open_for(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT private.card_account_paid_for(p_tenant_id)
     AND NOT EXISTS (SELECT 1 FROM studio_subscriptions s WHERE s.tenant_id = p_tenant_id AND s.failed_attempts >= 3);
$$;
COMMENT ON FUNCTION card_account_open_for(UUID) IS
  'Whether OpalSwift opens a Takbull account for this studio now: on a plan it pays for, or ticked by the platform owner while its free time lasts.';
REVOKE ALL ON FUNCTION card_account_open_for(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION card_account_open_for(UUID) TO service_role;

-- Asked right before the request goes to Takbull, which charges OpalSwift's card at once. 'go' for one
-- caller only: another press gets 'busy' for 3 minutes, and then 'unclear' for 3 days, because an
-- opening nobody finished may have been paid for. OpalSwift is emailed and has those days to ask.
CREATE OR REPLACE FUNCTION begin_takbull_account(p_tenant_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_opened  TIMESTAMPTZ;
  v_opening TIMESTAMPTZ;
  v_own     BOOLEAN;
BEGIN
  IF NOT is_service_role() THEN
    RAISE EXCEPTION 'begin_takbull_account: service_role only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT takbull_account_opened_at, takbull_account_opening_at, takbull_api_key_enc IS NOT NULL
    INTO v_opened, v_opening, v_own
    FROM tenants WHERE id = p_tenant_id FOR UPDATE;
  IF NOT FOUND OR NOT card_account_open_for(p_tenant_id) THEN RETURN 'not_available'; END IF;
  -- Its own account counts too: a new one would replace the keys it saved.
  IF v_opened IS NOT NULL OR v_own THEN RETURN 'already_opened'; END IF;
  IF v_opening > now() - interval '3 minutes' THEN RETURN 'busy'; END IF;
  IF v_opening > now() - interval '3 days' THEN RETURN 'unclear'; END IF;
  UPDATE tenants SET takbull_account_opening_at = now() WHERE id = p_tenant_id;
  RETURN 'go';
END;
$$;
REVOKE ALL ON FUNCTION begin_takbull_account(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION begin_takbull_account(UUID) TO service_role;

-- As in 20261223082231_card_onboarding, but how clients pay always stays until UPay approves the
-- account: a "Not now" pressed while it was opening no longer moves payments to it early.
CREATE OR REPLACE FUNCTION save_opened_takbull_account(
  p_tenant_id   UUID,
  p_actor_id    UUID,
  p_api_key     TEXT,
  p_api_secret  TEXT,
  p_merchant_id TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
BEGIN
  IF NOT is_service_role() THEN
    RAISE EXCEPTION 'save_opened_takbull_account: service_role only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_api_key IS NULL OR btrim(p_api_key) = '' OR p_api_secret IS NULL OR btrim(p_api_secret) = '' THEN
    RAISE EXCEPTION 'p_api_key and p_api_secret are required';
  END IF;
  UPDATE tenants SET
    takbull_api_key_enc            = pgp_sym_encrypt(btrim(p_api_key), get_app_encryption_key()),
    takbull_api_secret_enc         = pgp_sym_encrypt(btrim(p_api_secret), get_app_encryption_key()),
    takbull_credentials_updated_at = now(),
    takbull_merchant_id            = nullif(btrim(coalesce(p_merchant_id, '')), ''),
    takbull_account_opened_at      = now(),
    invoicing_provider             = 'takbull',
    card_payments_state            = 'waiting',
    updated_at                     = now()
  WHERE id = p_tenant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'studio not found';
  END IF;
  -- Who opened it and which account, never the keys.
  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, after_state)
  VALUES (p_tenant_id, p_actor_id, 'CREATE', 'takbull_account', p_tenant_id,
          jsonb_build_object('merchant_id', p_merchant_id, 'api_key_last4', right(btrim(p_api_key), 4)));
END;
$$;
REVOKE ALL ON FUNCTION save_opened_takbull_account(UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION save_opened_takbull_account(UUID, UUID, TEXT, TEXT, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION my_card_account_open()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    SELECT card_account_open_for(p.tenant_id) FROM user_profiles p
     WHERE p.id = auth.uid() AND p.tenant_id IS NOT NULL AND 'tenant_admin' = ANY(p.role)), false);
$$;
REVOKE ALL ON FUNCTION my_card_account_open() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION my_card_account_open() TO authenticated;

-- As in 20261223082231_card_onboarding, plus: "on" follows the paid-plan rule for an account
-- OpalSwift opened, and a studio that connected its own Takbull account may turn cards on.
CREATE OR REPLACE FUNCTION set_card_payments_state(p_tenant_id UUID, p_state TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_state   TEXT;
  v_opened  TIMESTAMPTZ;
  v_own_acc BOOLEAN;
BEGIN
  -- is_super_admin() is NULL for anonymous callers.
  IF NOT COALESCE(is_super_admin(), false) AND (
       auth.uid() IS NULL
       OR p_tenant_id IS DISTINCT FROM get_my_tenant_id()
       OR NOT EXISTS (SELECT 1 FROM user_profiles WHERE id = auth.uid() AND 'tenant_admin' = ANY(role))
     ) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_state IS NOT NULL AND NOT COALESCE(is_super_admin(), false)
     AND NOT card_onboarding_open_for(p_tenant_id) THEN
    RAISE EXCEPTION 'card_payments_not_available' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT card_payments_state, takbull_account_opened_at,
         takbull_account_opened_at IS NULL AND takbull_api_key_enc IS NOT NULL AND invoicing_provider = 'takbull'
    INTO v_state, v_opened, v_own_acc
    FROM tenants WHERE id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Studio not found';
  END IF;

  IF p_state IS NULL OR p_state = 'wanted' THEN
    -- Asking for cards, or changing one's mind, only before an account is open.
    IF v_opened IS NOT NULL THEN
      RAISE EXCEPTION 'card_payments_account_open' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE tenants SET card_payments_state = p_state, updated_at = now(),
           card_payments_declined_at = CASE WHEN p_state IS NULL THEN now() END
     WHERE id = p_tenant_id;
  ELSIF p_state = 'on' THEN
    IF NOT v_own_acc THEN
      IF v_state IS DISTINCT FROM 'waiting' AND v_state IS DISTINCT FROM 'on' THEN
        RAISE EXCEPTION 'card_payments_not_waiting' USING ERRCODE = 'check_violation';
      END IF;
      IF NOT COALESCE(is_super_admin(), false) AND NOT card_account_open_for(p_tenant_id) THEN
        RAISE EXCEPTION 'card_payments_not_available' USING ERRCODE = 'insufficient_privilege';
      END IF;
    END IF;
    UPDATE tenants SET card_payments_state = 'on', payment_provider = 'takbull', updated_at = now()
      WHERE id = p_tenant_id;
  ELSE
    RAISE EXCEPTION 'p_state must be wanted, on or null';
  END IF;

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, before_state, after_state)
  VALUES (p_tenant_id, auth.uid(), 'UPDATE', 'card_payments', p_tenant_id,
          jsonb_build_object('state', v_state), jsonb_build_object('state', p_state));
  RETURN p_state;
END;
$$;
REVOKE ALL ON FUNCTION set_card_payments_state(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION set_card_payments_state(UUID, TEXT) TO authenticated;

-- A business number makes Takbull the studio's starting choice for cards and receipts (owner, 30 Dec
-- 2026), wherever the number is typed: sign-up, Settings -> Legal or OpalSwift's own pages. It is only
-- the wish ('wanted'), which the studio can turn back: nothing is opened or paid for by it. A studio
-- that already takes cards or makes receipts another way, or said no, keeps its own choice.
CREATE OR REPLACE FUNCTION private.default_takbull_for_business_number()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_before TEXT := CASE WHEN TG_OP = 'UPDATE' THEN btrim(COALESCE(OLD.legal_profile->>'business_number', '')) ELSE '' END;
BEGIN
  IF btrim(COALESCE(NEW.legal_profile->>'business_number', '')) <> '' AND v_before = ''
     AND NEW.legal_profile->>'business_status' IS DISTINCT FROM 'not_registered'
     AND NEW.country = 'IL'
     AND NEW.card_payments_state IS NULL
     AND NEW.card_payments_declined_at IS NULL
     AND NEW.takbull_account_opened_at IS NULL
     AND NEW.payment_provider = 'offline'
     AND NEW.invoicing_provider = 'none'
     AND NOT NEW.invoicing_elsewhere THEN
    NEW.card_payments_state := 'wanted';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.default_takbull_for_business_number() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS tenants_takbull_for_business_number ON tenants;
CREATE TRIGGER tenants_takbull_for_business_number
  BEFORE INSERT OR UPDATE OF legal_profile ON tenants
  FOR EACH ROW EXECUTE FUNCTION private.default_takbull_for_business_number();

-- The receipts software a studio is connected to: its keys are saved. NULL: it can still choose.
CREATE OR REPLACE FUNCTION private.invoicing_locked_to(p_studio tenants)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT COALESCE(p_studio.invoicing_locked_to, CASE
    WHEN p_studio.invoicing_provider = 'takbull'
         AND p_studio.takbull_api_key_enc IS NOT NULL AND p_studio.takbull_api_secret_enc IS NOT NULL THEN 'takbull'
    WHEN p_studio.invoicing_provider = 'ypay' AND p_studio.payment_provider IN ('offline', 'ypay')
         AND p_studio.payment_provider_secret_enc IS NOT NULL THEN 'ypay' END);
$$;
REVOKE ALL ON FUNCTION private.invoicing_locked_to(tenants) FROM PUBLIC, anon, authenticated;

-- For the studio's own Settings page.
CREATE OR REPLACE FUNCTION my_invoicing_locked_to()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT private.invoicing_locked_to(t) FROM tenants t
    JOIN user_profiles p ON p.tenant_id = t.id
   WHERE p.id = auth.uid() AND 'tenant_admin' = ANY(p.role);
$$;
REVOKE ALL ON FUNCTION my_invoicing_locked_to() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION my_invoicing_locked_to() TO authenticated;

-- Once connected, a studio keeps its receipts software (owner, 30 Dec 2026). The studio's own
-- request is refused, straight or through one of our functions; OpalSwift's server and the platform
-- owner aren't, and neither is opening a card account, which moves the receipts to it as it says.
CREATE OR REPLACE FUNCTION guard_invoicing_software()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_locked TEXT := private.invoicing_locked_to(OLD);
BEGIN
  IF nullif(current_setting('request.jwt.claims', true), '') IS NULL OR is_service_role() OR COALESCE(is_super_admin(), false) THEN
    IF NEW.invoicing_provider IS DISTINCT FROM OLD.invoicing_provider THEN
      NEW.invoicing_locked_to := NULL;
    END IF;
    RETURN NEW;
  END IF;
  IF v_locked IS NOT NULL AND NEW.invoicing_provider IS DISTINCT FROM OLD.invoicing_provider
     AND NEW.invoicing_provider NOT IN ('none', v_locked) THEN
    RAISE EXCEPTION 'invoicing_software_locked' USING ERRCODE = 'insufficient_privilege',
      DETAIL = format('%s is connected', v_locked);
  END IF;
  NEW.invoicing_locked_to := CASE WHEN NEW.invoicing_provider = 'none' THEN v_locked END;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION guard_invoicing_software() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS tenants_guard_invoicing_software ON tenants;
CREATE TRIGGER tenants_guard_invoicing_software
  BEFORE UPDATE OF invoicing_provider, invoicing_locked_to ON tenants
  FOR EACH ROW EXECUTE FUNCTION guard_invoicing_software();

-- As in 20261223082231_card_onboarding, plus the studio's own connected Takbull account.
CREATE OR REPLACE FUNCTION guard_tenant_payment_provider_switch()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.payment_provider IS NOT DISTINCT FROM OLD.payment_provider THEN
    RETURN NEW;
  END IF;
  -- A request through the API carries JWT claims; the SQL editor and migrations do not
  -- (a pooled connection may hold an empty string after an earlier request).
  IF nullif(current_setting('request.jwt.claims', true), '') IS NULL THEN
    RETURN NEW;
  END IF;
  IF is_service_role() OR is_super_admin() THEN
    RETURN NEW;
  END IF;
  -- Card onboarding: turning card payments on (set_card_payments_state 'on') for the account
  -- OpalSwift opened, once UPay approved it, or for the studio's own connected Takbull account.
  IF NEW.payment_provider = 'takbull'
     AND NEW.card_payments_state = 'on'
     AND ((OLD.takbull_account_opened_at IS NOT NULL AND OLD.card_payments_state IN ('waiting', 'on'))
          OR (OLD.takbull_account_opened_at IS NULL AND OLD.takbull_api_key_enc IS NOT NULL AND OLD.invoicing_provider = 'takbull'))
  THEN
    RETURN NEW;
  END IF;
  -- Before the first payment: any of the offered providers, in any direction.
  IF NEW.payment_provider IN ('offline', 'grow', 'ypay', 'invoice4u')
     AND NOT tenant_has_succeeded_payment(OLD.id) THEN
    RETURN NEW;
  END IF;
  IF NOT payment_provider_switch_allowed(
    OLD.payment_provider, OLD.invoicing_provider, NEW.payment_provider, NEW.invoicing_provider
  ) THEN
    RAISE EXCEPTION 'payment_provider_switch_blocked'
      USING ERRCODE = '42501',
            DETAIL = format('%s to %s', OLD.payment_provider, NEW.payment_provider),
            HINT = 'To change your payment provider, contact OpalSwift support.';
  END IF;
  RETURN NEW;
END;
$$;

-- Daily (run-platform-billing): what OpalSwift has to be told about the accounts it pays for.
-- 'stop': the plan (or the free time the owner gave) is over. Payments through that account switch
-- off with the studio's one card switch (takes_cards); its keys and receipts stay. 'resume': a plan
-- again. Both are answered every day until their email went (card_account_notice).
-- 'opening_unclear': an opening nobody finished, told daily until the studio may try again.
CREATE OR REPLACE FUNCTION settle_card_accounts()
RETURNS TABLE (tenant_id UUID, name TEXT, merchant_id TEXT, change TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT is_service_role() THEN
    RAISE EXCEPTION 'settle_card_accounts: service_role only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  WITH changed AS (
    SELECT t.id, private.card_account_kept(t.id) AS pays
      FROM tenants t
     WHERE t.takbull_account_opened_at IS NOT NULL
       AND private.card_account_kept(t.id) = (t.card_account_unpaid_since IS NOT NULL)
       FOR UPDATE OF t
  )
  UPDATE tenants t
     SET card_account_unpaid_since = CASE WHEN c.pays THEN NULL ELSE (now() AT TIME ZONE 'Asia/Jerusalem')::date END,
         takes_cards = CASE WHEN c.pays OR t.payment_provider <> 'takbull' THEN t.takes_cards ELSE false END,
         card_account_notice = CASE WHEN c.pays THEN 'resume' ELSE 'stop' END,
         updated_at = now()
    FROM changed c
   WHERE t.id = c.id;
  RETURN QUERY
  SELECT t.id, t.name, t.takbull_merchant_id, t.card_account_notice
    FROM tenants t WHERE t.card_account_notice IS NOT NULL
  UNION ALL
  SELECT t.id, t.name, NULL, 'opening_unclear'
    FROM tenants t
   WHERE t.takbull_account_opening_at BETWEEN now() - interval '3 days' AND now() - interval '3 minutes'
     AND t.takbull_account_opened_at IS NULL AND t.takbull_api_key_enc IS NULL;
END;
$$;
REVOKE ALL ON FUNCTION settle_card_accounts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION settle_card_accounts() TO service_role;

-- As in 20260722000200, plus "receipts only": a studio that takes payments itself and has YPay for
-- its receipts keeps paying at the studio when it connects YPay.
CREATE OR REPLACE FUNCTION save_tenant_ypay_credentials(
  p_client_id     TEXT,
  p_client_secret TEXT,
  p_account_label TEXT DEFAULT NULL
)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  enc_key     TEXT;
  v_tenant_id UUID;
  v_receipts_only BOOLEAN;
BEGIN
  v_tenant_id := get_my_tenant_id();
  IF v_tenant_id IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = auth.uid() AND tenant_id = v_tenant_id AND 'tenant_admin' = ANY(role)
  ) THEN
    RAISE EXCEPTION 'tenant_admin role required';
  END IF;
  IF p_client_id IS NULL OR trim(p_client_id) = '' THEN
    RAISE EXCEPTION 'p_client_id is required';
  END IF;
  IF p_client_secret IS NULL OR trim(p_client_secret) = '' THEN
    RAISE EXCEPTION 'p_client_secret is required';
  END IF;

  enc_key := get_app_encryption_key();

  -- Receipts only: the studio takes payments itself and makes its receipts in YPay ("Already using
  -- invoicing software?"). How its clients pay, and any saved cards, stay as they are.
  SELECT payment_provider = 'offline' AND invoicing_provider = 'ypay' INTO v_receipts_only
    FROM tenants WHERE id = v_tenant_id;

  -- Revoke saved cards from other providers - YPay has no tokenization, so any
  -- stored token would be unusable and must not be charged against.
  UPDATE payment_method_tokens SET
    revoked_at = now(),
    is_default = false,
    updated_at = now()
  WHERE NOT v_receipts_only
    AND tenant_id = v_tenant_id
    AND provider <> 'ypay'
    AND revoked_at IS NULL;

  -- Switching credentials invalidates any cached access token.
  DELETE FROM payment_provider_token_cache
  WHERE tenant_id = v_tenant_id AND provider = 'ypay';

  UPDATE tenants SET
    payment_provider             = CASE WHEN v_receipts_only THEN payment_provider ELSE 'ypay' END,
    invoicing_provider           = 'ypay',
    payment_provider_account_id  = NULLIF(trim(p_account_label), ''),
    payment_provider_public_key  = trim(p_client_id),
    payment_provider_secret_enc  = pgp_sym_encrypt(trim(p_client_secret), enc_key),
    payment_provider_updated_at  = now(),
    updated_at = now()
  WHERE id = v_tenant_id;
END;
$$;
GRANT EXECUTE ON FUNCTION save_tenant_ypay_credentials(TEXT, TEXT, TEXT) TO authenticated;

-- As in 20261230004500_studio_free_until, plus the card account's own columns: which account is
-- open, who pays for it and how far it got are changed by our functions and server only.
CREATE OR REPLACE FUNCTION guard_tenant_opalswift_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  -- A function of ours runs as its owner, and the server as service_role: only a direct change from
  -- the app's own connection is checked.
  IF current_user NOT IN ('authenticated', 'anon') OR COALESCE(is_super_admin(), false) THEN
    RETURN NEW;
  END IF;
  IF NEW.trial_ends_at IS DISTINCT FROM OLD.trial_ends_at
     OR NEW.signup_trial_ends_at IS DISTINCT FROM OLD.signup_trial_ends_at
     OR NEW.bookings_close_at IS DISTINCT FROM OLD.bookings_close_at
     OR NEW.trial_emails_sent IS DISTINCT FROM OLD.trial_emails_sent
     OR NEW.card_payments_state IS DISTINCT FROM OLD.card_payments_state
     OR NEW.card_payments_declined_at IS DISTINCT FROM OLD.card_payments_declined_at
     OR NEW.takbull_account_opened_at IS DISTINCT FROM OLD.takbull_account_opened_at
     OR NEW.takbull_account_opening_at IS DISTINCT FROM OLD.takbull_account_opening_at
     OR NEW.card_account_unpaid_since IS DISTINCT FROM OLD.card_account_unpaid_since
     OR NEW.card_account_notice IS DISTINCT FROM OLD.card_account_notice
     OR NEW.takbull_merchant_id IS DISTINCT FROM OLD.takbull_merchant_id THEN
    RAISE EXCEPTION 'opalswift_only' USING ERRCODE = 'insufficient_privilege',
      DETAIL = 'The free trial dates and the card account are set by OpalSwift.';
  END IF;
  -- Its plan ended, so OpalSwift stopped paying for the account: cards through it wait for a plan.
  -- Cards through another provider are the studio's own.
  IF NEW.takes_cards AND NEW.payment_provider = 'takbull'
     AND NOT (OLD.takes_cards AND OLD.payment_provider = 'takbull')
     AND OLD.card_account_unpaid_since IS NOT NULL AND NOT my_card_account_open() THEN
    RAISE EXCEPTION 'card_account_plan_ended' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS tenants_guard_opalswift_columns ON tenants;
CREATE TRIGGER tenants_guard_opalswift_columns
  BEFORE UPDATE OF trial_ends_at, signup_trial_ends_at, bookings_close_at, trial_emails_sent,
    card_payments_state, card_payments_declined_at, takbull_account_opened_at, takbull_account_opening_at, card_account_unpaid_since,
    card_account_notice, takbull_merchant_id, takes_cards, payment_provider ON tenants
  FOR EACH ROW EXECUTE FUNCTION guard_tenant_opalswift_columns();

-- Whether the keys of the studio's own payment provider are saved. Takbull's have their own columns;
-- every other provider's are in payment_provider_secret_enc. Keys left from a provider the studio
-- has moved away from don't count.
CREATE OR REPLACE FUNCTION private.card_provider_connected(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN t.payment_provider = 'takbull'
              THEN t.takbull_api_key_enc IS NOT NULL AND t.takbull_api_secret_enc IS NOT NULL
              ELSE t.payment_provider_secret_enc IS NOT NULL END
    FROM tenants t WHERE t.id = p_tenant_id;
$$;
REVOKE ALL ON FUNCTION private.card_provider_connected(UUID) FROM PUBLIC, anon, authenticated;

-- As in 20261224124136_studio_takes_cards; payment_provider_secret_configured is the rule above.
CREATE OR REPLACE FUNCTION get_tenant_config_by_subdomain(p_subdomain TEXT)
RETURNS TABLE (
  id                                UUID,
  name                              TEXT,
  tenant_subdomain                  TEXT,
  language_default                  TEXT,
  country                           TEXT,
  currency                          TEXT,
  primary_color                     TEXT,
  accent_color                      TEXT,
  plan                              tenant_plan,
  skin                              TEXT,
  labels                            JSONB,
  payment_provider                  TEXT,
  invoicing_provider                TEXT,
  payment_provider_public_key            TEXT,
  payment_provider_secret_configured     BOOLEAN,
  payment_provider_webhook_configured    BOOLEAN,
  payment_provider_updated_at            TIMESTAMPTZ,
  enabled_features                  TEXT[],
  font_pair                         TEXT,
  logo_url                          TEXT,
  logo_dark_url                     TEXT,
  chrome_style                      TEXT,
  logo_tone                         JSONB,
  logo_dark_tone                    JSONB,
  logo_autofix                      BOOLEAN,
  privacy_policy_url                TEXT,
  terms_url                         TEXT,
  accessibility_statement_url       TEXT,
  offline_payment_instructions      TEXT,
  payment_flow                      TEXT,
  teaches_classes                   BOOLEAN,
  family_accounts                   BOOLEAN,
  client_booking                    BOOLEAN,
  takes_cards                       BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_subdomain IS NULL OR trim(p_subdomain) = '' THEN
    RAISE EXCEPTION 'p_subdomain is required';
  END IF;

  RETURN QUERY
  SELECT
    t.id,
    t.name,
    t.subdomain,
    t.language_default,
    t.country,
    t.currency,
    t.primary_color,
    t.accent_color,
    t.plan,
    t.skin,
    t.labels,
    t.payment_provider,
    t.invoicing_provider,
    t.payment_provider_public_key,
    private.card_provider_connected(t.id),
    (t.payment_provider_webhook_enc IS NOT NULL),
    t.payment_provider_updated_at,
    get_tenant_features(t.id),
    t.font_pair,
    t.logo_url,
    t.logo_dark_url,
    t.chrome_style,
    t.logo_tone,
    t.logo_dark_tone,
    t.logo_autofix,
    t.privacy_policy_url,
    t.terms_url,
    t.accessibility_statement_url,
    t.offline_payment_instructions,
    t.payment_flow,
    t.teaches_classes,
    t.family_accounts,
    t.client_booking,
    t.takes_cards
  FROM tenants t
  WHERE t.subdomain = trim(p_subdomain)
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION get_tenant_config_by_subdomain(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_tenant_config_by_subdomain(TEXT) TO anon, authenticated, service_role;

-- Unchanged: the custom-domain version is always made again with it, so the two never differ.
CREATE OR REPLACE FUNCTION get_tenant_config_by_host(p_host TEXT)
RETURNS TABLE (
  id                                UUID,
  name                              TEXT,
  tenant_subdomain                  TEXT,
  language_default                  TEXT,
  country                           TEXT,
  currency                          TEXT,
  primary_color                     TEXT,
  accent_color                      TEXT,
  plan                              tenant_plan,
  skin                              TEXT,
  labels                            JSONB,
  payment_provider                  TEXT,
  invoicing_provider                TEXT,
  payment_provider_public_key            TEXT,
  payment_provider_secret_configured     BOOLEAN,
  payment_provider_webhook_configured    BOOLEAN,
  payment_provider_updated_at            TIMESTAMPTZ,
  enabled_features                  TEXT[],
  font_pair                         TEXT,
  logo_url                          TEXT,
  logo_dark_url                     TEXT,
  chrome_style                      TEXT,
  logo_tone                         JSONB,
  logo_dark_tone                    JSONB,
  logo_autofix                      BOOLEAN,
  privacy_policy_url                TEXT,
  terms_url                         TEXT,
  accessibility_statement_url       TEXT,
  offline_payment_instructions      TEXT,
  payment_flow                      TEXT,
  teaches_classes                   BOOLEAN,
  family_accounts                   BOOLEAN,
  client_booking                    BOOLEAN,
  takes_cards                       BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_host      TEXT;
  v_subdomain TEXT;
BEGIN
  v_host := lower(trim(coalesce(p_host, '')));
  -- Tolerate a port and a trailing dot from the browser's location.host.
  v_host := regexp_replace(v_host, ':[0-9]+$', '');
  v_host := regexp_replace(v_host, '\.$', '');
  IF v_host = '' THEN
    RAISE EXCEPTION 'p_host is required';
  END IF;

  SELECT t.subdomain INTO v_subdomain
  FROM tenants t
  WHERE t.custom_domain = v_host
  LIMIT 1;

  IF v_subdomain IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY SELECT * FROM get_tenant_config_by_subdomain(v_subdomain);
END;
$$;

COMMENT ON FUNCTION get_tenant_config_by_host(TEXT) IS
  'Tenant config for a custom hostname (tenants.custom_domain); same columns as get_tenant_config_by_subdomain. '
  'Empty result when no tenant owns the host. Public tier: the tenant site loads it before sign-in.';

REVOKE ALL ON FUNCTION get_tenant_config_by_host(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_tenant_config_by_host(TEXT) TO anon, authenticated, service_role;

-- As in 20261230010000_setup_first_and_studio_email_facts; payments_connected is the rule above.
CREATE OR REPLACE FUNCTION private.studio_setup_facts(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'skin', t.skin,
    'payment_flow', t.payment_flow,
    'teaches_classes', t.teaches_classes,
    'client_booking', t.client_booking,
    'first', t.setup_first,
    'skipped', to_jsonb(coalesce(t.setup_skipped, '{}')),
    'has_logo', coalesce(nullif(t.logo_url, ''), nullif(t.logo_dark_url, '')) IS NOT NULL,
    'clients', (SELECT count(*) FROM people x WHERE x.tenant_id = t.id),
    'money_imports', (SELECT count(*) FROM finance_import_batches x WHERE x.tenant_id = t.id AND x.undone_at IS NULL),
    'levels', (SELECT count(*) FROM categories x WHERE x.tenant_id = t.id),
    'seasons', (SELECT count(*) FROM seasons x WHERE x.tenant_id = t.id),
    'offerings', (SELECT count(*) FROM offerings x WHERE x.tenant_id = t.id AND x.status = 'active' AND x.offering_type <> 'shop'),
    'enrolments', (SELECT count(*) FROM engagements x WHERE x.tenant_id = t.id AND x.status <> 'shop'),
    'leads', (SELECT count(*) FROM leads x WHERE x.tenant_id = t.id),
    'quotes', (SELECT count(*) FROM quotes x WHERE x.tenant_id = t.id),
    'legal_published', t.legal_pages_published,
    'online_payments', t.payment_provider NOT IN ('offline', 'mock'),
    'pay_words', nullif(btrim(t.offline_payment_instructions), '') IS NOT NULL,
    'payments_connected', private.card_provider_connected(t.id)
  )
    FROM tenants t
   WHERE t.id = p_tenant_id;
$$;
REVOKE ALL ON FUNCTION private.studio_setup_facts(UUID) FROM PUBLIC, anon, authenticated;
