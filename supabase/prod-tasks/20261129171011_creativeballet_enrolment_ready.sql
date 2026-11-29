-- Creative Ballet (creativeballet), owner decisions 28-29 Nov 2026: ready for enrolment, which
-- opens now (free trial Wed 2 Dec 2026, term from Wed 16 Dec). One file so the owner approves once.
--   0. Everything in 20261128181115_creativeballet_free_trial.sql (which never ran; after this
--      file it refuses to run): the trial question marked as the free trial question and "(₪40)"
--      out of its wording, the old ₪40 trial credit off, the hidden shop record named Shop at 0.
--   1. The owner's name comes off everything parents see ("we'll reply"):
--      a. "Leave your details" form (classes) intro: book the free trial, or ask a question;
--      b. the switched-off questions form intro;
--      c. the thank-you email (EN + HE): enrolment is open, free trial link, term link,
--         class times, signed by the studio;
--      d. new form /f/trial "Book the free trial class" (grade, class, trial), open until 2 Dec.
--   2. "Daughter's grade" loses its two Gan answers: classes start in 1st grade (Mini Ballet
--      for little ones registers through the community centres).
--   3. Payment is cash, Bit or bank transfer (no card, no standing order): the studio's payment
--      instructions say so, and Settings > Online payments takes cash, Bit and bank transfer.
--      Bit and bank transfer show to parents once the Bit number and bank details are there.
-- (The test lead "Website Test" is already gone: nothing to delete.)
--
-- Needs deploy-prod with #549 (migration 20261128175753_lead_trial_waiver) first.
-- Expected: UPDATE 1, UPDATE 1, UPDATE 1 (section 0); UPDATE 1 (classes form),
--           UPDATE 1 (questions form), UPDATE 1 (thank-you email), INSERT 0 1 (trial form),
--           UPDATE 1 (grade answers), UPDATE 1 (payment instructions), INSERT 0 1 (pay ways).
-- Guards: refuses unless the data is exactly as found on 29 Nov and #549 is on prod, and
--         rolls everything back if the owner's name or the old trial price is still there.

DO $$
DECLARE
  tid uuid;
  n int;
BEGIN
  SELECT id INTO tid FROM tenants WHERE subdomain = 'creativeballet';
  IF tid IS NULL THEN RAISE EXCEPTION 'creativeballet not found'; END IF;
  SELECT count(*) INTO n FROM lead_forms
   WHERE tenant_id = tid AND slug = 'classes' AND intro_en LIKE '%Miriam will reply%';
  IF n <> 1 THEN RAISE EXCEPTION 'classes form intro not as found, %', n; END IF;
  SELECT count(*) INTO n FROM tenants
   WHERE id = tid AND lead_thank_you->>'body_en' LIKE '%I''ll reply personally soon.%'
     AND lead_thank_you->>'body_he' LIKE '%אענה לכם באופן אישי בקרוב%';
  IF n <> 1 THEN RAISE EXCEPTION 'thank-you email not as found, %', n; END IF;
  SELECT count(*) INTO n FROM tenants t, jsonb_array_elements(t.lead_form->'custom') q,
         jsonb_array_elements(q->'options') o
   WHERE t.id = tid AND q->>'id' = 'grade' AND o->>'en' LIKE 'Gan%';
  IF n <> 2 THEN RAISE EXCEPTION 'expected 2 Gan answers, found %', n; END IF;
  SELECT count(*) INTO n FROM tenants t, jsonb_array_elements(t.lead_form->'custom') q
   WHERE t.id = tid AND q->>'id' = 'trial' AND q->>'type' = 'select';
  IF n <> 1 THEN RAISE EXCEPTION 'expected 1 trial select question, found %', n; END IF;
  SELECT count(*) INTO n FROM offerings
   WHERE id = '3370ca8c-b002-4ad1-a28c-1d78aa7c97cb' AND tenant_id = tid AND offering_type = 'shop';
  IF n <> 1 THEN RAISE EXCEPTION 'expected the studio shop record, found %', n; END IF;
  SELECT count(*) INTO n FROM tenant_pay_ways WHERE tenant_id = tid;
  IF n <> 0 THEN RAISE EXCEPTION 'pay ways already set, found %', n; END IF;
  SELECT count(*) INTO n FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'leads' AND column_name = 'trial_waiver_evidence_id';
  IF n <> 1 THEN RAISE EXCEPTION 'deploy #549 (free trial) has not reached prod yet'; END IF;
  SELECT count(*) INTO n FROM private.prod_task_runs WHERE file_name = '20261128181115_creativeballet_free_trial.sql';
  IF n <> 0 THEN RAISE EXCEPTION 'the free-trial task already ran: remove section 0 from this file'; END IF;
