-- Creative Ballet (creativeballet), owner request 16 Dec 2026: every reminder names the
-- child, so the enquiry forms ask for her first name (optional, never required).
-- Needs the code release that reads presets[].label (packages/shared/src/leadForm.ts).
--
--  1. The ready-made "Child's name" question is switched on, worded
--     "Daughter's first name" / "השם הפרטי של הבת", not required. Answers go to
--     leads.child_name, which the reminders and the trial form already use.
--  2. The sign-up form (/f/classes) and the trial form (/f/trial) ask it first, then the class.
--     The parties and questions forms are unchanged.
-- No personal data.
--
-- Expected: DO, UPDATE 1 (tenants), UPDATE 2 (lead_forms).
-- Guard: refuses unless both forms ask only the class question, as they do now.

DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM lead_forms f JOIN tenants t ON t.id = f.tenant_id
   WHERE t.subdomain = 'creativeballet'
     AND f.slug IN ('classes', 'trial')
     AND f.question_keys = ARRAY['c_cls']::text[];
  IF n <> 2 THEN RAISE EXCEPTION 'expected the classes and trial forms asking only c_cls, found %', n; END IF;

  SELECT count(*) INTO n FROM tenants
   WHERE subdomain = 'creativeballet'
     AND coalesce((lead_form->'presets'->'child_name'->>'enabled')::boolean, false) = false;
  IF n <> 1 THEN RAISE EXCEPTION 'expected the child name question to be off, found %', n; END IF;
END $$;

UPDATE tenants t
   SET lead_form = jsonb_set(
         CASE WHEN jsonb_typeof(t.lead_form->'presets') = 'object' THEN t.lead_form
              ELSE t.lead_form || jsonb_build_object('presets', '{}'::jsonb) END,
         '{presets,child_name}',
         jsonb_build_object(
           'enabled', true,
           'required', false,
           'label', jsonb_build_object('en', 'Daughter''s first name', 'he', 'השם הפרטי של הבת'))),
       updated_at = now()
 WHERE t.subdomain = 'creativeballet';

UPDATE lead_forms f
   SET question_keys = ARRAY['child_name', 'c_cls']::text[],
       updated_at = now()
  FROM tenants t
 WHERE t.id = f.tenant_id AND t.subdomain = 'creativeballet' AND f.slug IN ('classes', 'trial');
