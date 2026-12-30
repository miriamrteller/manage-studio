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
--   start again) paying for. When a studio's plan is over, its card payments switch off.
-- * "Already using invoicing software?" (sign-up): tenants.invoicing_elsewhere remembers "Yes,
--   something else", and YPay can be connected for receipts only.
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
  ADD COLUMN IF NOT EXISTS takbull_account_opening_at TIMESTAMPTZ;
COMMENT ON COLUMN tenants.invoicing_elsewhere IS
  'The studio makes its receipts in software that does not connect to OpalSwift ("Already using invoicing software?").';
COMMENT ON COLUMN tenants.card_account_unpaid_since IS
  'The day OpalSwift stopped paying for this studio''s Takbull account (its plan ended). NULL while OpalSwift pays. Set by settle_card_accounts.';
COMMENT ON COLUMN tenants.takbull_account_opening_at IS
  'When the request to open this studio''s Takbull account was sent, until Takbull refuses it. Kept when the answer is unknown, so OpalSwift never pays twice. Set by begin_takbull_account.';
GRANT SELECT (invoicing_elsewhere, card_account_unpaid_since) ON TABLE public.tenants TO authenticated;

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

CREATE OR REPLACE FUNCTION card_account_open_for(p_tenant_id UUID)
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
COMMENT ON FUNCTION card_account_open_for(UUID) IS
  'Whether OpalSwift opens and pays for this studio''s Takbull account now: on a paid plan, or ticked by the platform owner while its free time lasts.';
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
BEGIN
  IF NOT is_service_role() THEN
    RAISE EXCEPTION 'begin_takbull_account: service_role only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT takbull_account_opened_at, takbull_account_opening_at INTO v_opened, v_opening
    FROM tenants WHERE id = p_tenant_id FOR UPDATE;
  IF NOT FOUND OR NOT card_account_open_for(p_tenant_id) THEN RETURN 'not_available'; END IF;
  IF v_opened IS NOT NULL THEN RETURN 'already_opened'; END IF;
  IF v_opening > now() - interval '3 minutes' THEN RETURN 'busy'; END IF;
  IF v_opening > now() - interval '3 days' THEN RETURN 'unclear'; END IF;
  UPDATE tenants SET takbull_account_opening_at = now() WHERE id = p_tenant_id;
  RETURN 'go';
END;
$$;
REVOKE ALL ON FUNCTION begin_takbull_account(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION begin_takbull_account(UUID) TO service_role;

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
    UPDATE tenants SET card_payments_state = p_state, updated_at = now() WHERE id = p_tenant_id;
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

-- Daily (run-platform-billing): the accounts whose payer changed since the last run, once each.
-- 'stop': the plan (or the free time the owner gave) is over. Card payments switch off through the
-- studio's one card switch (takes_cards); its keys and receipts stay. 'resume': a plan again.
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
  RETURN QUERY
  WITH changed AS (
    SELECT t.id, card_account_open_for(t.id) AS pays
      FROM tenants t
     WHERE t.takbull_account_opened_at IS NOT NULL
       AND card_account_open_for(t.id) = (t.card_account_unpaid_since IS NOT NULL)
       FOR UPDATE OF t
  )
  UPDATE tenants t
     SET card_account_unpaid_since = CASE WHEN c.pays THEN NULL ELSE (now() AT TIME ZONE 'Asia/Jerusalem')::date END,
         takes_cards = CASE WHEN c.pays THEN t.takes_cards ELSE false END,
         updated_at = now()
    FROM changed c
   WHERE t.id = c.id
  RETURNING t.id, t.name, t.takbull_merchant_id, CASE WHEN c.pays THEN 'resume' ELSE 'stop' END;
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
     OR NEW.takbull_account_opened_at IS DISTINCT FROM OLD.takbull_account_opened_at
     OR NEW.takbull_account_opening_at IS DISTINCT FROM OLD.takbull_account_opening_at
     OR NEW.card_account_unpaid_since IS DISTINCT FROM OLD.card_account_unpaid_since THEN
    RAISE EXCEPTION 'opalswift_only' USING ERRCODE = 'insufficient_privilege',
      DETAIL = 'The free trial dates and the card account are set by OpalSwift.';
  END IF;
  -- Its plan ended, so OpalSwift stopped paying for the account: cards wait for a plan.
  IF NEW.takes_cards AND NOT OLD.takes_cards
     AND OLD.card_account_unpaid_since IS NOT NULL AND NOT my_card_account_open() THEN
    RAISE EXCEPTION 'card_account_plan_ended' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS tenants_guard_opalswift_columns ON tenants;
CREATE TRIGGER tenants_guard_opalswift_columns
  BEFORE UPDATE OF trial_ends_at, signup_trial_ends_at, bookings_close_at, trial_emails_sent,
    card_payments_state, takbull_account_opened_at, takbull_account_opening_at, card_account_unpaid_since,
    takes_cards ON tenants
  FOR EACH ROW EXECUTE FUNCTION guard_tenant_opalswift_columns();