END $$;

-- 0a. (from 20261128181115) The trial question: marked, and free in its wording.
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

-- 0b. (from 20261128181115) No more ₪40 trial credit.
UPDATE tenant_term_pricing
   SET trial_offering_id = NULL
 WHERE tenant_id = (SELECT id FROM tenants WHERE subdomain = 'creativeballet')
   AND trial_offering_id = '3370ca8c-b002-4ad1-a28c-1d78aa7c97cb';

-- 0c. (from 20261128181115) The hidden shop record is the shop again.
UPDATE offerings
   SET name = 'Shop', price_minor = 0
 WHERE id = '3370ca8c-b002-4ad1-a28c-1d78aa7c97cb'
   AND offering_type = 'shop'
   AND tenant_id = (SELECT id FROM tenants WHERE subdomain = 'creativeballet');

-- 1a. "Leave your details" form (slug classes)
UPDATE lead_forms
   SET intro_en = 'Book the free trial class on Wednesday 2 December (22 Kislev), or ask us anything in the message box and we''ll reply by email.',
       intro_he = 'אפשר להזמין שיעור ניסיון חינם ליום רביעי, 2 בדצמבר (כ״ב בכסלו), או לכתוב לנו כל שאלה בתיבת ההודעה ונחזור אליכם במייל.'
 WHERE tenant_id = (SELECT id FROM tenants WHERE subdomain = 'creativeballet') AND slug = 'classes'
   AND intro_en LIKE '%Miriam will reply%';

-- 1b. Questions form (switched off, but kept tidy in case it is switched on again)
UPDATE lead_forms
   SET intro_en = replace(intro_en, 'and Miriam will get back to you by email', 'and we''ll get back to you by email'),
       intro_he = replace(intro_he, 'ומרים תחזור אלייך במייל', 'ונחזור אלייך במייל')
 WHERE tenant_id = (SELECT id FROM tenants WHERE subdomain = 'creativeballet') AND slug = 'questions';

-- 1c. Thank-you email: enrolment is open, free trial, we'll reply, signed by the studio.
UPDATE tenants
   SET lead_thank_you = lead_thank_you || jsonb_build_object(
     'body_en', E'Hi {name},\n\nThank you for getting in touch with Creative Ballet Academy! If you sent a question, we''ll reply soon.\n\nEnrolment is open:\n- Free trial class, Wednesday 2 December (22 Kislev), at her group''s regular time. If you asked for it on the form, you''ve already signed and booked. Otherwise: https://creativeballet.opalswift.com/f/trial\n- Enrol for the term, every Wednesday from 16 December (6 Teves): https://creativeballet.opalswift.com/classes\n\nGrades 1–2: 4:30 · Grades 3–5: 5:15 · Grades 6–8: 6:00 · High school: 7:00 · Women: 8:00\n\nPlaces go to the first families to enrol and pay.\n\nLooking forward to meeting you,\nCreative Ballet Academy · creativeballetacademy.com',
     'body_he', E'שלום {name},\n\nתודה שפניתם ל-Creative Ballet Academy! אם שלחתם שאלה, נחזור אליכם בקרוב.\n\nההרשמה פתוחה:\n- שיעור ניסיון חינם ביום רביעי, 2 בדצמבר (כ״ב בכסלו), בשעה הקבועה של הקבוצה. אם ביקשתם אותו בטופס, כבר חתמתם והמקום שמור. אחרת: https://creativeballet.opalswift.com/f/trial?lang=he\n- הרשמה לתקופה, בכל יום רביעי מ-16 בדצמבר (ו׳ בטבת): https://creativeballet.opalswift.com/classes?lang=he\n\nכיתות א׳–ב׳: 16:30 · כיתות ג׳–ה׳: 17:15 · כיתות ו׳–ח׳: 18:00 · תיכון: 19:00 · נשים: 20:00\n\nהמקומות נשמרים למשפחות הראשונות שנרשמות ומשלמות.\n\nמחכים להכיר,\nCreative Ballet Academy · creativeballetacademy.com')
 WHERE subdomain = 'creativeballet';

