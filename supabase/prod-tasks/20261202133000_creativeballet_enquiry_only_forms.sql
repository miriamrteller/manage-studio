-- Creative Ballet (creativeballet), owner request 2 Dec 2026: the public forms become an
-- enquiry only. Nobody books a trial from them; the studio sends each trial from the lead
-- (Leads → Send trial link). Needs the code release with lead_trials (migration 20261202130000).
--
--  1. "Which class?" becomes "Which class or classes?": cards, several can be ticked.
--  2. The "Book the free trial class on Wednesday 2 December?" question is removed.
--  3. The sign-up form (/f/classes) asks only for the class or classes (and the message box);
--     its intro loses the 2 December wording.
--  4. The old trial form (/f/trial, printed on flyers and QR codes) stays open as the same
--     enquiry: no end date, enquiry title and intro, class cards only.
--  5. class_reminders.trial keeps the class question and classes, with no one-off trial dates.
-- No personal data.
--
-- Expected: DO, UPDATE 1 (tenants), UPDATE 1 (classes form), UPDATE 1 (trial form).
-- Guard: refuses unless both forms and the questions are as they are now.

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM lead_forms f JOIN tenants t ON t.id = f.tenant_id
   WHERE t.subdomain = 'creativeballet'
     AND ((f.slug = 'classes' AND f.question_keys = ARRAY['c_grade', 'c_cls', 'c_trial']::text[])
       OR (f.slug = 'trial' AND f.question_keys = ARRAY['c_trial', 'c_cls']::text[]));
  IF n <> 2 THEN RAISE EXCEPTION 'expected the classes and trial forms as on 2 Dec, found %', n; END IF;

  SELECT count(*) INTO n FROM tenants t,
         jsonb_array_elements(t.lead_form->'custom') q
   WHERE t.subdomain = 'creativeballet'
     AND ((q->>'id' = 'cls' AND q->>'type' = 'select' AND jsonb_array_length(q->'options') = 5)
       OR (q->>'id' = 'trial' AND (q->>'trial')::boolean));
  IF n <> 2 THEN RAISE EXCEPTION 'expected the cls (5 options) and trial questions, found %', n; END IF;

  SELECT count(*) INTO n FROM tenants
   WHERE subdomain = 'creativeballet' AND class_reminders->'trial'->>'class_question' = 'c_cls'
     AND jsonb_array_length(class_reminders->'trial'->'class_offerings') = 5;
  IF n <> 1 THEN RAISE EXCEPTION 'expected class_reminders.trial with c_cls and 5 classes, found %', n; END IF;
END $$;

UPDATE tenants t
   SET lead_form = jsonb_set(
         t.lead_form,
         '{custom}',
         (SELECT jsonb_agg(
                   CASE WHEN q->>'id' = 'cls'
                        THEN q || jsonb_build_object(
                               'type', 'multi_select',
                               'label', jsonb_build_object('en', 'Which class or classes?', 'he', 'איזה שיעור או שיעורים?'))
                        ELSE q END
                   ORDER BY i)
            FROM jsonb_array_elements(t.lead_form->'custom') WITH ORDINALITY AS c(q, i)
           WHERE q->>'id' <> 'trial')),
       class_reminders = jsonb_set(t.class_reminders, '{trial,dates}', '[]'::jsonb),
       updated_at = now()
 WHERE t.subdomain = 'creativeballet';

UPDATE lead_forms f
   SET question_keys = ARRAY['c_cls']::text[],
       intro_en = 'Tell us which class or classes interest you, and ask us anything in the message box. We''ll reply by email, and we can send you a free trial class.',
       intro_he = 'ספרו לנו איזה שיעור או שיעורים מעניינים אתכם, וכתבו לנו כל שאלה בתיבת ההודעה. נחזור אליכם במייל, ונשמח לשלוח לכם שיעור ניסיון חינם.',
       updated_at = now()
  FROM tenants t
 WHERE t.id = f.tenant_id AND t.subdomain = 'creativeballet' AND f.slug = 'classes';

UPDATE lead_forms f
   SET question_keys = ARRAY['c_cls']::text[],
       ends_on = NULL,
       title_en = 'Ask about a free trial',
       title_he = 'שאלו על שיעור ניסיון חינם',
       intro_en = 'The trial class is free. Tell us which class or classes interest her, and we''ll email you the date of her free trial.',
       intro_he = 'שיעור הניסיון בחינם. ספרו לנו איזה שיעור או שיעורים מעניינים אותה, ונשלח לכם במייל את מועד שיעור הניסיון.',
       updated_at = now()
  FROM tenants t
 WHERE t.id = f.tenant_id AND t.subdomain = 'creativeballet' AND f.slug = 'trial';
