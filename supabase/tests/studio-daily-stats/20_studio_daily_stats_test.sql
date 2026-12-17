-- Home "Your studio this week": figures per studio, daily read, first-open fallback.
-- Seed (client-portal): studio ...0001 (photographer: Wedding appointments, two booked
-- 30 and 40 days out), studio ...0002. Admin of ...0001 is b...0e.
SET session_replication_role = replica;

-- A class studio setup on ...0001 too (a studio can do both).
INSERT INTO seasons (id, tenant_id, name, start_date, end_date, status) VALUES
 ('90000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001','Now',  current_date - 30, current_date + 60, 'active'),
 ('90000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000001','Before',current_date - 400, current_date - 100, 'archived');
INSERT INTO offerings (id, tenant_id, name, offering_type, season_id, day_of_week, start_time, end_time) VALUES
 ('e0000000-0000-4000-8000-0000000000c1','a0000000-0000-4000-8000-000000000001','Ballet 6-8','class','90000000-0000-4000-8000-000000000001', 1, '16:00', '17:00'),
 ('e0000000-0000-4000-8000-0000000000c2','a0000000-0000-4000-8000-000000000001','Jazz','class','90000000-0000-4000-8000-000000000001', 2, '16:00', '17:00');
INSERT INTO engagements (tenant_id, person_id, offering_id, season_id, status, created_at) VALUES
 -- Alice: two classes this season (counts once as a student), one made 2 days ago.
 ('a0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-00000000000a','e0000000-0000-4000-8000-0000000000c1','90000000-0000-4000-8000-000000000001','active', now() - interval '20 days'),
 ('a0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-00000000000a','e0000000-0000-4000-8000-0000000000c2','90000000-0000-4000-8000-000000000001','pending_payment', now() - interval '2 days'),
 -- Bob: enrolled this week.
 ('a0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-00000000000b','e0000000-0000-4000-8000-0000000000c1','90000000-0000-4000-8000-000000000001','active', now() - interval '1 day'),
 -- Ari: cancelled this week (not counted anywhere).
 ('a0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-00000000000c','e0000000-0000-4000-8000-0000000000c1','90000000-0000-4000-8000-000000000001','cancelled', now() - interval '1 day'),
 -- Ari: old season (not a current student).
 ('a0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-00000000000c','e0000000-0000-4000-8000-0000000000c1','90000000-0000-4000-8000-000000000002','active', now() - interval '300 days');

