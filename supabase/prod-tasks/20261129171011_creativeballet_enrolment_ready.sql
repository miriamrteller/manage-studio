-- Creative Ballet (creativeballet), owner decisions 29 Nov 2026, ready for enrolment opening
-- on Wed 2 Dec 2026:
--   1. The owner's name comes off everything parents see: "Miriam will reply" / "I'll reply"
--      becomes "we'll reply". The "Leave your details" form (classes) intro now offers the
--      free trial and questions (enrolment is open, so no "opens on 2 Dec"); the switched-off
--      questions form, and the thank-you email (EN + HE). The email is signed by the studio.
--      The thank-you email also says the trial class is free (owner decision 28 Nov, PR #549).
--   2. "Daughter's grade" on the enquiry form loses its two Gan answers: classes start in
--      1st grade (Mini Ballet for little ones registers through the community centres).
--   3. Payment is cash, Bit or bank transfer (no card, no standing order): the studio's
--      payment instructions say so, and Settings > Online payments takes cash, Bit and bank
--      transfer. Bit and bank transfer show to parents once the owner adds the Bit number
--      and bank details there.
-- (The test lead "Website Test" is already gone: nothing to delete.)
--
-- Expected: UPDATE 1 (classes form), UPDATE 1 (questions form), UPDATE 1 (thank-you email),
--           UPDATE 1 (grade answers), UPDATE 1 (payment instructions), INSERT 0 1 (pay ways).
-- Guards: refuses unless the texts and answers are exactly as found on 29 Nov, and refuses
--         (rolling everything back) if the owner's name is still in any of them afterwards.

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
  SELECT count(*) INTO n FROM tenant_pay_ways WHERE tenant_id = tid;
  IF n <> 0 THEN RAISE EXCEPTION 'pay ways already set, found %', n; END IF;
END $$;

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

-- 1c. Thank-you email
UPDATE tenants
   SET lead_thank_you = lead_thank_you
     || jsonb_build_object(
          'body_en',
          replace(replace(replace(replace(
            lead_thank_you->>'body_en',
            'If you sent a question, I''ll reply personally soon.',
            'If you sent a question, we''ll reply soon.'),
            'there is a trial class for each group at its regular time (₪40). If you''d like to book, just reply',
            'there is a free trial class for each group at its regular time. If you haven''t booked it on the form yet, just reply'),
            'I''ll email you the link that morning',
            'we''ll email you the link that morning'),
            E'Looking forward to meeting you,\nMiriam\n',
            E'Looking forward to meeting you,\n'),
          'body_he',
          replace(replace(replace(replace(
            lead_thank_you->>'body_he',
            'אם שלחתם שאלה, אענה לכם באופן אישי בקרוב.',
            'אם שלחתם שאלה, נענה לכם בקרוב.'),
            'יתקיים שיעור ניסיון לכל קבוצה בשעה הקבועה שלה (40 ₪). כדי לשריין מקום, פשוט השיבו',
            'יתקיים שיעור ניסיון חינם לכל קבוצה בשעה הקבועה שלה. אם עוד לא שריינתם מקום בטופס, פשוט השיבו'),
            'אשלח לכם את הקישור באותו בוקר',
            'נשלח לכם את הקישור באותו בוקר'),
            E'מחכה להכיר,\nמרים\n',
            E'נשמח להכיר,\n')
        )
 WHERE subdomain = 'creativeballet';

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
     AND (f.intro_en ILIKE '%miriam%' OR f.intro_he LIKE '%מרים%');
  IF n <> 0 THEN RAISE EXCEPTION 'name still in % form intro(s)', n; END IF;
  SELECT count(*) INTO n FROM tenants
   WHERE subdomain = 'creativeballet'
     AND (lead_thank_you::text ILIKE '%miriam%' OR lead_thank_you::text LIKE '%מרים%'
          OR lead_thank_you::text LIKE '%₪40%' OR lead_thank_you::text LIKE '%40 ₪%');
  IF n <> 0 THEN RAISE EXCEPTION 'thank-you email still has the name or the old trial price'; END IF;
  SELECT count(*) INTO n FROM tenants t, jsonb_array_elements(t.lead_form->'custom') q,
         jsonb_array_elements(q->'options') o
   WHERE t.subdomain = 'creativeballet' AND q->>'id' = 'grade' AND o->>'en' LIKE 'Gan%';
  IF n <> 0 THEN RAISE EXCEPTION 'Gan answers left: %', n; END IF;
END $$;
