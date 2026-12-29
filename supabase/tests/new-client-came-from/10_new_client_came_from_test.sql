-- New client forms ask where the client came from (owner, 29 Dec 2026): saved with the project in
-- one go, or not at all; a client the studio already has keeps the answer they have.
CREATE TEMP TABLE cf AS SELECT
  gen_random_uuid() AS studio, gen_random_uuid() AS other_studio, gen_random_uuid() AS admin,
  gen_random_uuid() AS other_admin, gen_random_uuid() AS client_login, gen_random_uuid() AS package,
  gen_random_uuid() AS source, gen_random_uuid() AS other_source,
  gen_random_uuid() AS answered, gen_random_uuid() AS empty_client, gen_random_uuid() AS other_client;

INSERT INTO tenants (id, name, subdomain, contact_email)
SELECT studio, 'Came from studio', 'cf-' || substr(md5(random()::text), 1, 8), 'cf@example.test' FROM cf
UNION ALL
SELECT other_studio, 'Other', 'cf-o-' || substr(md5(random()::text), 1, 8), 'cfo@example.test' FROM cf;
INSERT INTO auth.users (id, email)
SELECT admin, 'cf-admin@example.test' FROM cf
UNION ALL SELECT other_admin, 'cf-other@example.test' FROM cf
UNION ALL SELECT client_login, 'cf-client@example.test' FROM cf;
INSERT INTO user_profiles (id, tenant_id, role, email)
SELECT admin, studio, ARRAY['tenant_admin'], 'cf-admin@example.test' FROM cf
UNION ALL SELECT other_admin, other_studio, ARRAY['tenant_admin'], 'cf-other@example.test' FROM cf
UNION ALL SELECT client_login, studio, ARRAY['student'], 'cf-client@example.test' FROM cf
ON CONFLICT (id) DO UPDATE SET tenant_id = EXCLUDED.tenant_id, role = EXCLUDED.role, email = EXCLUDED.email;

INSERT INTO client_sources (id, tenant_id, name)
SELECT source, studio, 'Spring fair' FROM cf UNION ALL SELECT other_source, other_studio, 'Theirs' FROM cf;
INSERT INTO people (id, tenant_id, name, email, came_from_channel, referred_by_name)
SELECT answered, studio, 'Orla Quill', 'orla@example.test', 'instagram', 'Rena' FROM cf
UNION ALL SELECT empty_client, studio, 'Tal Thornby', 'tal@example.test', NULL, NULL FROM cf
UNION ALL SELECT other_client, other_studio, 'Elsewhere', 'elsewhere@example.test', NULL, NULL FROM cf;
INSERT INTO offerings (id, tenant_id, name, offering_type, duration_mins, price_minor)
SELECT package, studio, 'Family package', 'appointment', 60, 100000 FROM cf;

CREATE FUNCTION pg_temp.act_as(p_user uuid) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, false);
  SELECT set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), false);
