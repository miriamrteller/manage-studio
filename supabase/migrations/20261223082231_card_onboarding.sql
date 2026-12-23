-- =============================================================================
-- Card payments in onboarding (owner, 23 Dec 2026; packages/shared/src/cardOnboarding.ts).
--
-- * tenants.card_payments_state: null (not asked for), 'wanted' (ticked, details not sent),
--   'waiting' (the studio's receipts account is open with card clearing; UPay is finishing it),
--   'on' (the studio said UPay approved it; clients can pay by card).
-- * set_card_payments_state (studio admin): 'wanted' or back to not asked while nothing is
--   open yet, and 'on' once the account is open. 'on' is what switches the studio's payments
--   to Takbull, so clients never see card payment before UPay has approved the studio.
-- * save_opened_takbull_account: for a studio that asked for cards ('wanted'), opening the
--   account turns receipts on and moves it to 'waiting', and leaves how clients pay as it is.
--   Every other caller keeps today's behaviour (payments and receipts both move to Takbull).
-- Nothing here is shown on the live website until CARD_ONBOARDING_LIVE is true.
-- =============================================================================

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS card_payments_state TEXT
    CHECK (card_payments_state IN ('wanted', 'waiting', 'on'));
COMMENT ON COLUMN tenants.card_payments_state IS
  'Card payments onboarding: null, wanted (asked for), waiting (account open, UPay finishing), on (approved; payments on Takbull). Changed only through set_card_payments_state and save_opened_takbull_account.';
GRANT SELECT (card_payments_state) ON TABLE tenants TO authenticated;

-- Card onboarding is open to every studio only once this says true. It is flipped together
-- with CARD_ONBOARDING_LIVE in packages/shared/src/cardOnboarding.ts (a test checks the two
-- match). Until then only studios the platform owner switched billing:takbull_testing on for.
CREATE OR REPLACE FUNCTION card_onboarding_live()
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT false $$;
GRANT EXECUTE ON FUNCTION card_onboarding_live() TO authenticated;

-- Whether this studio may start card onboarding now: everyone once live, before that only
-- studios the platform owner switched billing:takbull_testing on for. An onboarding lock, not
-- a billing rule: nothing that charges or records a payment calls it.
CREATE OR REPLACE FUNCTION card_onboarding_open_for(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT card_onboarding_live() OR EXISTS (
    SELECT 1 FROM tenant_feature_overrides
     WHERE tenant_id = p_tenant_id AND feature_key = 'billing:takbull_testing' AND is_enabled);
$$;
REVOKE ALL ON FUNCTION card_onboarding_open_for(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION set_card_payments_state(p_tenant_id UUID, p_state TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_state  TEXT;
  v_opened TIMESTAMPTZ;
BEGIN
  -- is_super_admin() is NULL for anonymous callers.
  IF NOT COALESCE(is_super_admin(), false) AND (
       auth.uid() IS NULL
       OR p_tenant_id IS DISTINCT FROM get_my_tenant_id()
       OR NOT EXISTS (SELECT 1 FROM user_profiles WHERE id = auth.uid() AND 'tenant_admin' = ANY(role))
     ) THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- Asking for cards or turning them on: the same lock as takbull-open-account. "Not now"
  -- (null) is always allowed.
  IF p_state IS NOT NULL AND NOT COALESCE(is_super_admin(), false)
     AND NOT card_onboarding_open_for(p_tenant_id) THEN
    RAISE EXCEPTION 'card_payments_not_available' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT card_payments_state, takbull_account_opened_at INTO v_state, v_opened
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
    IF v_state IS DISTINCT FROM 'waiting' AND v_state IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'card_payments_not_waiting' USING ERRCODE = 'check_violation';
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

-- Edge Functions only: save the opened account's keys and switch the studio to Takbull.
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
    -- A studio that asked for cards keeps how clients pay until UPay approves it ('on').
    payment_provider               = CASE WHEN card_payments_state = 'wanted' THEN payment_provider ELSE 'takbull' END,
    invoicing_provider             = 'takbull',
    card_payments_state            = CASE WHEN card_payments_state = 'wanted' THEN 'waiting' ELSE card_payments_state END,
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

-- The beta guard on payment-provider changes lets exactly one more change through: turning
-- card payments on (set_card_payments_state 'on') for a studio whose account OpalSwift opened.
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
  -- Card onboarding (23 Dec 2026): a studio whose own receipts account is open with card
  -- clearing turns card payments on once UPay has approved it (set_card_payments_state).
  IF NEW.payment_provider = 'takbull'
     AND NEW.card_payments_state = 'on'
     AND OLD.card_payments_state IN ('waiting', 'on')
     AND OLD.takbull_account_opened_at IS NOT NULL THEN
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
