-- The structure of the database, one line per thing, in a fixed order. No rows and no
-- personal data. Taken with every backup and again after a restore: the two must match.
-- Brackets are ignored: Postgres regroups (a AND b) AND c when a dump is read back.
SELECT line FROM (
  SELECT 'policy|' || schemaname || '.' || tablename || '|' || policyname || '|' ||
         md5(concat_ws('|', permissive, cmd, roles::text, translate(qual, '()', ''), translate(with_check, '()', ''))) AS line
  FROM pg_policies WHERE schemaname IN ('public', 'private', 'auth', 'storage')
  UNION ALL
  SELECT 'trigger|' || c.relnamespace::regnamespace || '.' || c.relname || '|' || t.tgname || '|' ||
         t.tgenabled::text || '|' || md5(translate(pg_get_triggerdef(t.oid), '()', ''))
  FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_proc p ON p.oid = t.tgfoid
  WHERE NOT t.tgisinternal
    AND (c.relnamespace::regnamespace::text IN ('public', 'private')
         OR (c.relnamespace::regnamespace::text IN ('auth', 'storage')
             AND p.pronamespace::regnamespace::text NOT IN ('auth', 'storage')))
  UNION ALL
  SELECT 'function|' || p.oid::regprocedure || '|' || md5(p.prosrc) || '|' || p.prosecdef || '|' ||
         coalesce(array_to_string(p.proconfig, ','), '-') || '|' ||
         (SELECT string_agg(r || '=' || has_function_privilege(r, p.oid, 'EXECUTE'), ',' ORDER BY r)
          FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r)
  FROM pg_proc p
  WHERE p.pronamespace::regnamespace::text IN ('public', 'private')
  UNION ALL
  SELECT 'table|' || c.relnamespace::regnamespace || '.' || c.relname || '|' || c.relkind::text || '|' ||
         c.relrowsecurity || '|' || c.relforcerowsecurity || '|' ||
         (SELECT string_agg(r || '.' || v || '=' || has_table_privilege(r, c.oid, v), ',' ORDER BY r, v)
          FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r,
               unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) v)
  FROM pg_class c
  WHERE c.relnamespace::regnamespace::text IN ('public', 'private') AND c.relkind IN ('r', 'v', 'm', 'p')
  UNION ALL
  SELECT 'column|' || a.attrelid::regclass || '|' || a.attname || '|' || format_type(a.atttypid, a.atttypmod) || '|' ||
         a.attnotnull || '|' || md5(coalesce(a.attacl::text, '')) || '|' || md5(coalesce(translate(pg_get_expr(d.adbin, d.adrelid), '()', ''), ''))
  FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
  LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  WHERE c.relnamespace::regnamespace::text IN ('public', 'private') AND c.relkind IN ('r', 'p')
    AND a.attnum > 0 AND NOT a.attisdropped
  UNION ALL
  SELECT 'index|' || i.indexrelid::regclass || '|' || md5(translate(pg_get_indexdef(i.indexrelid), '()', ''))
  FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
  WHERE c.relnamespace::regnamespace::text IN ('public', 'private')
  UNION ALL
  SELECT 'constraint|' || c.conrelid::regclass || '|' || c.conname || '|' || md5(translate(pg_get_constraintdef(c.oid), '()', ''))
  FROM pg_constraint c
  WHERE c.connamespace::regnamespace::text IN ('public', 'private') AND c.conrelid <> 0
  UNION ALL
  SELECT 'view|' || c.oid::regclass || '|' || coalesce(array_to_string(c.reloptions, ','), '-') || '|' ||
         md5(translate(pg_get_viewdef(c.oid), '()', ''))
  FROM pg_class c
  WHERE c.relnamespace::regnamespace::text IN ('public', 'private') AND c.relkind IN ('v', 'm')
  UNION ALL
  SELECT 'sequence|' || c.oid::regclass || '|' ||
         (SELECT string_agg(r || '.' || v || '=' || has_sequence_privilege(r, c.oid, v), ',' ORDER BY r, v)
          FROM unnest(ARRAY['anon', 'authenticated', 'service_role']) r, unnest(ARRAY['USAGE', 'UPDATE']) v)
  FROM pg_class c
  WHERE c.relnamespace::regnamespace::text IN ('public', 'private') AND c.relkind = 'S'
  UNION ALL
  SELECT 'enum|' || t.oid::regtype || '|' || (SELECT string_agg(enumlabel, ',' ORDER BY enumsortorder) FROM pg_enum WHERE enumtypid = t.oid)
  FROM pg_type t
  WHERE t.typtype = 'e' AND t.typnamespace::regnamespace::text IN ('public', 'private')
  UNION ALL
  SELECT 'default privileges|' || d.defaclnamespace::regnamespace || '|' || d.defaclobjtype::text || '|' ||
         (SELECT string_agg(x::text, ',' ORDER BY x::text COLLATE "C") FROM unnest(d.defaclacl) x)
  FROM pg_default_acl d
  WHERE pg_get_userbyid(d.defaclrole) = 'postgres' AND d.defaclnamespace::regnamespace::text IN ('public', 'private')
  UNION ALL
  SELECT 'event trigger|' || e.evtname || '|' || e.evtevent || '|' || e.evtenabled::text || '|' ||
         coalesce(array_to_string(e.evttags, ','), '-') || '|' || p.oid::regprocedure || '|' || md5(p.prosrc)
  FROM pg_event_trigger e JOIN pg_proc p ON p.oid = e.evtfoid
  WHERE pg_get_userbyid(e.evtowner) = 'postgres'
  UNION ALL
  SELECT 'timer|' || coalesce(jobname, '-') || '|' || schedule || '|' || md5(command) || '|' || active
  FROM cron.job
) s ORDER BY line COLLATE "C";
