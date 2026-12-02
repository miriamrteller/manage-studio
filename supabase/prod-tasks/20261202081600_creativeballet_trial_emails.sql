-- Creative Ballet (creativeballet), owner request 2 Dec 2026: automatic free trial class emails.
-- Sets tenants.class_reminders.trial (read by run-class-reminders and accept-waiver, see
-- supabase/functions/_shared/trial-reminders.ts):
--   dates: the trial class day, Wed 2 Dec 2026 (22 Kislev);
--   class_question: the sign-up form's "Which class?" answer (c_cls);
--   class_offerings: that question's options in order -> Kita 1-2, Kita 3-5, Kita 6+, High School, Womens.
-- Also sets the studio address for every class email, in English and Hebrew (where_en / where_he),
-- so the Hebrew half gives it in Hebrew (owner, 2 Dec 2026).
-- Every other class_reminders setting is kept. No personal data.
--
-- Expected: UPDATE 1. Guard: refuses unless the 5 classes exist for this studio.

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM offerings o JOIN tenants t ON t.id = o.tenant_id
   WHERE t.subdomain = 'creativeballet'
     AND o.id IN ('fd02732d-5c0b-4f65-ae12-de1b77a94992', '03f502eb-b128-4e99-89d5-3a7d3c05c290',
                  '11bbd279-f678-4f99-a3d8-3c7b1b688a2f', '80a00931-7346-4b2e-9e3b-006ca319a77a',
                  '265d47cb-f668-4fbf-9598-bcfea67c6795');
  IF n <> 5 THEN RAISE EXCEPTION 'expected the 5 Creative Ballet classes, found %', n; END IF;
END $$;

UPDATE tenants
   SET class_reminders = class_reminders || jsonb_build_object(
       'where_en', 'Abarbanel 23, top floor, Rechavia, Jerusalem',
       'where_he', 'אברבנאל 23, קומה עליונה, רחביה, ירושלים',
       'trial', jsonb_build_object(
         'dates', jsonb_build_array('2026-12-02'),
         'class_question', 'c_cls',
         'class_offerings', jsonb_build_array(
           'fd02732d-5c0b-4f65-ae12-de1b77a94992',
           '03f502eb-b128-4e99-89d5-3a7d3c05c290',
           '11bbd279-f678-4f99-a3d8-3c7b1b688a2f',
           '80a00931-7346-4b2e-9e3b-006ca319a77a',
           '265d47cb-f668-4fbf-9598-bcfea67c6795')))
 WHERE subdomain = 'creativeballet';
