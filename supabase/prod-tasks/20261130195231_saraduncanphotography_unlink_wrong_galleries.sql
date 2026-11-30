-- Photographer studio (saraduncanphotography), owner decision 30 Nov 2026: remove SmugMug
-- galleries linked to the wrong shoot, so no client sees another client's photos. Found by a
-- read-only check of every shoot's gallery against its client. Ids only; no personal data.
--
-- A gallery is unlinked, never moved: the studio's SmugMug galleries can't be listed from
-- here, so no other gallery is a confirmed match. The studio links the right one again in
-- the app (shoot > Photo shop > choose the gallery > Check gallery). No shoot is deleted.
--   1. One gallery linked to two different clients' shoots: unlinked from both, since it
--      can't be told whose it is.
--   2. One gallery on two shoots of the same client (one shoot is an import duplicate):
--      kept on the imported shoot, unlinked from the earlier duplicate.
--   3. One shoot showing a gallery named for a different family: unlinked.
-- Left alone on the owner's word: her own test shoot and one other test shoot.
--
-- Expected: UPDATE 4 (and 4 audit rows). Guard: refuses unless each shoot is in this studio,
-- still has the gallery it had at the check, and has no photo order.

DO $$
DECLARE
  v_tenant uuid;
  v_rows int;
  v_shoots CONSTANT uuid[] := ARRAY[
    '779de22d-f643-4f09-85cf-9a10528911dd',  -- 1: shared gallery Hgp6PT, client A
    'aad0ed6d-0cbb-48bb-bbf4-29e480ce0ef7',  -- 1: shared gallery Hgp6PT, client B
    '3bfabdea-8ce9-4081-83b1-be3720a6895b',  -- 2: duplicate shoot (17 Nov), gallery SHxdLG
    '90584b5c-d2ce-451b-819c-7ed1940a0ff2'   -- 3: gallery NJxnw8 named for another family
  ]::uuid[];
  v_keys CONSTANT text[] := ARRAY['Hgp6PT', 'Hgp6PT', 'SHxdLG', 'NJxnw8'];
BEGIN
  SELECT id INTO v_tenant FROM tenants WHERE subdomain = 'saraduncanphotography';
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'unlink_wrong_galleries: studio not found';
  END IF;

  IF (SELECT count(*) FROM job_photo_shops s
       JOIN unnest(v_shoots, v_keys) AS w(engagement_id, gallery_key)
         ON w.engagement_id = s.engagement_id AND w.gallery_key = s.gallery_key
      WHERE s.tenant_id = v_tenant AND s.provider = 'smugmug') <> 4 THEN
    RAISE EXCEPTION 'unlink_wrong_galleries: links changed since the check; nothing done';
  END IF;
  IF EXISTS (SELECT 1 FROM job_photo_orders WHERE engagement_id = ANY (v_shoots)) THEN
    RAISE EXCEPTION 'unlink_wrong_galleries: a shoot has a photo order; nothing done';
  END IF;
  -- The imported Gross shoot keeps its gallery.
  IF NOT EXISTS (SELECT 1 FROM job_photo_shops
                  WHERE engagement_id = 'd015029e-4df7-4b6f-9f25-92fdcafc1600'
                    AND tenant_id = v_tenant AND gallery_key = 'SHxdLG') THEN
    RAISE EXCEPTION 'unlink_wrong_galleries: the shoot that keeps the gallery has changed; nothing done';
  END IF;

  UPDATE job_photo_shops SET
    gallery_key                 = NULL,
    gallery_name                = NULL,
    gallery_web_url             = NULL,
    smugmug_check               = NULL,
    smugmug_photos              = NULL,
    smugmug_checked_at          = NULL,
    smugmug_photos_refreshed_at = NULL,
    updated_at                  = now()
  WHERE tenant_id = v_tenant AND engagement_id = ANY (v_shoots);
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 4 THEN
    RAISE EXCEPTION 'unlink_wrong_galleries: updated % rows, expected 4', v_rows;
  END IF;

  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, after_state)
  SELECT v_tenant, NULL, 'job_photo_shop.gallery_unlinked', 'engagement', w.engagement_id,
         jsonb_build_object('album_key', w.gallery_key, 'reason', 'linked to the wrong shoot (prod task)')
    FROM unnest(v_shoots, v_keys) AS w(engagement_id, gallery_key);
END $$;
