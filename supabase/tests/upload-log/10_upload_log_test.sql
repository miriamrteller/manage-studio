-- Upload log: log_upload() and who can read upload_log.
CREATE TEMP TABLE ids AS SELECT
  gen_random_uuid() AS studio, gen_random_uuid() AS other_studio,
  gen_random_uuid() AS admin, gen_random_uuid() AS other_admin,
  gen_random_uuid() AS parent, gen_random_uuid() AS owner,
  gen_random_uuid() AS attempt;
GRANT SELECT ON ids TO authenticated;

INSERT INTO tenants (id, name, subdomain, contact_email, skin)
SELECT studio, 'Studio', 'ci-u-' || substr(md5(random()::text), 1, 8), 's@example.test', 'generic' FROM ids
UNION ALL
SELECT other_studio, 'Other', 'ci-uo-' || substr(md5(random()::text), 1, 8), 'o@example.test', 'generic' FROM ids;

INSERT INTO auth.users (id, email)
SELECT admin, 'ci-admin@example.test' FROM ids
UNION ALL SELECT other_admin, 'ci-other@example.test' FROM ids
UNION ALL SELECT parent, 'ci-parent@example.test' FROM ids
UNION ALL SELECT owner, 'ci-owner@example.test' FROM ids;

INSERT INTO platform_owner_emails (email) VALUES ('ci-owner@example.test') ON CONFLICT DO NOTHING;

