-- The cart price in the database (private.photo_cart_digital) and the client cart
-- (packages/shared/src/photoShop.ts photoCartTotal) give the same answer on carts.json.
-- run.sh passes the file in as :carts.
CREATE TEMP TABLE carts AS SELECT c FROM jsonb_array_elements(:'carts'::jsonb) c;

DO $$
DECLARE
  v_cart JSONB;
  v_got  RECORD;
  v_want JSONB;
BEGIN
  FOR v_cart IN SELECT c FROM carts LOOP
    SELECT * INTO v_got FROM private.photo_cart_digital(
      (v_cart->'prices'->>'includedPhotos')::INT,
      (v_cart->'prices'->>'includedUsed')::INT,
      (v_cart->'prices'->>'pricePerPhotoMinor')::INT,
      (v_cart->'prices'->>'allPhotosPriceMinor')::INT,
      (v_cart->'prices'->>'keptMinor')::BIGINT,
      (v_cart->>'count')::INT,
      (v_cart->>'allPhotos')::BOOLEAN
    );
    v_want := v_cart->'expected';
    IF v_got.included_count <> (v_want->>'includedCount')::INT
       OR v_got.total_minor <> (v_want->>'totalMinor')::BIGINT
       OR v_got.problem IS DISTINCT FROM v_want->>'problem' THEN
      RAISE EXCEPTION 'FAIL cart "%": got % % %, expected %',
        v_cart->>'name', v_got.included_count, v_got.total_minor, v_got.problem, v_want;
    END IF;
  END LOOP;
END;
$$;

SELECT 'photo cart: database and client agree' AS result;
