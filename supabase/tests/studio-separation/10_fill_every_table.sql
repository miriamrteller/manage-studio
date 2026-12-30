-- One row per studio in every table, made from the table's own columns.
--
-- Studio 0 is "ours" (studio A). Studios 1 to 12 are the others. Their rows differ on purpose:
-- odd studios have every yes/no column on, even ones off, and a column that allows a list of
-- values takes a different one each time, so a rule such as "anyone may read active rows"
-- shows up. An id is worked out from the table and the studio, so links point at real rows of
-- the same studio.
\set ON_ERROR_STOP 1
SET session_replication_role = replica;  -- no triggers or foreign keys: only the rows matter here

CREATE SCHEMA sep;
CREATE FUNCTION sep.id_of(tbl TEXT, k INT) RETURNS UUID LANGUAGE sql IMMUTABLE AS
$$ SELECT md5(tbl || ':' || k)::uuid $$;

-- The values a text column may hold, read from its CHECK (col IN (...)) rule.
CREATE FUNCTION sep.allowed(rel OID, col TEXT) RETURNS TEXT[] LANGUAGE sql STABLE AS $$
  SELECT array_agg(m[1])
  FROM (
    SELECT pg_get_constraintdef(c.oid) AS def
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.conrelid = rel AND c.contype = 'c' AND a.attname = col AND cardinality(c.conkey) = 1
      AND pg_get_constraintdef(c.oid) ~ 'ARRAY\['
    ORDER BY c.oid LIMIT 1
  ) d, regexp_matches(d.def, '''([^'']+)''', 'g') AS m
$$;

-- What to put in one column for studio k.
CREATE FUNCTION sep.value_for(rel OID, tbl TEXT, col TEXT, typ TEXT, typtype "char", k INT) RETURNS TEXT
LANGUAGE plpgsql STABLE AS $$
DECLARE target TEXT; vals TEXT[];
BEGIN
  IF col = 'tenant_id' THEN RETURN sep.id_of('tenants', k)::text; END IF;
  IF typ = 'uuid' THEN
    SELECT cl.relname INTO target
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    JOIN pg_class cl ON cl.oid = c.confrelid
    WHERE c.conrelid = rel AND c.contype = 'f' AND a.attname = col AND cl.relname <> 'tenants'
    ORDER BY (cl.relname = tbl), c.oid LIMIT 1;
    IF col = 'id' THEN target := tbl; END IF;
    IF target = 'users' THEN target := 'user_profiles'; END IF;
    RETURN sep.id_of(coalesce(target, tbl || '.' || col), k)::text;
  END IF;
  IF typtype = 'e' THEN
    EXECUTE format('SELECT array_agg(e::text) FROM unnest(enum_range(NULL::%s)) e', typ) INTO vals;
    RETURN vals[1 + k % cardinality(vals)];
  END IF;
  IF typ = 'boolean' THEN RETURN (k % 2 = 1)::text; END IF;
  IF typ IN ('text', 'character varying', 'citext') OR typ LIKE 'character%' THEN
    vals := sep.allowed(rel, col);
    IF vals IS NOT NULL THEN RETURN vals[1 + k % cardinality(vals)]; END IF;
    RETURN 'v' || k || '@example.test';
  END IF;
  IF typ LIKE '%[]' THEN RETURN '{}'; END IF;
  IF typ IN ('jsonb', 'json') THEN RETURN '{}'; END IF;
  IF typ IN ('integer', 'bigint', 'smallint') THEN RETURN (k + 1)::text; END IF;
  IF typ LIKE 'numeric%' OR typ IN ('real', 'double precision') THEN RETURN '1'; END IF;
  IF typ = 'date' THEN RETURN (current_date + k)::text; END IF;
  IF typ LIKE 'timestamp%' THEN RETURN (now() + (k || ' days')::interval)::text; END IF;
  IF typ LIKE 'time%' THEN RETURN '10:00'; END IF;
  IF typ = 'interval' THEN RETURN '1 hour'; END IF;
  IF typ = 'bytea' THEN RETURN '\x00'; END IF;
  IF typ = 'inet' THEN RETURN '192.0.2.1'; END IF;
  RETURN NULL;
