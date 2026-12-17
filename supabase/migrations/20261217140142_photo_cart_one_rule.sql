-- =============================================================================
-- Photo shop: the price of the digital photos in a cart is one SQL rule,
-- private.photo_cart_digital(), and the client cart's TypeScript mirror
-- (packages/shared/src/photoShop.ts photoCartTotal) is checked against it on the
-- same carts (supabase/tests/photo-shop/carts.json), so the two cannot drift.
-- create_job_photo_order() is unchanged apart from calling it.
-- =============================================================================

CREATE OR REPLACE FUNCTION private.photo_cart_digital(
  p_included_photos    INT,
  p_included_used      INT,
  p_price_per_photo    INT,
  p_all_photos_price   INT,
  p_kept               BIGINT,
  p_count              INT,
  p_all_photos         BOOLEAN,
  OUT included_count   INT,
  OUT total_minor      BIGINT,
  OUT problem          TEXT
)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_paid INT;
BEGIN
  included_count := 0;
  total_minor := 0;
  problem := NULL;
  IF p_count <= 0 THEN
    problem := 'no_photos';
    RETURN;
  END IF;

  included_count := LEAST(p_count, GREATEST(0, p_included_photos - p_included_used));
  v_paid := p_count - included_count;

  IF p_all_photos THEN
    IF p_all_photos_price IS NULL THEN
      included_count := 0;
      problem := 'no_all_photos_price';
      RETURN;
    END IF;
    total_minor := GREATEST(0, p_all_photos_price - p_kept);
    IF p_price_per_photo IS NOT NULL THEN
      total_minor := LEAST(total_minor, v_paid::BIGINT * p_price_per_photo);
    END IF;
    IF v_paid = 0 THEN
      total_minor := 0;
    END IF;
  ELSE
    IF v_paid > 0 AND p_price_per_photo IS NULL THEN
      included_count := 0;
      problem := 'no_price';
      RETURN;
    END IF;
    total_minor := v_paid::BIGINT * COALESCE(p_price_per_photo, 0);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION private.photo_cart_digital(INT, INT, INT, INT, BIGINT, INT, BOOLEAN) FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION private.photo_cart_digital(INT, INT, INT, INT, BIGINT, INT, BOOLEAN) IS
  'The price of the digital photos in a photo shop cart. Mirrored for the client cart by photoCartTotal (packages/shared/src/photoShop.ts); both are checked on supabase/tests/photo-shop/carts.json.';

CREATE OR REPLACE FUNCTION create_job_photo_order(
  p_engagement_id UUID,
  p_person_id     UUID,
  p_items         JSONB,
  p_all_photos    BOOLEAN DEFAULT false,
  p_label         TEXT    DEFAULT 'Photos',
  p_pay_by_cash   BOOLEAN DEFAULT false,
  p_products      JSONB   DEFAULT '[]'::jsonb
)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_shop          job_photo_shops%ROWTYPE;
  v_count         INT;
  v_pcount        INT;
  v_used_free     INT;
  v_free          INT;
  v_paid_before   BIGINT;
  v_digital_total BIGINT;
  v_problem       TEXT;
  v_products_total BIGINT := 0;
  v_total         BIGINT;
  v_order_id      UUID;
  v_request_id    UUID;
  v_token         TEXT;
  v_item          JSONB;
  v_product       tenant_photo_products%ROWTYPE;
  v_n             INT := 0;
