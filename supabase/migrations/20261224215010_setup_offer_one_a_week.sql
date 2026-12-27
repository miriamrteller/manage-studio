-- Set-up offers go out one a week (owner, 23 Dec 2026: "i can only do 1 per week basically").
-- assign_setup_offers takes p_gap_days: with it, a new place is given only when no offer is
-- waiting for an answer and none was paid for in the last p_gap_days days, and only one at a
-- time. A declined or expired offer passes its place on straight away. Plan payments never wait
-- for any of this.

DROP FUNCTION IF EXISTS assign_setup_offers(INT, INT, INT, INT, INT);
CREATE OR REPLACE FUNCTION assign_setup_offers(
  p_places       INT,
  p_days         INT,
  p_price_agorot INT,
  p_setup_fee    INT,
  p_part_price   INT,
  -- One session a week (owner, 23 Dec 2026): with a gap, at most one new place at a time, only
  -- when no offer waits for an answer and none was paid for in the last p_gap_days days.
  -- NULL: no gap.
  p_gap_days     INT DEFAULT NULL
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
  IF p_gap_days IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM platform_setup_offers
       WHERE status IN ('open', 'accepted')
          OR (status = 'paid' AND coalesce(paid_at, offered_at) > now() - make_interval(days => p_gap_days))
    ) THEN
      RETURN;
    END IF;
    v_free := least(v_free, 1);
  END IF;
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
REVOKE ALL ON FUNCTION assign_setup_offers(INT, INT, INT, INT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION assign_setup_offers(INT, INT, INT, INT, INT, INT) TO service_role;
