-- What a studio pays after its founder price ends (owner, 29 Dec 2026: "decide near the
-- end, offer soft step up"). The platform owner chooses each founder's next price near the end;
-- the founder is emailed it JOINING_PRICE_REMINDER_DAYS before; if nothing was chosen by then the
-- soft step (step_agorot for step_months, then the normal price) is used. Once told, a price can
-- only be lowered. All prices are the owner's data, never in code.

ALTER TABLE platform_private_offer
  ADD COLUMN IF NOT EXISTS step_agorot INT CHECK (step_agorot IS NULL OR step_agorot > 100),
  ADD COLUMN IF NOT EXISTS step_months INT CHECK (step_months IS NULL OR step_months BETWEEN 1 AND 24);
COMMENT ON COLUMN platform_private_offer.step_agorot IS
  'The soft step a founder gets when the owner has not chosen their next price in time (monthly, agorot). NULL: the app''s default.';

ALTER TABLE studio_subscriptions
  ADD COLUMN IF NOT EXISTS founder_price_ask   BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS next_price_agorot   INT CHECK (next_price_agorot IS NULL OR next_price_agorot > 100),
  ADD COLUMN IF NOT EXISTS next_price_months   INT CHECK (next_price_months IS NULL OR next_price_months BETWEEN 1 AND 24),
  ADD COLUMN IF NOT EXISTS next_price_ask      BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS next_price_set      BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS next_price_told_for DATE,
  ADD COLUMN IF NOT EXISTS next_price_resend   BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS owner_asked_for     DATE;
COMMENT ON COLUMN studio_subscriptions.founder_price_ask IS
  'The price running until joining_price_until is a founder price: the owner chooses what comes next.';
COMMENT ON COLUMN studio_subscriptions.next_price_agorot IS
  'The founder''s next monthly price (NULL with next_price_set: the normal price), for next_price_months; then the normal price, or ask again (next_price_ask).';
COMMENT ON COLUMN studio_subscriptions.next_price_told_for IS
  'The joining_price_until the founder was emailed their next price for. Not told: the price never goes up.';

-- What a founder sees before paying (owner, 29 Dec 2026: "real price needs to be transparent"):
-- the founder price, then the soft step and its months, then the normal price. Each founder place
-- keeps the step it was given with, like its price (the invitation names it); NULL = the app's default.
ALTER TABLE platform_private_codes
  ADD COLUMN IF NOT EXISTS step_agorot INT CHECK (step_agorot IS NULL OR step_agorot > 100),
  ADD COLUMN IF NOT EXISTS step_months INT CHECK (step_months IS NULL OR step_months BETWEEN 1 AND 24);

CREATE OR REPLACE FUNCTION private.founder_place_keeps_step()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  SELECT o.step_agorot, o.step_months INTO NEW.step_agorot, NEW.step_months FROM platform_private_offer o;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.founder_place_keeps_step() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS founder_place_keeps_step ON platform_private_codes;
CREATE TRIGGER founder_place_keeps_step BEFORE INSERT ON platform_private_codes
  FOR EACH ROW EXECUTE FUNCTION private.founder_place_keeps_step();

-- The step a founder was shown, kept on the plan once they pay (resolved: never NULL then).
-- Until the founder is emailed a next price, the owner can't choose one higher than this.
ALTER TABLE studio_subscriptions
  ADD COLUMN IF NOT EXISTS shown_step_agorot INT CHECK (shown_step_agorot IS NULL OR shown_step_agorot > 100),
  ADD COLUMN IF NOT EXISTS shown_step_months INT CHECK (shown_step_months IS NULL OR shown_step_months BETWEEN 1 AND 24);

-- The lookups that show a founder price now show its step too (same rules as 20261229160000).
DROP FUNCTION IF EXISTS private_offer_by_code(TEXT);
CREATE FUNCTION private_offer_by_code(p_code TEXT)
RETURNS TABLE (monthly_agorot INT, free_call BOOLEAN, step_agorot INT, step_months INT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT k.monthly_agorot, k.coupon_id IS NOT NULL, k.step_agorot, k.step_months
    FROM platform_private_codes k
   WHERE k.code = upper(btrim(p_code)) AND private.founder_place_used(k)
     AND NOT EXISTS (SELECT 1 FROM platform_private_claims c WHERE c.code_id = k.id);
$$;
REVOKE ALL ON FUNCTION private_offer_by_code(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private_offer_by_code(TEXT) TO anon, authenticated;

DROP FUNCTION IF EXISTS my_private_offer();
DROP FUNCTION IF EXISTS private_offer_for_studio(UUID);
CREATE FUNCTION private_offer_for_studio(p_tenant_id UUID)
RETURNS TABLE (monthly_agorot INT, step_agorot INT, step_months INT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT k.monthly_agorot, k.step_agorot, k.step_months
    FROM platform_private_claims c
    JOIN platform_private_codes k ON k.id = c.code_id
   WHERE c.tenant_id = p_tenant_id AND c.held_until > now() AND k.ended_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM platform_payments p
                      WHERE p.tenant_id = p_tenant_id AND p.status = 'succeeded' AND p.live_price);
$$;
REVOKE ALL ON FUNCTION private_offer_for_studio(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private_offer_for_studio(UUID) TO service_role;

CREATE FUNCTION my_private_offer()
RETURNS TABLE (monthly_agorot INT, step_agorot INT, step_months INT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.monthly_agorot, o.step_agorot, o.step_months FROM private_offer_for_studio(private.my_admin_tenant()) o;
$$;
REVOKE ALL ON FUNCTION my_private_offer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION my_private_offer() TO authenticated;

-- Platform → Billing → Founders: every studio whose founder price ends with the owner's choice.
CREATE OR REPLACE FUNCTION platform_founder_prices()
RETURNS TABLE (
  tenant_id UUID, studio TEXT, monthly_agorot INT, ends_on DATE,
  next_agorot INT, next_months INT, next_ask BOOLEAN, chosen BOOLEAN, told BOOLEAN,
  shown_agorot INT, shown_months INT
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT coalesce(is_super_admin(), false) THEN
    RAISE EXCEPTION 'platform owner only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT s.tenant_id, t.name::TEXT, s.monthly_amount_agorot, s.joining_price_until,
         s.next_price_agorot, s.next_price_months, s.next_price_ask, s.next_price_set,
         s.next_price_told_for IS NOT NULL AND s.next_price_told_for = s.joining_price_until,
         s.shown_step_agorot, s.shown_step_months
    FROM studio_subscriptions s JOIN tenants t ON t.id = s.tenant_id
   WHERE s.founder_price_ask AND s.joining_price_until IS NOT NULL AND NOT s.cancel_at_period_end
   ORDER BY s.joining_price_until;
END;
$$;
REVOKE ALL ON FUNCTION platform_founder_prices() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION platform_founder_prices() TO authenticated;

-- The owner's choice. p_agorot NULL = the normal price. Once the founder was told, only a lower
-- price (or the same price for longer) is accepted, and the founder is emailed it again.
CREATE OR REPLACE FUNCTION set_founder_next_price(p_tenant_id UUID, p_agorot INT, p_months INT, p_ask BOOLEAN)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s studio_subscriptions%ROWTYPE;
  v_told BOOLEAN;
  v_limited BOOLEAN := false;
  v_was_agorot INT;
  v_was_months INT;
BEGIN
  IF NOT coalesce(is_super_admin(), false) THEN
    RAISE EXCEPTION 'platform owner only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_agorot IS NOT NULL AND (p_agorot <= 100 OR p_months IS NULL OR p_months NOT BETWEEN 1 AND 24) THEN
    RETURN 'invalid';
  END IF;
  SELECT * INTO s FROM studio_subscriptions WHERE tenant_id = p_tenant_id AND founder_price_ask FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_founder'; END IF;
  v_told := s.next_price_told_for IS NOT NULL AND s.next_price_told_for = s.joining_price_until;
  -- The price the founder was told: the emailed one, else the step shown before paying.
  IF v_told THEN
    v_was_agorot := s.next_price_agorot; v_was_months := s.next_price_months; v_limited := true;
  ELSIF s.shown_step_agorot IS NOT NULL THEN
    v_was_agorot := s.shown_step_agorot; v_was_months := s.shown_step_months; v_limited := true;
  END IF;
  IF v_limited AND NOT (
       (p_agorot IS NOT NULL AND v_was_agorot IS NULL)
    OR (p_agorot IS NOT NULL AND p_agorot < v_was_agorot)
    OR (p_agorot IS NOT NULL AND p_agorot = v_was_agorot AND p_months >= v_was_months)
  ) THEN
    RETURN 'only_lower';
  END IF;
  UPDATE studio_subscriptions
     SET next_price_agorot = p_agorot,
         next_price_months = CASE WHEN p_agorot IS NULL THEN NULL ELSE p_months END,
         next_price_ask    = p_agorot IS NOT NULL AND coalesce(p_ask, false),
         next_price_set    = true,
         next_price_resend = v_told,
         updated_at        = now()
   WHERE tenant_id = p_tenant_id;
  RETURN 'ok';
END;
$$;
REVOKE ALL ON FUNCTION set_founder_next_price(UUID, INT, INT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION set_founder_next_price(UUID, INT, INT, BOOLEAN) TO authenticated;

-- The soft step the owner offers when she hasn't chosen (Platform → Billing → Founders).
CREATE OR REPLACE FUNCTION platform_founder_step()
RETURNS TABLE (step_agorot INT, step_months INT)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT coalesce(is_super_admin(), false) THEN
    RAISE EXCEPTION 'platform owner only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY SELECT o.step_agorot, o.step_months FROM platform_private_offer o;
END;
$$;
REVOKE ALL ON FUNCTION platform_founder_step() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION platform_founder_step() TO authenticated;

CREATE OR REPLACE FUNCTION save_platform_founder_step(p_step_agorot INT, p_step_months INT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT coalesce(is_super_admin(), false) THEN
    RAISE EXCEPTION 'platform owner only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE platform_private_offer SET step_agorot = p_step_agorot, step_months = p_step_months, updated_at = now();
END;
$$;
REVOKE ALL ON FUNCTION save_platform_founder_step(INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION save_platform_founder_step(INT, INT) TO authenticated;