$$;
CREATE FUNCTION pg_temp.error_of(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE p_sql;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RETURN SQLERRM;
END;
$$;
-- What the app sends: the client's four columns.
CREATE FUNCTION pg_temp.answer(p_channel text, p_source uuid, p_sender uuid, p_name text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('came_from_channel', p_channel, 'came_from_source_id', p_source,
                            'referred_by_person_id', p_sender, 'referred_by_name', p_name);
$$;
CREATE FUNCTION pg_temp.of(p_person uuid) RETURNS text LANGUAGE sql AS $$
  SELECT concat_ws('|', coalesce(came_from_channel, '-'), coalesce(came_from_source_id::text, '-'),
                   coalesce(referred_by_person_id::text, '-'), coalesce(referred_by_name, '-'))
  FROM people WHERE id = p_person;
$$;

DO $$
DECLARE
  v cf%ROWTYPE;
  j jsonb;
  n int;
  e text;
BEGIN
  SELECT * INTO v FROM cf;
  PERFORM pg_temp.act_as(v.admin);

  -- 1. A new client with a project: saved with the studio's own source and who sent them.
  j := create_job(p_offering_id => v.package, p_client_name => 'New One', p_client_email => 'new1@example.test',
                  p_came_from => pg_temp.answer(NULL, v.source, v.answered, NULL));
  IF (j->>'client_created')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'FAIL not a new client %', j; END IF;
  IF pg_temp.of((j->>'person_id')::uuid) <> concat_ws('|', '-', v.source, v.answered, '-') THEN
    RAISE EXCEPTION 'FAIL new client answer %', pg_temp.of((j->>'person_id')::uuid);
  END IF;

  -- 2. The app from before this sends no answer: the project is made all the same.
  j := create_job(p_offering_id => v.package, p_client_name => 'New Two', p_client_email => 'new2@example.test');
  IF pg_temp.of((j->>'person_id')::uuid) <> '-|-|-|-' THEN RAISE EXCEPTION 'FAIL no answer became one'; END IF;

  -- 3. The email of a client who has an answer: theirs stays.
  j := create_job(p_offering_id => v.package, p_client_name => 'Orla', p_client_email => 'ORLA@example.test',
                  p_came_from => pg_temp.answer('facebook', NULL, NULL, 'Someone else'));
  IF (j->>'person_id')::uuid <> v.answered OR pg_temp.of(v.answered) <> 'instagram|-|-|Rena' THEN
    RAISE EXCEPTION 'FAIL an answer was replaced: %', pg_temp.of(v.answered);
  END IF;

  -- 4. An answer that can't be saved (a source of another studio): no client and no project.
  SELECT count(*) INTO n FROM engagements WHERE tenant_id = v.studio;
  e := pg_temp.error_of(format('SELECT create_job(p_offering_id => %L, p_client_name => ''Half'', p_client_email => ''half@example.test'', p_came_from => %L)',
                               v.package, pg_temp.answer(NULL, v.other_source, NULL, NULL)));
  IF e IS NULL THEN RAISE EXCEPTION 'FAIL another studio''s source was taken'; END IF;
  IF EXISTS (SELECT 1 FROM people WHERE tenant_id = v.studio AND email = 'half@example.test')
     OR (SELECT count(*) FROM engagements WHERE tenant_id = v.studio) <> n THEN
    RAISE EXCEPTION 'FAIL half was saved';
  END IF;

  -- 5. Filling an existing client's page: what is empty is filled, half answers separately.
  PERFORM fill_client_came_from(v.empty_client, pg_temp.answer(NULL, NULL, NULL, NULL));
  IF pg_temp.of(v.empty_client) <> '-|-|-|-' THEN RAISE EXCEPTION 'FAIL nothing became something'; END IF;
  PERFORM fill_client_came_from(v.empty_client, pg_temp.answer('phone', NULL, NULL, NULL));
  PERFORM fill_client_came_from(v.empty_client, pg_temp.answer('website', NULL, NULL, ' Noa '));
  IF pg_temp.of(v.empty_client) <> 'phone|-|-|Noa' THEN RAISE EXCEPTION 'FAIL fill %', pg_temp.of(v.empty_client); END IF;

  -- 6. Nobody sends themselves: the rest of the answer is still saved.
  j := create_job(p_offering_id => v.package, p_client_name => 'New Three', p_client_email => 'new3@example.test');
  PERFORM fill_client_came_from((j->>'person_id')::uuid, pg_temp.answer('phone', NULL, (j->>'person_id')::uuid, NULL));
  IF pg_temp.of((j->>'person_id')::uuid) <> 'phone|-|-|-' THEN RAISE EXCEPTION 'FAIL sent themselves %', pg_temp.of((j->>'person_id')::uuid); END IF;

  -- 7. Another studio's client is out of reach, and a client can't use it.
  IF pg_temp.error_of(format('SELECT fill_client_came_from(%L, %L)', v.other_client, pg_temp.answer('phone', NULL, NULL, NULL))) IS NULL THEN
    RAISE EXCEPTION 'FAIL another studio''s client was changed';
  END IF;
  PERFORM pg_temp.act_as(v.client_login);
  IF pg_temp.error_of(format('SELECT fill_client_came_from(%L, %L)', v.empty_client, pg_temp.answer('phone', NULL, NULL, NULL))) IS NULL THEN
    RAISE EXCEPTION 'FAIL a client used it';
  END IF;

  -- 8. The rule itself is for the server only, and there is one create_job.
  IF has_function_privilege('authenticated', 'client_came_from_fill(uuid, uuid, jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'fill_client_came_from(uuid, jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL who may run it';
  END IF;
  IF (SELECT count(*) FROM pg_proc WHERE proname = 'create_job') <> 1 THEN RAISE EXCEPTION 'FAIL two create_job'; END IF;
END;
$$;
SELECT 'new-client-came-from: all passed' AS result;
