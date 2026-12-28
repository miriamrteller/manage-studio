-- AI assistant links (owner yes, 28 Dec 2026): create_agent_link, switch_off_agent_link,
-- use_agent_link, finance_summary_for_tenant, and who can read agent_links.
CREATE TEMP TABLE ids AS SELECT
  gen_random_uuid() AS studio, gen_random_uuid() AS other_studio,
  gen_random_uuid() AS admin, gen_random_uuid() AS other_admin,
  gen_random_uuid() AS parent;
GRANT SELECT ON ids TO authenticated, service_role;
CREATE TEMP TABLE made (who text, id uuid, key text);
GRANT SELECT, INSERT ON made TO authenticated, service_role;

INSERT INTO tenants (id, name, subdomain, contact_email, skin)
SELECT studio, 'Studio', 'ci-a-' || substr(md5(random()::text), 1, 8), 's@example.test', 'generic' FROM ids
UNION ALL
SELECT other_studio, 'Other', 'ci-ao-' || substr(md5(random()::text), 1, 8), 'o@example.test', 'generic' FROM ids;

INSERT INTO auth.users (id, email)
SELECT admin, 'ci-admin@example.test' FROM ids
UNION ALL SELECT other_admin, 'ci-other@example.test' FROM ids
UNION ALL SELECT parent, 'ci-parent@example.test' FROM ids;

INSERT INTO user_profiles (id, tenant_id, role, email)
SELECT admin, studio, ARRAY['tenant_admin'], 'ci-admin@example.test' FROM ids
UNION ALL SELECT other_admin, other_studio, ARRAY['tenant_admin'], 'ci-other@example.test' FROM ids
UNION ALL SELECT parent, studio, ARRAY['parent'], 'ci-parent@example.test' FROM ids
ON CONFLICT (id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, role = EXCLUDED.role, email = EXCLUDED.email;

CREATE FUNCTION pg_temp.act_as(p_user uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, false);
  SELECT set_config('request.jwt.claim.sub', p_user::text, false);
$$;

SET ROLE authenticated;

-- 1. A studio admin makes a link: the key comes back once, only its hash is stored.
DO $$
DECLARE v jsonb; v_hash text;
BEGIN
  PERFORM pg_temp.act_as((SELECT admin FROM ids));
  v := create_agent_link('My AI assistant', false);
  IF (v->>'key') !~ '^osk_[0-9a-f]{48}$' THEN RAISE EXCEPTION 'FAIL key shape %', v->>'key'; END IF;
  INSERT INTO made VALUES ('admin', (v->>'id')::uuid, v->>'key');
  IF (SELECT count(*) FROM agent_links) <> 1 THEN RAISE EXCEPTION 'FAIL admin does not see own link'; END IF;
  BEGIN
    SELECT key_hash INTO v_hash FROM agent_links LIMIT 1;
    RAISE EXCEPTION 'FAIL admin can read key_hash';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'ok  admin makes a link; key shown once; hash not readable';
END;
$$;

-- 2. Another studio's admin and a parent can't see it or make one.
DO $$
BEGIN
  PERFORM pg_temp.act_as((SELECT other_admin FROM ids));
  IF (SELECT count(*) FROM agent_links) <> 0 THEN RAISE EXCEPTION 'FAIL other studio sees the link'; END IF;
  IF switch_off_agent_link((SELECT id FROM made WHERE who = 'admin')) THEN RAISE EXCEPTION 'FAIL other studio switched it off'; END IF;
  PERFORM pg_temp.act_as((SELECT parent FROM ids));
  IF (SELECT count(*) FROM agent_links) <> 0 THEN RAISE EXCEPTION 'FAIL parent sees the link'; END IF;
  BEGIN
    PERFORM create_agent_link('x', false);
    RAISE EXCEPTION 'FAIL parent made a link';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM use_agent_link('x', 300);
    RAISE EXCEPTION 'FAIL signed-in user can call use_agent_link';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM finance_summary_for_tenant((SELECT other_studio FROM ids), '2026-01-01', '2026-12-31');
    RAISE EXCEPTION 'FAIL signed-in user can read any studio summary';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'ok  other studios and parents can do nothing';
END;
$$;

RESET ROLE;
SET ROLE service_role;

-- 3. The server finds the link by its key's hash, counts reads, and stops at the day's limit.
DO $$
DECLARE r record; v_key text := (SELECT key FROM made WHERE who = 'admin');
        v_hash text := encode(sha256(convert_to(v_key, 'UTF8')), 'hex');
BEGIN
  SELECT * INTO r FROM use_agent_link(v_hash, 2);
  IF r.tenant_id <> (SELECT studio FROM ids) OR NOT r.allowed OR r.show_names THEN RAISE EXCEPTION 'FAIL first read %', r; END IF;
  SELECT * INTO r FROM use_agent_link(v_hash, 2);
  IF NOT r.allowed THEN RAISE EXCEPTION 'FAIL second read refused'; END IF;
  SELECT * INTO r FROM use_agent_link(v_hash, 2);
  IF r.allowed THEN RAISE EXCEPTION 'FAIL third read allowed over the limit'; END IF;
  IF (SELECT reads_count FROM agent_links WHERE id = (SELECT id FROM made WHERE who = 'admin')) <> 2 THEN
    RAISE EXCEPTION 'FAIL reads not counted';
  END IF;
  IF EXISTS (SELECT 1 FROM use_agent_link(encode(sha256(convert_to('osk_wrong', 'UTF8')), 'hex'), 300)) THEN
    RAISE EXCEPTION 'FAIL unknown key found a link';
  END IF;
  PERFORM * FROM finance_summary_for_tenant((SELECT studio FROM ids), '2026-01-01', '2026-12-31');
  RAISE NOTICE 'ok  server reads by hash, counts reads, caps the day';
END;
$$;

RESET ROLE;
SET ROLE authenticated;

-- 4. Switched off: the server no longer finds it.
DO $$
BEGIN
  PERFORM pg_temp.act_as((SELECT admin FROM ids));
  IF NOT switch_off_agent_link((SELECT id FROM made WHERE who = 'admin')) THEN RAISE EXCEPTION 'FAIL switch off'; END IF;
END;
$$;
RESET ROLE;
SET ROLE service_role;
DO $$
DECLARE v_hash text := encode(sha256(convert_to((SELECT key FROM made WHERE who = 'admin'), 'UTF8')), 'hex');
BEGIN
  IF EXISTS (SELECT 1 FROM use_agent_link(v_hash, 300)) THEN RAISE EXCEPTION 'FAIL switched-off link still works'; END IF;
  RAISE NOTICE 'ok  a switched-off link stops at once';
END;
$$;
RESET ROLE;
