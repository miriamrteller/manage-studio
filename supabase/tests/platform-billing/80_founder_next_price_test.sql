-- A founder's next price (owner, 29 Dec 2026): only the platform owner chooses it; once the
-- founder was told a price, only a lower one is accepted (and the founder is emailed again).
\o /dev/null
INSERT INTO studio_subscriptions (tenant_id, monthly_amount_agorot, joining_price_until, founder_price_ask)
VALUES ('a0000000-0000-4000-8000-0000000000f1', 5100, '2027-04-15', true)
ON CONFLICT (tenant_id) DO UPDATE SET monthly_amount_agorot = 5100, joining_price_until = '2027-04-15', founder_price_ask = true;
\o

DO $$
DECLARE
  owner_id UUID := 'b0000000-0000-4000-8000-0000000000f1';
  admin    UUID := 'b0000000-0000-4000-8000-00000000000e';
  p1 UUID := 'a0000000-0000-4000-8000-0000000000f1';
  p2 UUID := 'a0000000-0000-4000-8000-0000000000f2';
  r RECORD;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', false);
  PERFORM set_config('request.jwt.claim.sub', admin::text, false);
  BEGIN
    PERFORM set_founder_next_price(p1, 6100, 3, false);
    RAISE EXCEPTION 'FAIL a studio admin chose a founder price';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM * FROM platform_founder_prices();
    RAISE EXCEPTION 'FAIL a studio admin read the founders';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'ok  only the platform owner sees and chooses founder prices';

  PERFORM set_config('request.jwt.claim.sub', owner_id::text, false);
  IF set_founder_next_price(p2, 6100, 3, false) <> 'not_founder' THEN RAISE EXCEPTION 'FAIL chose for a studio with no founder price'; END IF;
  IF set_founder_next_price(p1, 6100, NULL, false) <> 'invalid' THEN RAISE EXCEPTION 'FAIL a price with no length'; END IF;
  IF set_founder_next_price(p1, 6100, 3, false) <> 'ok' THEN RAISE EXCEPTION 'FAIL choose'; END IF;
  IF set_founder_next_price(p1, NULL, 3, true) <> 'ok' THEN RAISE EXCEPTION 'FAIL change before told'; END IF;
  SELECT * INTO r FROM platform_founder_prices() WHERE tenant_id = p1;
  IF r.next_agorot IS NOT NULL OR r.next_months IS NOT NULL OR r.next_ask OR NOT r.chosen OR r.told THEN RAISE EXCEPTION 'FAIL normal price stored %', r; END IF;
  RAISE NOTICE 'ok  before the founder is told, any price can be chosen';

  PERFORM set_founder_next_price(p1, 6100, 3, false);
  UPDATE studio_subscriptions SET next_price_told_for = joining_price_until WHERE tenant_id = p1;
  IF set_founder_next_price(p1, 7100, 3, false) <> 'only_lower' THEN RAISE EXCEPTION 'FAIL raised after told'; END IF;
  IF set_founder_next_price(p1, NULL, NULL, false) <> 'only_lower' THEN RAISE EXCEPTION 'FAIL normal price after told'; END IF;
  IF set_founder_next_price(p1, 6100, 2, false) <> 'only_lower' THEN RAISE EXCEPTION 'FAIL shortened after told'; END IF;
  IF set_founder_next_price(p1, 5900, 3, false) <> 'ok' THEN RAISE EXCEPTION 'FAIL lowering refused'; END IF;
  SELECT * INTO r FROM studio_subscriptions WHERE tenant_id = p1;
  IF r.next_price_agorot <> 5900 OR NOT r.next_price_resend THEN RAISE EXCEPTION 'FAIL lower price not re-sent %', r; END IF;
  RAISE NOTICE 'ok  once told, only a lower price, and the founder is emailed it again';
END $$;

-- founder-price-transparent: the step shown before paying is the most a founder can be asked.
DO $$
DECLARE
  p1 UUID := 'a0000000-0000-4000-8000-0000000000f1';
  r RECORD;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', false);
  PERFORM set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-0000000000f1', false);
  UPDATE studio_subscriptions SET next_price_told_for = NULL, next_price_set = false, next_price_resend = false,
    shown_step_agorot = 14900, shown_step_months = 3 WHERE tenant_id = p1;
  IF set_founder_next_price(p1, 17900, 3, false) <> 'only_lower' THEN RAISE EXCEPTION 'FAIL dearer than the shown step'; END IF;
  IF set_founder_next_price(p1, NULL, NULL, false) <> 'only_lower' THEN RAISE EXCEPTION 'FAIL normal price before the shown step ends'; END IF;
  IF set_founder_next_price(p1, 14900, 3, false) <> 'ok' THEN RAISE EXCEPTION 'FAIL the shown step itself refused'; END IF;
  IF set_founder_next_price(p1, 9900, 3, true) <> 'ok' THEN RAISE EXCEPTION 'FAIL kinder price refused'; END IF;
  SELECT * INTO r FROM platform_founder_prices() WHERE tenant_id = p1;
  IF r.shown_agorot <> 14900 OR r.shown_months <> 3 THEN RAISE EXCEPTION 'FAIL shown step not listed %', r; END IF;
  SELECT * INTO r FROM studio_subscriptions WHERE tenant_id = p1;
  IF r.next_price_resend THEN RAISE EXCEPTION 'FAIL re-send before the founder was emailed'; END IF;
  RAISE NOTICE 'ok  the step shown before paying is the most a founder can be asked';
END $$;

DO $$
DECLARE
  r RECORD;
BEGIN
  UPDATE platform_private_offer SET step_agorot = 12900, step_months = 2;
  INSERT INTO platform_private_codes (code, email, monthly_agorot, last_day)
  VALUES ('FOUNDER-STEP12', 'step@example.test', 5100, current_date + 7);
  UPDATE platform_private_offer SET step_agorot = 18900, step_months = 4;
  SELECT * INTO r FROM platform_private_codes WHERE code = 'FOUNDER-STEP12';
  IF r.step_agorot IS DISTINCT FROM 12900 OR r.step_months IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'FAIL a place lost the step it was given with %', r; END IF;
  SELECT * INTO r FROM private_offer_by_code('founder-step12');
  IF r.step_agorot IS DISTINCT FROM 12900 OR r.step_months IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'FAIL sign-up does not show the place''s step %', r; END IF;
  RAISE NOTICE 'ok  a founder place keeps the soft step it was given with, and sign-up shows it';
END $$;

DO $$
BEGIN
  IF has_function_privilege('anon', 'set_founder_next_price(uuid,integer,integer,boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'platform_founder_prices()', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL anon reaches founder prices';
  END IF;
  RAISE NOTICE 'ok  visitors can''t reach founder prices';
END $$;
