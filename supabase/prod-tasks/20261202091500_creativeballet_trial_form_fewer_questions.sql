-- Creative Ballet (creativeballet), owner request 2 Dec 2026: fewer questions on the free trial
-- form (/f/trial). The grade question is removed: the class cards already name the grades.
-- The form keeps "Book the free trial?" (now one tickbox, shown first) and "Which class?"
-- (now cards to tap). The main sign-up form (/classes) is unchanged. No personal data.
--
-- Expected: UPDATE 1. Guard: refuses unless the trial form still has exactly the 3 questions.

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM lead_forms f JOIN tenants t ON t.id = f.tenant_id
   WHERE t.subdomain = 'creativeballet' AND f.slug = 'trial'
     AND f.question_keys = ARRAY['c_grade', 'c_cls', 'c_trial']::text[];
  IF n <> 1 THEN RAISE EXCEPTION 'expected the trial form with c_grade, c_cls, c_trial, found %', n; END IF;
END $$;

UPDATE lead_forms f
   SET question_keys = ARRAY['c_trial', 'c_cls']::text[], updated_at = now()
  FROM tenants t
 WHERE t.id = f.tenant_id AND t.subdomain = 'creativeballet' AND f.slug = 'trial';
