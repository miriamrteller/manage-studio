-- SUPERSEDED 29 Nov 2026 by 20261129171011_creativeballet_enrolment_ready.sql (do not run).
-- Creative Ballet (creativeballet), owner decision 26-28 Nov 2026: the trial class is FREE,
-- and parents who ask for it on the "Leave your details" form sign her form (waiver) straight
-- after sending, which books the trial.
-- Needs migration 20261128175753_lead_trial_waiver and the lead-trial-waiver function (same PR).
--
--   1. The enquiry question with id "trial" becomes the trial question (custom[].trial = true),
--      and "(₪40)" leaves its wording. A side the owner already changed herself is kept.
--   2. The old ₪40 trial credit (Paying by the term) is switched off: it pointed at the studio's
--      hidden shop record, so a shop payment would have come off a family's first term payment.
--   3. That hidden shop record gets its own name and price back ("Shop", 0), as every studio has.
--
-- Expected: UPDATE 1 (enquiry form), UPDATE 1 (term pricing), UPDATE 1 (shop record).
-- Guard: refuses unless the trial question and the shop record are exactly as found on 28 Nov.

DO $$
DECLARE
  tid uuid;
  n int;
BEGIN
  SELECT id INTO tid FROM tenants WHERE subdomain = 'creativeballet';
  IF tid IS NULL THEN RAISE EXCEPTION 'creativeballet not found'; END IF;
  -- Superseded 29 Nov: 20261129171011_creativeballet_enrolment_ready.sql does all of this.
  SELECT count(*) INTO n FROM private.prod_task_runs WHERE file_name = '20261129171011_creativeballet_enrolment_ready.sql';
  IF n <> 0 THEN RAISE EXCEPTION 'superseded: 20261129171011_creativeballet_enrolment_ready already did this'; END IF;
  SELECT count(*) INTO n FROM tenants t, jsonb_array_elements(t.lead_form->'custom') q
   WHERE t.id = tid AND q->>'id' = 'trial' AND q->>'type' = 'select';
  IF n <> 1 THEN RAISE EXCEPTION 'expected 1 trial select question, found %', n; END IF;
  SELECT count(*) INTO n FROM offerings
   WHERE id = '3370ca8c-b002-4ad1-a28c-1d78aa7c97cb' AND tenant_id = tid AND offering_type = 'shop';
  IF n <> 1 THEN RAISE EXCEPTION 'expected the studio shop record, found %', n; END IF;
END $$;

-- 1. The trial question: marked, and free in its wording.
UPDATE tenants t
   SET lead_form = jsonb_set(
     t.lead_form,
     '{custom}',
     (
       SELECT jsonb_agg(
         CASE WHEN e.q->>'id' = 'trial' THEN
           jsonb_set(
             jsonb_set(
               e.q || '{"trial": true}'::jsonb,
               '{label,en}',
               CASE WHEN e.q->'label'->>'en' LIKE '%₪40%'
                 THEN to_jsonb('Book the free trial class on Wednesday 2 December, 22 Kislev?'::text)
                 ELSE e.q->'label'->'en' END
             ),
             '{label,he}',
             CASE WHEN e.q->'label'->>'he' LIKE '%₪40%'
               THEN to_jsonb('להזמין שיעור ניסיון חינם ביום רביעי, 2 בדצמבר, כ״ב בכסלו?'::text)
               ELSE e.q->'label'->'he' END
           )
         ELSE e.q END
         ORDER BY e.ord
       )
       FROM jsonb_array_elements(t.lead_form->'custom') WITH ORDINALITY AS e(q, ord)
     )
   )
 WHERE t.subdomain = 'creativeballet';

-- 2. No more ₪40 trial credit.
UPDATE tenant_term_pricing
   SET trial_offering_id = NULL
 WHERE tenant_id = (SELECT id FROM tenants WHERE subdomain = 'creativeballet')
   AND trial_offering_id = '3370ca8c-b002-4ad1-a28c-1d78aa7c97cb';

-- 3. The hidden shop record is the shop again.
UPDATE offerings
   SET name = 'Shop', price_minor = 0
 WHERE id = '3370ca8c-b002-4ad1-a28c-1d78aa7c97cb'
   AND offering_type = 'shop'
   AND tenant_id = (SELECT id FROM tenants WHERE subdomain = 'creativeballet');
