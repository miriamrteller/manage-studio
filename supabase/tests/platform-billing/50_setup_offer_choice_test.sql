-- The set-up offer covers full set-up or help with one part: a studio that already paid for a
-- help part with its plan gets a refund place for one part (part price minus the offer price),
-- naming the part; the admin sees the part and the parts they have.
\o /dev/null
DELETE FROM platform_setup_offers;
DELETE FROM platform_payments;
SET session_replication_role = replica;
INSERT INTO tenants (id, name, subdomain, contact_email, skin, business_preset, signup_source) VALUES
 ('a0000000-0000-4000-8000-0000000000d1','P1','p1','p1@x.test','generic','services','self_serve'),
 ('a0000000-0000-4000-8000-0000000000d2','P2','p2','p2@x.test','generic','services','self_serve');
SET session_replication_role = origin;
INSERT INTO studio_subscriptions (tenant_id, help_parts) VALUES
 ('a0000000-0000-4000-8000-0000000000d1', ARRAY['data', 'offer']);
-- P1 paid two parts with its plan; P2 paid only the plan.
INSERT INTO platform_payments (tenant_id, period_month, amount_agorot, help_parts, help_agorot, status, live_price, updated_at) VALUES
 ('a0000000-0000-4000-8000-0000000000d1', '2027-01-01', 52700, ARRAY['data', 'offer'], 29800, 'succeeded', true, now() - interval '3 days'),
 ('a0000000-0000-4000-8000-0000000000d2', '2027-01-01', 22900, '{}', 0, 'succeeded', true, now() - interval '2 days');
\o

DO $$
DECLARE
  r RECORD;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', false);
  PERFORM * FROM assign_setup_offers(3, 7, 9900, 39000, 14900);
  SELECT * INTO r FROM platform_setup_offers WHERE tenant_id = 'a0000000-0000-4000-8000-0000000000d1';
  IF r.kind <> 'refund' OR r.status <> 'paid' OR r.refund_agorot <> 5000 OR r.chosen_part <> 'data' OR r.expires_at IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL part refund place %', r;
  END IF;
  SELECT * INTO r FROM platform_setup_offers WHERE tenant_id = 'a0000000-0000-4000-8000-0000000000d2';
  IF r.kind <> 'offer' OR r.status <> 'open' OR r.chosen_part IS NOT NULL OR r.refund_agorot IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL plain offer %', r;
  END IF;
  RAISE NOTICE 'ok  a studio that paid for a help part gets one part''s difference back';

  BEGIN
    UPDATE platform_setup_offers SET chosen_part = 'massage' WHERE tenant_id = 'a0000000-0000-4000-8000-0000000000d2';
    RAISE EXCEPTION 'FAIL an unknown part was stored';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  INSERT INTO auth.users (id, email) VALUES ('b0000000-0000-4000-8000-0000000000d1', 'p1admin@x.test') ON CONFLICT DO NOTHING;
  INSERT INTO user_profiles (id, tenant_id, role, email)
  VALUES ('b0000000-0000-4000-8000-0000000000d1', 'a0000000-0000-4000-8000-0000000000d1', '{tenant_admin}', 'p1admin@x.test')
  ON CONFLICT (id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, role = EXCLUDED.role;
  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', false);
  PERFORM set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-0000000000d1', false);
  SELECT * INTO r FROM my_setup_offer();
  IF r.chosen_part <> 'data' OR r.help_parts IS DISTINCT FROM ARRAY['data', 'offer']::TEXT[] THEN
    RAISE EXCEPTION 'FAIL admin view %', r;
  END IF;
  RAISE NOTICE 'ok  the admin sees the part and the parts they have';
END $$;

-- The ₪390 limit on help counts a part bought through the offer, less a part difference refunded.
DO $$
DECLARE
  n INT;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', false);
  -- P1: ₪298 for two parts with its plan, then ₪50 back.
  UPDATE platform_setup_offers SET refund_status = 'refunded' WHERE tenant_id = 'a0000000-0000-4000-8000-0000000000d1';
  n := studio_help_paid_agorot('a0000000-0000-4000-8000-0000000000d1');
  IF n <> 24800 THEN RAISE EXCEPTION 'FAIL P1 help paid %', n; END IF;
  -- P2: ₪99 for one part through the offer.
  UPDATE platform_setup_offers SET status = 'paid', charge_status = 'succeeded', charge_amount_agorot = 9900, chosen_part = 'cards'
   WHERE tenant_id = 'a0000000-0000-4000-8000-0000000000d2';
  n := studio_help_paid_agorot('a0000000-0000-4000-8000-0000000000d2');
  IF n <> 9900 THEN RAISE EXCEPTION 'FAIL P2 help paid %', n; END IF;
  RAISE NOTICE 'ok  the help limit counts the offer part and the part refund';
END $$;
