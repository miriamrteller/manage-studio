-- Free until on a founder place (owner, 1 Jan 2027): the owner sets a day; each place copies it;
-- using the code moves the studio's trial end there, only ever later; changing a used place moves
-- it too, and clearing never takes time back. Only the owner sets it.
\o /dev/null
SET session_replication_role = replica;
INSERT INTO tenants (id, name, subdomain, contact_email, skin, business_preset, signup_source, trial_ends_at, bookings_close_at) VALUES
 ('a0000000-0000-4000-8000-00000000fe01','F1','free1','f1@x.test','generic','services','self_serve', now() + interval '14 days', now() + interval '19 days'),
 ('a0000000-0000-4000-8000-00000000fe02','F2','free2','f2@x.test','generic','services','self_serve', now() + interval '90 days', now() + interval '95 days'),
 ('a0000000-0000-4000-8000-00000000fe03','F3','free3','f3@x.test','generic','services','self_serve', now() + interval '14 days', now() + interval '19 days');
SET session_replication_role = origin;
\o

DO $$
DECLARE
  owner_id UUID := 'b0000000-0000-4000-8000-0000000000f1';
  admin    UUID := 'b0000000-0000-4000-8000-00000000000e';
  f1 UUID := 'a0000000-0000-4000-8000-00000000fe01';
  f2 UUID := 'a0000000-0000-4000-8000-00000000fe02';
  f3 UUID := 'a0000000-0000-4000-8000-00000000fe03';
  today DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::DATE;
  day   DATE := (now() AT TIME ZONE 'Asia/Jerusalem')::DATE + 40;
  ends  TIMESTAMPTZ;
  k1 UUID; k2 UUID; k3 UUID;
  v TEXT;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"authenticated"}', false);
  PERFORM set_config('request.jwt.claim.sub', admin::text, false);
  FOREACH v IN ARRAY ARRAY['SELECT save_platform_founder_free_until(current_date + 30)', 'SELECT set_founder_place_free_until(gen_random_uuid(), current_date + 30)'] LOOP
    BEGIN
      EXECUTE v;
      RAISE EXCEPTION 'FAIL a studio admin could run %', v;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
  RAISE NOTICE 'ok  only the platform owner sets a free-until day';

  PERFORM set_config('request.jwt.claim.sub', owner_id::text, false);
  DELETE FROM platform_private_claims;
  DELETE FROM platform_private_codes;
  PERFORM save_platform_founder_offer(9900, 10);
  BEGIN
    PERFORM save_platform_founder_free_until(today);
    RAISE EXCEPTION 'FAIL today saved';
  EXCEPTION WHEN check_violation THEN IF SQLERRM <> 'free_until_bad_day' THEN RAISE; END IF;
  END;
  PERFORM save_platform_founder_free_until(day);
  IF (SELECT free_until FROM platform_founder_offer()) IS DISTINCT FROM day THEN RAISE EXCEPTION 'FAIL offer day not saved'; END IF;
  k1 := add_platform_founder_place('f1@x.test', 'FREE-AA11', today + 7);
  k2 := add_platform_founder_place('f2@x.test', 'FREE-BB22', today + 7);
  PERFORM save_platform_founder_free_until(NULL);
  k3 := add_platform_founder_place('f3@x.test', 'FREE-CC33', today + 7);
  IF (SELECT free_until FROM platform_founder_places() x WHERE x.id = k1) IS DISTINCT FROM day
     OR (SELECT free_until FROM platform_founder_places() x WHERE x.id = k3) IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL places do not keep the day they were given with';
  END IF;
  RAISE NOTICE 'ok  each place keeps the day set when it was given, and clearing changes only new places';

  -- Using the code moves the trial end to the end of that day; bookings and the price hold follow.
  IF claim_private_offer_for(f1, 'FREE-AA11') <> 'ok' THEN RAISE EXCEPTION 'FAIL claim'; END IF;
  ends := ((day + 1)::timestamp AT TIME ZONE 'Asia/Jerusalem') - interval '1 second';
  IF (SELECT trial_ends_at FROM tenants WHERE id = f1) <> ends
     OR (SELECT bookings_close_at - trial_ends_at FROM tenants WHERE id = f1) <> interval '5 days'
     OR (SELECT held_until FROM platform_private_claims WHERE tenant_id = f1) < (SELECT bookings_close_at FROM tenants WHERE id = f1) THEN
    RAISE EXCEPTION 'FAIL free time not given when the code was used';
  END IF;
  -- A second use changes nothing.
  IF claim_private_offer_for(f1, 'FREE-AA11') <> 'ok' OR (SELECT trial_ends_at FROM tenants WHERE id = f1) <> ends THEN RAISE EXCEPTION 'FAIL second use'; END IF;
  RAISE NOTICE 'ok  using the code makes the studio free to the end of that day, once';

  -- Only ever later: a studio already free for longer keeps its end.
  ends := (SELECT trial_ends_at FROM tenants WHERE id = f2);
  IF claim_private_offer_for(f2, 'FREE-BB22') <> 'ok' OR (SELECT trial_ends_at FROM tenants WHERE id = f2) <> ends THEN
    RAISE EXCEPTION 'FAIL a founder day shortened free time';
  END IF;
  -- No day: the usual trial.
  ends := (SELECT trial_ends_at FROM tenants WHERE id = f3);
  IF claim_private_offer_for(f3, 'FREE-CC33') <> 'ok' OR (SELECT trial_ends_at FROM tenants WHERE id = f3) <> ends THEN
    RAISE EXCEPTION 'FAIL a place with no day moved the trial';
  END IF;
  RAISE NOTICE 'ok  never shorter, and no day keeps the usual trial';

  -- Changing a used place: later moves it; clearing or an earlier day never takes time back.
  PERFORM set_founder_place_free_until(k3, day + 10);
  ends := ((day + 11)::timestamp AT TIME ZONE 'Asia/Jerusalem') - interval '1 second';
  IF (SELECT trial_ends_at FROM tenants WHERE id = f3) <> ends THEN RAISE EXCEPTION 'FAIL a later day on a used place'; END IF;
  PERFORM set_founder_place_free_until(k3, NULL);
  PERFORM set_founder_place_free_until(k3, today + 2);
  IF (SELECT trial_ends_at FROM tenants WHERE id = f3) <> ends THEN RAISE EXCEPTION 'FAIL free time taken back'; END IF;
  BEGIN
    PERFORM set_founder_place_free_until(k3, today - 1);
    RAISE EXCEPTION 'FAIL a past day saved';
  EXCEPTION WHEN check_violation THEN IF SQLERRM <> 'free_until_bad_day' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'ok  a used place moves later only; clearing never takes time back';

  -- A studio on a plan still uses its code; its dates stay as they are.
  INSERT INTO studio_subscriptions (tenant_id, card_token_enc) VALUES (f2, 'x'::bytea)
    ON CONFLICT (tenant_id) DO UPDATE SET card_token_enc = EXCLUDED.card_token_enc;
  ends := (SELECT trial_ends_at FROM tenants WHERE id = f2);
  PERFORM set_founder_place_free_until(k2, today + 200);
  IF (SELECT trial_ends_at FROM tenants WHERE id = f2) <> ends THEN RAISE EXCEPTION 'FAIL a studio on a plan got free time'; END IF;
  DELETE FROM studio_subscriptions WHERE tenant_id = f2;
  RAISE NOTICE 'ok  a studio on a plan keeps its dates, and its place still stands';

  -- Platform -> Features still moves a day either way, through the same function.
  PERFORM platform_set_free_until(f1, today + 10);
  IF ((SELECT trial_ends_at FROM tenants WHERE id = f1) AT TIME ZONE 'Asia/Jerusalem')::date <> today + 10 THEN RAISE EXCEPTION 'FAIL the owner can no longer set an earlier day'; END IF;
  RAISE NOTICE 'ok  the owner''s own free-until still works both ways';

  DELETE FROM platform_private_claims WHERE tenant_id IN (f1, f2, f3);
  DELETE FROM platform_private_codes WHERE id IN (k1, k2, k3);
END $$;
\o /dev/null
SET session_replication_role = replica;
DELETE FROM tenants WHERE id IN ('a0000000-0000-4000-8000-00000000fe01','a0000000-0000-4000-8000-00000000fe02','a0000000-0000-4000-8000-00000000fe03');
SET session_replication_role = origin;
\o