BEGIN
  SELECT * INTO v_shop FROM job_photo_shops WHERE engagement_id = p_engagement_id FOR UPDATE;
  IF NOT FOUND OR v_shop.gallery_key IS NULL THEN
    RAISE EXCEPTION 'create_job_photo_order: shop_not_open';
  END IF;
  IF v_shop.closes_at <= now() THEN
    RAISE EXCEPTION 'create_job_photo_order: shop_closed';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM engagements e
    JOIN people p ON p.id = p_person_id AND p.tenant_id = e.tenant_id
    WHERE e.id = p_engagement_id
      AND (e.person_id = p_person_id
           OR (p.account_id IS NOT NULL AND e.person_id IN (SELECT id FROM people WHERE account_id = p.account_id)))
  ) THEN
    RAISE EXCEPTION 'create_job_photo_order: not_this_client' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'create_job_photo_order: no_photos';
  END IF;
  IF p_products IS NULL OR jsonb_typeof(p_products) <> 'array' THEN
    p_products := '[]'::jsonb;
  END IF;
  v_count := jsonb_array_length(p_items);
  v_pcount := jsonb_array_length(p_products);
  IF v_count + v_pcount = 0 THEN
    RAISE EXCEPTION 'create_job_photo_order: no_photos';
  END IF;
  IF v_count > 10000 OR v_pcount > 500 THEN
    RAISE EXCEPTION 'create_job_photo_order: too_many_photos';
  END IF;
  IF p_all_photos AND v_count = 0 THEN
    RAISE EXCEPTION 'create_job_photo_order: no_photos';
  END IF;

  -- The cart replaces this person's earlier unpaid card orders for the shoot. An order
  -- sent in to be paid in cash is kept: the studio may already be preparing it.
  UPDATE job_payment_requests r SET status = 'cancelled'
  FROM job_photo_orders o
  WHERE o.engagement_id = p_engagement_id AND o.person_id = p_person_id
    AND o.status = 'awaiting_payment' AND NOT o.pay_by_cash AND r.id = o.job_payment_request_id
    AND r.status IN ('pending', 'sent');

  -- Free photos already used and money kept so far, digital files only.
  SELECT COALESCE(SUM(CASE WHEN i.included THEN 1 ELSE 0 END), 0),
         COALESCE(SUM(CASE WHEN o.status IN ('paid', 'delivered') THEN i.price_minor ELSE 0 END), 0)
    INTO v_used_free, v_paid_before
  FROM job_photo_order_items i
  JOIN job_photo_orders o ON o.id = i.order_id
  WHERE i.engagement_id = p_engagement_id AND i.voided_at IS NULL AND i.kind = 'digital';

  SELECT d.included_count, d.total_minor, d.problem INTO v_free, v_digital_total, v_problem
  FROM private.photo_cart_digital(
    v_shop.included_photos, v_used_free, v_shop.price_per_photo_minor,
    v_shop.all_photos_price_minor, v_paid_before, v_count, p_all_photos
  ) d;
  IF v_problem IN ('no_price', 'no_all_photos_price') THEN
    RAISE EXCEPTION 'create_job_photo_order: %', v_problem;
  END IF;

  -- Products: priced from the studio's own active products.
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_products) LOOP
    SELECT * INTO v_product FROM tenant_photo_products
    WHERE id = NULLIF(v_item->>'product_id', '')::UUID AND tenant_id = v_shop.tenant_id AND active;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'create_job_photo_order: product_not_found';
    END IF;
    v_products_total := v_products_total + v_product.price_minor;
  END LOOP;

  v_total := v_digital_total + v_products_total;
  IF v_total > 2147483647 THEN
    RAISE EXCEPTION 'create_job_photo_order: total_too_large';
  END IF;

  IF v_total > 0 THEN
    INSERT INTO job_payment_requests (tenant_id, engagement_id, label, amount_minor, currency, max_installments)
    VALUES (v_shop.tenant_id, p_engagement_id,
            left(COALESCE(NULLIF(trim(p_label), ''), 'Photos'), 120), v_total::INT, v_shop.currency, 1)
    RETURNING id, public_token INTO v_request_id, v_token;
  END IF;

  INSERT INTO job_photo_orders (
    tenant_id, engagement_id, person_id, status, all_photos, photo_count, product_count, included_count,
    total_minor, currency, paid_at, job_payment_request_id, pay_by_cash
  ) VALUES (
    v_shop.tenant_id, p_engagement_id, p_person_id,
    CASE WHEN v_total = 0 THEN 'paid' ELSE 'awaiting_payment' END,
    p_all_photos, v_count, v_pcount, v_free, v_total::INT, v_shop.currency,
    CASE WHEN v_total = 0 THEN now() END, v_request_id, COALESCE(p_pay_by_cash, false) AND v_total > 0
  )
  RETURNING id INTO v_order_id;

  -- Digital files: free photos first, then paid; with "all photos" the price sits on the order.
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_n := v_n + 1;
    BEGIN
      INSERT INTO job_photo_order_items (order_id, tenant_id, engagement_id, image_key, file_name, included, price_minor, kind)
      VALUES (
        v_order_id, v_shop.tenant_id, p_engagement_id,
        trim(v_item->>'image_key'), trim(v_item->>'file_name'),
        v_n <= v_free,
        CASE WHEN v_n <= v_free OR p_all_photos THEN 0 ELSE v_shop.price_per_photo_minor END,
        'digital'
      );
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'create_job_photo_order: already_bought %', v_item->>'image_key';
    END;
  END LOOP;

  IF p_all_photos AND v_digital_total > 0 THEN
    -- Spread the bundle price over the paid digital lines so per-photo sums stay true.
    UPDATE job_photo_order_items SET price_minor = v_digital_total / GREATEST(1, v_count - v_free)
    WHERE order_id = v_order_id AND NOT included AND kind = 'digital';
    UPDATE job_photo_order_items SET price_minor = price_minor + v_digital_total % GREATEST(1, v_count - v_free)
    WHERE id = (SELECT id FROM job_photo_order_items WHERE order_id = v_order_id AND NOT included AND kind = 'digital'
                ORDER BY created_at, id LIMIT 1);
  END IF;

  -- Product lines, named and priced as now.
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_products) LOOP
    SELECT * INTO v_product FROM tenant_photo_products
    WHERE id = (v_item->>'product_id')::UUID AND tenant_id = v_shop.tenant_id;
    INSERT INTO job_photo_order_items (
      order_id, tenant_id, engagement_id, image_key, file_name, included, price_minor,
      kind, product_id, product_name_en, product_name_he, product_size
    ) VALUES (
      v_order_id, v_shop.tenant_id, p_engagement_id,
      trim(v_item->>'image_key'), trim(v_item->>'file_name'), false, v_product.price_minor,
      'product', v_product.id, trim(v_product.name_en), trim(v_product.name_he), NULLIF(trim(v_product.size_label), '')
    );
  END LOOP;

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, after_state)
  VALUES (v_shop.tenant_id, NULL, 'job_photo_order.created', 'engagement', p_engagement_id,
          jsonb_build_object('order_id', v_order_id, 'photo_count', v_count, 'product_count', v_pcount,
                             'included', v_free, 'total_minor', v_total, 'all_photos', p_all_photos,
                             'pay_by_cash', COALESCE(p_pay_by_cash, false) AND v_total > 0));

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'status', CASE WHEN v_total = 0 THEN 'paid' ELSE 'awaiting_payment' END,
    'photo_count', v_count,
    'product_count', v_pcount,
    'included_count', v_free,
    'total_minor', v_total,
    'currency', v_shop.currency,
    'job_payment_request_id', v_request_id,
    'pay_token', v_token,
    'pay_by_cash', COALESCE(p_pay_by_cash, false) AND v_total > 0
  );
END;
$$;
REVOKE ALL ON FUNCTION create_job_photo_order(UUID, UUID, JSONB, BOOLEAN, TEXT, BOOLEAN, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION create_job_photo_order(UUID, UUID, JSONB, BOOLEAN, TEXT, BOOLEAN, JSONB) TO service_role;