-- 1d. Free trial booking form (/f/trial), open until Wed 2 Dec.
INSERT INTO lead_forms (tenant_id, slug, name, title_en, title_he, intro_en, intro_he, question_keys, active, ends_on)
SELECT t.id, 'trial', 'Free trial class', 'Book the free trial class', 'הזמנת שיעור ניסיון חינם',
 'Wednesday 2 December (22 Kislev), at her group''s regular time. It''s free. After sending, you sign our form, which books her place. One booking per daughter.',
 'ביום רביעי, 2 בדצמבר (כ״ב בכסלו), בשעה הקבועה של הקבוצה. השיעור בחינם. אחרי השליחה חותמים על הטופס שלנו, וזה שומר את המקום. הזמנה נפרדת לכל בת.',
 ARRAY['c_grade','c_cls','c_trial'], true, '2026-12-02'
FROM tenants t WHERE t.subdomain = 'creativeballet'
  AND NOT EXISTS (SELECT 1 FROM lead_forms f WHERE f.slug = 'trial' AND f.tenant_id = t.id);

-- 2. No Gan answers on "Daughter's grade"
UPDATE tenants t
   SET lead_form = jsonb_set(
     t.lead_form,
     '{custom}',
     (
       SELECT jsonb_agg(
         CASE WHEN e.q->>'id' = 'grade' THEN
           jsonb_set(e.q, '{options}', (
             SELECT jsonb_agg(o.opt ORDER BY o.ord)
               FROM jsonb_array_elements(e.q->'options') WITH ORDINALITY AS o(opt, ord)
              WHERE o.opt->>'en' NOT LIKE 'Gan%'
           ))
         ELSE e.q END
         ORDER BY e.ord
       )
       FROM jsonb_array_elements(t.lead_form->'custom') WITH ORDINALITY AS e(q, ord)
     )
   )
 WHERE t.subdomain = 'creativeballet';

-- 3a. How to pay (shown on the enrolment payment page and in payment emails)
UPDATE tenants
   SET offline_payment_instructions =
     E'Cash, Bit or bank transfer, before the first class of each month.\nמזומן, ביט או העברה בנקאית, לפני השיעור הראשון של כל חודש.'
 WHERE subdomain = 'creativeballet' AND offline_payment_instructions IS NULL;

-- 3b. Settings > Online payments: cash, Bit, bank transfer (no cheques)
INSERT INTO tenant_pay_ways (tenant_id, accepts_bit, accepts_bank, accepts_cash, accepts_cheque)
SELECT id, true, true, true, false FROM tenants WHERE subdomain = 'creativeballet';

-- Check: the owner's name is gone from all of it, and no Gan answer is left.
DO $$
DECLARE
  n int;
BEGIN
  SELECT count(*) INTO n FROM lead_forms f JOIN tenants t ON t.id = f.tenant_id
   WHERE t.subdomain = 'creativeballet'
     AND (f.intro_en ILIKE '%miriam%' OR f.intro_he ~ '(^|[^א-ת])מרים([^א-ת]|$)');
  IF n <> 0 THEN RAISE EXCEPTION 'name still in % form intro(s)', n; END IF;
  SELECT count(*) INTO n FROM tenants
   WHERE subdomain = 'creativeballet'
     AND (lead_thank_you::text ILIKE '%miriam%' OR lead_thank_you::text ~ '(^|[^א-ת])מרים([^א-ת]|$)'
          OR lead_thank_you::text LIKE '%₪40%' OR lead_thank_you::text LIKE '%40 ₪%');
  IF n <> 0 THEN RAISE EXCEPTION 'thank-you email still has the name or the old trial price'; END IF;
  SELECT count(*) INTO n FROM tenants t, jsonb_array_elements(t.lead_form->'custom') q,
         jsonb_array_elements(q->'options') o
   WHERE t.subdomain = 'creativeballet' AND q->>'id' = 'grade' AND o->>'en' LIKE 'Gan%';
  IF n <> 0 THEN RAISE EXCEPTION 'Gan answers left: %', n; END IF;
END $$;
