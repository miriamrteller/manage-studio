-- The ₪99 set-up offer buys the full set-up OR help with one part (owner, 23 Dec 2026): the
-- studio picks on the offer page. A studio that already paid for help with a part gets back the
-- difference between the part price and the offer price, as one that paid the full set-up does.
-- One that reached the full set-up through all the parts counts as having paid the full set-up.

-- The part the offer was used for (NULL = the full set-up).
ALTER TABLE platform_setup_offers
  ADD COLUMN IF NOT EXISTS chosen_part TEXT;
ALTER TABLE platform_setup_offers DROP CONSTRAINT IF EXISTS platform_setup_offers_chosen_part_check;
ALTER TABLE platform_setup_offers ADD CONSTRAINT platform_setup_offers_chosen_part_check
  CHECK (chosen_part IS NULL OR chosen_part IN ('cards', 'data', 'offer'));
COMMENT ON COLUMN platform_setup_offers.chosen_part IS
  'The help part the offer price paid for (cards, data, offer). NULL: the full set-up.';

DROP FUNCTION IF EXISTS assign_setup_offers(INT, INT, INT, INT);
CREATE OR REPLACE FUNCTION assign_setup_offers(
  p_places       INT,
  p_days         INT,
  p_price_agorot INT,
  p_setup_fee    INT,
  p_part_price   INT
)
RETURNS SETOF platform_setup_offers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_taken INT;
  v_free  INT;
BEGIN
  IF NOT is_service_role() THEN
    RAISE EXCEPTION 'assign_setup_offers: service_role only' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_places IS NULL OR p_places < 0 OR p_days IS NULL OR p_days < 1 THEN
    RAISE EXCEPTION 'p_places and p_days are required';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('assign_setup_offers'));

  UPDATE platform_setup_offers
     SET status = 'expired', updated_at = now()
   WHERE status IN ('open', 'accepted') AND expires_at IS NOT NULL AND expires_at <= now();

  SELECT count(*) INTO v_taken FROM platform_setup_offers WHERE status IN ('open', 'accepted', 'paid');
  v_free := greatest(p_places - v_taken, 0);
  IF v_free = 0 THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH first_real AS (
    SELECT DISTINCT ON (p.tenant_id) p.tenant_id, p.id,
           greatest(coalesce(p.setup_agorot, 0), coalesce((
             SELECT max(sp.amount_agorot) FROM platform_setup_purchases sp
              WHERE sp.tenant_id = p.tenant_id AND sp.status = 'succeeded' AND sp.live_price
           ), 0)) AS setup_agorot,
           coalesce(p.help_agorot, 0) + coalesce((
             SELECT sum(hp.amount_agorot) FROM platform_help_purchases hp
              WHERE hp.tenant_id = p.tenant_id AND hp.status = 'succeeded' AND hp.live_price
           ), 0) AS help_agorot,
           (SELECT s.help_parts[1] FROM studio_subscriptions s WHERE s.tenant_id = p.tenant_id) AS first_part,
           p.updated_at
      FROM platform_payments p
      JOIN tenants t ON t.id = p.tenant_id
     WHERE p.status = 'succeeded'
       AND p.live_price
       AND t.signup_source = 'self_serve'
       AND NOT EXISTS (SELECT 1 FROM platform_setup_offers o WHERE o.tenant_id = p.tenant_id)
     ORDER BY p.tenant_id, p.updated_at, p.id
  ), next_up AS (
    SELECT f.*,
           CASE
             -- Full set-up paid, or reached through all the parts (they add up to the fee).
             WHEN f.setup_agorot >= p_setup_fee OR f.setup_agorot + f.help_agorot >= p_setup_fee THEN 'full'
             WHEN p_part_price IS NOT NULL AND f.help_agorot >= p_part_price AND f.first_part IS NOT NULL THEN 'part'
             ELSE 'none'
           END AS paid_for
      FROM first_real f ORDER BY f.updated_at, f.id LIMIT v_free
  ), created AS (
  INSERT INTO platform_setup_offers AS o (
    tenant_id, kind, status, first_payment_id, price_agorot, expires_at, refund_agorot, chosen_part
  )
  SELECT n.tenant_id,
         CASE WHEN n.paid_for = 'none' THEN 'offer' ELSE 'refund' END,
         CASE WHEN n.paid_for = 'none' THEN 'open' ELSE 'paid' END,
         n.id,
         p_price_agorot,
         CASE WHEN n.paid_for = 'none' THEN now() + make_interval(days => p_days) END,
         CASE n.paid_for
           WHEN 'full' THEN least(n.setup_agorot + n.help_agorot, greatest(n.setup_agorot, p_setup_fee)) - p_price_agorot
           WHEN 'part' THEN p_part_price - p_price_agorot
         END,
         CASE WHEN n.paid_for = 'part' THEN n.first_part END
    FROM next_up n
  ON CONFLICT (tenant_id) DO NOTHING
  RETURNING o.*
  )
  SELECT * FROM created;
