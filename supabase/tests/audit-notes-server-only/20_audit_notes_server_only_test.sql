-- Fixture: client-portal seed. Studio …01: client …0a, admin …0e. Studio …02: client …0d.
SELECT set_config('request.jwt.claims', '', false), set_config('request.jwt.claim.sub', '', false);
GRANT INSERT ON public.audit_log TO authenticated;  -- as hosted projects have it

CREATE OR REPLACE FUNCTION pg_temp.try_note(p_who uuid, p_tenant uuid, p_actor uuid, p_action text, p_after jsonb)
RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', p_who)::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_who::text, true);
  SET LOCAL ROLE authenticated;
  INSERT INTO public.audit_log (tenant_id, actor_id, action, entity_type, entity_id, after_state)
  VALUES (p_tenant, p_actor, p_action, 'payment', gen_random_uuid(), p_after);
  RESET ROLE;
  RETURN true;
EXCEPTION WHEN insufficient_privilege THEN
  RESET ROLE;
  RETURN false;
END $$;

DO $$
DECLARE
  studio uuid := 'a0000000-0000-4000-8000-000000000001';
  client uuid := 'b0000000-0000-4000-8000-00000000000a';
  admin  uuid := 'b0000000-0000-4000-8000-00000000000e';
  other  uuid := 'b0000000-0000-4000-8000-00000000000d';
  who uuid;
  forged text;
BEGIN
  -- The app's own notes, as themselves: still allowed.
  FOREACH who IN ARRAY ARRAY[client, admin] LOOP
    IF NOT pg_temp.try_note(who, studio, who, 'UPDATE', NULL) THEN
      RAISE EXCEPTION 'FAIL % can no longer write the app''s own change note', who;
    END IF;
  END LOOP;
  IF NOT pg_temp.try_note(client, studio, client, 'health_details_changed', '{"fields":["x"]}') THEN
    RAISE EXCEPTION 'FAIL the health change note is refused';
  END IF;
  RAISE NOTICE 'ok  the app''s own notes are still written';

  -- Notes the server decides from: never from a person, client or admin.
  FOREACH who IN ARRAY ARRAY[client, admin] LOOP
    FOREACH forged IN ARRAY ARRAY['payment.charge_unclear', 'payment_activation_skipped', 'late_payment_refund_tried',
      'late_payment_notice_done', 'admin.enrolment_link_sent', 'payment_confirmation_email_sent', 'booking_balance_failed',
      'monthly_plan_not_made'] LOOP
      IF pg_temp.try_note(who, studio, who, forged, '{"charged":true,"recipient_email":"x@x.test"}') THEN
        RAISE EXCEPTION 'FAIL % could add a "%" note', who, forged;
      END IF;
    END LOOP;
  END LOOP;
  RAISE NOTICE 'ok  nobody signed in can add a note the server decides from';

  -- Not as someone else, nor with no one named, nor for another studio.
  IF pg_temp.try_note(client, studio, NULL, 'UPDATE', NULL) THEN RAISE EXCEPTION 'FAIL a note with no actor was added'; END IF;
  IF pg_temp.try_note(client, studio, admin, 'UPDATE', NULL) THEN RAISE EXCEPTION 'FAIL a client wrote a note as the admin'; END IF;
  IF pg_temp.try_note(other, studio, other, 'UPDATE', NULL) THEN RAISE EXCEPTION 'FAIL another studio''s client wrote a note here'; END IF;
  RAISE NOTICE 'ok  only as themselves, only in their own studio';
END $$;