END $$;

-- Every table, those without a studio id too. Their CHECK and UNIQUE rules are dropped in this
-- throwaway database: what is tested is who may see a row, not whether the row makes sense.
CREATE TABLE sep.tables AS
SELECT c.oid, n.nspname AS sch, c.relname AS tbl
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p');

DO $$
DECLARE t RECORD; r RECORD; k INT; cols TEXT; vals TEXT;
BEGIN
  FOR t IN SELECT * FROM sep.tables ORDER BY tbl LOOP
    FOR k IN 0..12 LOOP
      SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum),
             string_agg(coalesce(quote_literal(v), 'NULL'), ', ' ORDER BY attnum)
        INTO cols, vals
      FROM (
        SELECT a.attname, a.attnum,
               sep.value_for(t.oid, t.tbl, a.attname, format_type(a.atttypid, NULL), ty.typtype, k) AS v
        FROM pg_attribute a JOIN pg_type ty ON ty.oid = a.atttypid
        WHERE a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
          AND a.attgenerated = '' AND a.attidentity = ''
          AND NOT (a.atthasdef AND format_type(a.atttypid, NULL) IN ('jsonb', 'json'))  -- keep its default
      ) s
      WHERE v IS NOT NULL;
      -- Rules about what a row may hold go first time round, so every table gets its rows.
      IF k = 0 THEN
        FOR r IN SELECT conname FROM pg_constraint WHERE conrelid = t.oid AND contype IN ('c', 'x') LOOP
          EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', t.tbl, r.conname);
        END LOOP;
      END IF;
      EXECUTE format('INSERT INTO public.%I (%s) VALUES (%s) ON CONFLICT DO NOTHING', t.tbl, cols, vals);
    END LOOP;
  END LOOP;
END $$;

-- One stored file per studio in every bucket, under each kind of path the app uses.
INSERT INTO storage.objects (bucket_id, name, metadata)
SELECT b.id, replace(replace(p.path, 'STUDIO', sep.id_of('tenants', k)::text), 'PERSON', sep.id_of('people', k)::text),
       jsonb_build_object('studio', sep.id_of('tenants', k))
FROM storage.buckets b, generate_series(0, 2) k,
     (VALUES ('STUDIO/PERSON/file.pdf'), ('documents/STUDIO/file.pdf'), ('receipts/STUDIO/PERSON/file.pdf')) p(path)
WHERE NOT b.public OR p.path LIKE 'STUDIO/%';
-- And a file of another client of studio A itself: the studio's admin may open it, a client may not.
INSERT INTO storage.objects (bucket_id, name, metadata)
SELECT b.id, sep.id_of('tenants', 0) || '/' || sep.id_of('people', 100) || '/file.pdf',
       jsonb_build_object('studio', sep.id_of('tenants', 0), 'of_another_client', true)
FROM storage.buckets b WHERE NOT b.public;
-- Row security alone has to keep studios apart, whatever a migration granted or took away.
DO $$ DECLARE t RECORD; BEGIN
  FOR t IN SELECT * FROM sep.tables LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO anon, authenticated', t.tbl);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO anon, authenticated, service_role;

-- The people who look: studio A's admin and one of its clients. Client A has the same email
-- address as a client of studio 1 and of studio 2: sign-ins are per studio, so the address must
-- open nothing there.
INSERT INTO auth.users (id, email)
SELECT sep.id_of('user_profiles', k), 'same@example.test' FROM generate_series(0, 12) k;
INSERT INTO auth.users (id, email) VALUES (sep.id_of('admin', 0), 'admin@example.test');
UPDATE public.user_profiles SET role = '{account_holder}', email = 'same@example.test';
UPDATE public.people SET email = 'same@example.test';
INSERT INTO public.user_profiles (id, tenant_id, role, email)
VALUES (sep.id_of('admin', 0), sep.id_of('tenants', 0), '{tenant_admin}', 'admin@example.test');
SET session_replication_role = origin;