END;
$$;
REVOKE ALL ON FUNCTION assign_setup_offers(INT, INT, INT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION assign_setup_offers(INT, INT, INT, INT, INT) TO service_role;

-- The admin's own offer now also says which part it paid for, and which parts the studio
-- already has (those can't be picked again).
DROP FUNCTION IF EXISTS my_setup_offer();
CREATE OR REPLACE FUNCTION my_setup_offer()
RETURNS TABLE (
  kind          TEXT,
  status        TEXT,
  price_agorot  INT,
  expires_at    TIMESTAMPTZ,
  charge_status TEXT,
  refund_agorot INT,
  card_last4    TEXT,
  chosen_part   TEXT,
  help_parts    TEXT[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant UUID := get_my_tenant_id();
BEGIN
  IF v_tenant IS NULL OR NOT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = auth.uid() AND tenant_id = v_tenant AND 'tenant_admin' = ANY(role)
  ) THEN
    RAISE EXCEPTION 'tenant_admin role required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT o.kind, o.status, o.price_agorot, o.expires_at, o.charge_status, o.refund_agorot, s.card_last4,
         o.chosen_part, coalesce(s.help_parts, '{}'::TEXT[])
    FROM platform_setup_offers o
    LEFT JOIN studio_subscriptions s ON s.tenant_id = o.tenant_id
   WHERE o.tenant_id = v_tenant;
END;
$$;
REVOKE ALL ON FUNCTION my_setup_offer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION my_setup_offer() TO authenticated;

-- What the studio has paid for help so far (the ₪390 limit on help) also counts a part bought
-- through the offer, less any part difference refunded to it.
CREATE OR REPLACE FUNCTION studio_help_paid_agorot(p_tenant_id UUID)
RETURNS INT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT greatest(0, (
    coalesce((SELECT sum(help_agorot) FROM platform_payments
               WHERE tenant_id = p_tenant_id AND status = 'succeeded'), 0)
  + coalesce((SELECT sum(amount_agorot) FROM platform_help_purchases
               WHERE tenant_id = p_tenant_id AND status = 'succeeded'), 0)
  + coalesce((SELECT sum(charge_amount_agorot) FROM platform_setup_offers
               WHERE tenant_id = p_tenant_id AND kind = 'offer' AND status = 'paid'
                 AND charge_status = 'succeeded' AND chosen_part IS NOT NULL), 0)
  - coalesce((SELECT sum(refund_agorot) FROM platform_setup_offers
               WHERE tenant_id = p_tenant_id AND kind = 'refund' AND refund_status = 'refunded'
                 AND chosen_part IS NOT NULL), 0)
  ))::INT;
$$;
REVOKE ALL ON FUNCTION studio_help_paid_agorot(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION studio_help_paid_agorot(UUID) TO service_role;