INSERT INTO user_profiles (id, tenant_id, role, email)
SELECT admin, studio, ARRAY['tenant_admin'], 'ci-admin@example.test' FROM ids
UNION ALL SELECT other_admin, other_studio, ARRAY['tenant_admin'], 'ci-other@example.test' FROM ids
UNION ALL SELECT parent, studio, ARRAY['parent'], 'ci-parent@example.test' FROM ids
UNION ALL SELECT owner, NULL::uuid, ARRAY['super_admin'], 'ci-owner@example.test' FROM ids
ON CONFLICT (id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, role = EXCLUDED.role, email = EXCLUDED.email;

CREATE FUNCTION pg_temp.act_as(p_user uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, false);
  SELECT set_config('request.jwt.claim.sub', p_user::text, false);
$$;

SET ROLE authenticated;

-- 1. A studio admin records an upload that failed in the browser; personal data is scrubbed.
DO $$
DECLARE v_ok boolean; v_count int;
BEGIN
  PERFORM pg_temp.act_as((SELECT admin FROM ids));
  v_ok := log_upload((SELECT attempt FROM ids), jsonb_build_object(
    'kind', 'client_sheet', 'outcome', 'failed', 'last_step', 'save',
    'file_type', 'xlsx', 'file_size_kb', 12, 'rows_total', 40,
    'error_message', 'duplicate key Key (email)=(dana@example.com) call +972 50-123-4567',
    'shown_message', 'Could not import. Write to dana@example.com',
    'steps', jsonb_build_array(
      jsonb_build_object('step', 'file_chosen', 'at', '2026-12-24T11:00:00Z', 'ok', true),
      jsonb_build_object('step', 'save', 'at', '2026-12-24T11:01:00Z', 'ok', false, 'note', 'row of dana@example.com')),
    'left_out', jsonb_build_array(
      jsonb_build_object('row', 4, 'reason', 'no_name'),
      jsonb_build_object('row', 'Dana', 'reason', 'x'),
      jsonb_build_object('row', 9, 'reason', 'Dana Levi'))));
  IF v_ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL admin could not log'; END IF;

  -- The studio admin cannot read the log.
  SELECT count(*) INTO v_count FROM upload_log;
  IF v_count <> 0 THEN RAISE EXCEPTION 'FAIL studio admin reads upload_log (% rows)', v_count; END IF;
  RAISE NOTICE 'ok  admin records an upload and cannot read the log';
END;
$$;

-- 2. Someone else's attempt is never touched; parents and signed-out callers record nothing.
DO $$
DECLARE v_ok boolean;
BEGIN
  PERFORM pg_temp.act_as((SELECT other_admin FROM ids));
  v_ok := log_upload((SELECT attempt FROM ids), '{"kind":"money_sheet","outcome":"done"}');
  IF v_ok THEN RAISE EXCEPTION 'FAIL another studio changed the attempt'; END IF;

  PERFORM pg_temp.act_as((SELECT parent FROM ids));
  v_ok := log_upload(gen_random_uuid(), '{"kind":"client_sheet"}');
  IF v_ok THEN RAISE EXCEPTION 'FAIL a parent wrote to the upload log'; END IF;

  PERFORM set_config('request.jwt.claim.sub', '', false);
  v_ok := log_upload(gen_random_uuid(), '{"kind":"client_sheet"}');
  IF v_ok THEN RAISE EXCEPTION 'FAIL signed out caller wrote to the upload log'; END IF;

  -- Bad input never raises.
  PERFORM pg_temp.act_as((SELECT admin FROM ids));
  v_ok := log_upload(gen_random_uuid(), '"not an object"');
  IF v_ok THEN RAISE EXCEPTION 'FAIL non-object accepted'; END IF;
  v_ok := log_upload(gen_random_uuid(), '{"kind":"nonsense","outcome":"nonsense","rows_total":"many","steps":"x"}');
  IF v_ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL odd values should be cleaned, not refused'; END IF;
  RAISE NOTICE 'ok  only the studio''s own admin writes, bad input never raises';
END;
$$;

-- 3. The same attempt is updated later (the browser sends again when the studio retries).
DO $$
DECLARE v_ok boolean;
BEGIN
  PERFORM pg_temp.act_as((SELECT admin FROM ids));
  v_ok := log_upload((SELECT attempt FROM ids), jsonb_build_object(
    'kind', 'client_sheet', 'outcome', 'done', 'rows_saved', 38,
    'batch_id', gen_random_uuid()::text,
    'steps', jsonb_build_array(
      jsonb_build_object('step', 'file_chosen', 'at', '2026-12-24T11:00:00Z', 'ok', true),
      jsonb_build_object('step', 'save', 'at', '2026-12-24T11:01:00Z', 'ok', false),
      jsonb_build_object('step', 'finished', 'at', '2026-12-24T11:02:00Z', 'ok', true))));
  IF v_ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL update refused'; END IF;
  RAISE NOTICE 'ok  the attempt is updated in place';
END;
$$;

-- 4. The platform owner reads it, with nothing personal in it.
DO $$
DECLARE r upload_log;
BEGIN
  PERFORM pg_temp.act_as((SELECT owner FROM ids));
  SELECT * INTO r FROM upload_log WHERE id = (SELECT attempt FROM ids);
  IF r.id IS NULL THEN RAISE EXCEPTION 'FAIL platform owner cannot read'; END IF;
  IF r.tenant_id <> (SELECT studio FROM ids) THEN RAISE EXCEPTION 'FAIL wrong studio'; END IF;
  IF r.outcome <> 'done' OR r.rows_saved <> 38 OR r.rows_total <> 40 OR r.batch_id IS NULL THEN
    RAISE EXCEPTION 'FAIL update not kept: %', row_to_json(r);
  END IF;
  IF jsonb_array_length(r.steps) <> 3 THEN RAISE EXCEPTION 'FAIL steps: %', r.steps; END IF;
  IF row_to_json(r)::text ~* 'dana|example\.com|123-4567' THEN
    RAISE EXCEPTION 'FAIL personal data kept: %', row_to_json(r);
  END IF;
  IF r.error_message IS NULL OR r.error_message <> 'duplicate key Key (email)=[value] call [phone]' THEN
    RAISE EXCEPTION 'FAIL technical error lost: %', r.error_message;
  END IF;
  IF r.left_out <> '[{"row": 4, "reason": "no_name"}, {"row": 9, "reason": "other"}]'::jsonb THEN
    RAISE EXCEPTION 'FAIL left_out: %', r.left_out;
  END IF;
  IF (SELECT count(*) FROM upload_log WHERE kind = 'other') <> 1 THEN
    RAISE EXCEPTION 'FAIL odd kind not stored as other';
  END IF;
  RAISE NOTICE 'ok  platform owner reads the log, nothing personal kept';
END;
$$;

-- 5. Nobody writes to the table directly.
DO $$
BEGIN
  PERFORM pg_temp.act_as((SELECT admin FROM ids));
  BEGIN
    INSERT INTO upload_log (id, tenant_id, kind) VALUES (gen_random_uuid(), (SELECT studio FROM ids), 'other');
    RAISE EXCEPTION 'FAIL direct insert allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'ok  no direct writes';
END;
$$;
RESET ROLE;