-- A shoot in 3 days (counts), one tomorrow but cancelled (doesn't).
INSERT INTO engagements (tenant_id, person_id, offering_id, status, booked_starts_at, booked_ends_at) VALUES
 ('a0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-00000000000b','e0000000-0000-4000-8000-000000000001','active', now() + interval '3 days', now() + interval '3 days 2 hours'),
 ('a0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-00000000000c','e0000000-0000-4000-8000-000000000001','cancelled', now() + interval '1 day', now() + interval '1 day 2 hours');

INSERT INTO leads (tenant_id, name, channel, stage, created_at, converted_at, converted_account_id) VALUES
 ('a0000000-0000-4000-8000-000000000001','Lead 1','website','new', now() - interval '1 day', NULL, NULL),
 ('a0000000-0000-4000-8000-000000000001','Lead 2','website','new', now() - interval '3 days', NULL, NULL),
 ('a0000000-0000-4000-8000-000000000001','Lead 3','website','won', now() - interval '20 days', now(), 'd0000000-0000-4000-8000-00000000000a'),
 ('a0000000-0000-4000-8000-000000000001','Lead 4','website','new', now() - interval '10 days', NULL, NULL),
 ('a0000000-0000-4000-8000-000000000002','Other studio lead','website','new', now(), NULL, NULL);

INSERT INTO payments (person_id, tenant_id, provider, status, pretax_amount_minor, total_amount_minor, paid_at, charge_type) VALUES
 ('c0000000-0000-4000-8000-00000000000a','a0000000-0000-4000-8000-000000000001','manual','succeeded', 10000, 10000, now(), 'initial'),
 ('c0000000-0000-4000-8000-00000000000a','a0000000-0000-4000-8000-000000000001','manual','failed',     5000,  5000, now(), 'initial'),
 ('c0000000-0000-4000-8000-00000000000a','a0000000-0000-4000-8000-000000000001','manual','succeeded', 20000, 20000,
    (date_trunc('month', now() AT TIME ZONE 'Asia/Jerusalem') - interval '10 days') AT TIME ZONE 'Asia/Jerusalem', 'initial'),
 ('c0000000-0000-4000-8000-00000000000d','a0000000-0000-4000-8000-000000000002','manual','succeeded', 99900, 99900, now(), 'initial');
SET session_replication_role = origin;

DO $$
DECLARE
  s JSONB;
  g JSONB;
  n INTEGER;
  today DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
  ok BOOLEAN;
BEGIN
  s := compute_studio_stats('a0000000-0000-4000-8000-000000000001', today);
  IF (s->>'students_enrolled')::int <> 2 THEN RAISE EXCEPTION 'FAIL students_enrolled: %', s; END IF;
  IF (s->>'new_enrolments_7d')::int <> 2 THEN RAISE EXCEPTION 'FAIL new_enrolments_7d: %', s; END IF;
  IF (s->>'new_leads_7d')::int <> 2 THEN RAISE EXCEPTION 'FAIL new_leads_7d: %', s; END IF;
  IF (s->>'leads_joined_month')::int <> 1 THEN RAISE EXCEPTION 'FAIL leads_joined_month: %', s; END IF;
  IF (s->>'bookings_next_7d')::int <> 1 THEN RAISE EXCEPTION 'FAIL bookings_next_7d: %', s; END IF;
  IF (s->>'paid_month_minor')::bigint <> 10000 THEN RAISE EXCEPTION 'FAIL paid_month_minor: %', s; END IF;
  IF (s->>'paid_last_month_minor')::bigint <> 20000 THEN RAISE EXCEPTION 'FAIL paid_last_month_minor: %', s; END IF;
  RAISE NOTICE 'ok  figures for one studio';

  -- The daily read makes one row per studio; running it twice keeps one row.
  n := refresh_studio_daily_stats();
  n := refresh_studio_daily_stats();
  IF (SELECT COUNT(*) FROM studio_daily_stats WHERE stat_date = today) <> (SELECT COUNT(*) FROM tenants) THEN
    RAISE EXCEPTION 'FAIL daily read: not one row per studio';
  END IF;
  IF (SELECT (stats->>'new_leads_7d')::int FROM studio_daily_stats
      WHERE tenant_id = 'a0000000-0000-4000-8000-000000000002' AND stat_date = today) <> 1 THEN
    RAISE EXCEPTION 'FAIL other studio figures mixed in';
  END IF;
  RAISE NOTICE 'ok  daily read, one row per studio';

  -- Last week's row is returned for "on last week"; rows past 400 days are cleared.
  INSERT INTO studio_daily_stats (tenant_id, stat_date, stats) VALUES
    ('a0000000-0000-4000-8000-000000000001', today - 7, '{"students_enrolled": 1}'),
    ('a0000000-0000-4000-8000-000000000001', today - 500, '{}');
  n := refresh_studio_daily_stats();
  IF EXISTS (SELECT 1 FROM studio_daily_stats WHERE stat_date = today - 500) THEN
    RAISE EXCEPTION 'FAIL old rows kept';
  END IF;
  RAISE NOTICE 'ok  old rows cleared';
END $$;

-- As the studio admin.
SELECT set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-00000000000e', false);
DO $$
DECLARE
  g JSONB;
  today DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::date;
BEGIN
  g := get_studio_week_glance();
  IF (g->'today'->>'students_enrolled')::int <> 2 THEN RAISE EXCEPTION 'FAIL glance today: %', g; END IF;
  IF (g->'week_ago'->>'students_enrolled')::int <> 1 THEN RAISE EXCEPTION 'FAIL glance week_ago: %', g; END IF;
  IF (g->>'stat_date')::date <> today THEN RAISE EXCEPTION 'FAIL glance date: %', g; END IF;
  RAISE NOTICE 'ok  Home reads today and last week';

  -- First open before the morning run: today's row is made then.
  DELETE FROM studio_daily_stats WHERE tenant_id = 'a0000000-0000-4000-8000-000000000001' AND stat_date = today;
  g := get_studio_week_glance();
  IF (g->'today'->>'new_leads_7d')::int <> 2 THEN RAISE EXCEPTION 'FAIL first open: %', g; END IF;
  RAISE NOTICE 'ok  first open makes today''s figures';
END $$;

-- A client (not an admin) is refused.
SELECT set_config('request.jwt.claim.sub', 'b0000000-0000-4000-8000-00000000000a', false);
DO $$
BEGIN
  PERFORM get_studio_week_glance();
  RAISE EXCEPTION 'FAIL client read the studio figures';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'ok  clients refused';
END $$;

SELECT 'studio daily stats: all checks passed' AS result;
