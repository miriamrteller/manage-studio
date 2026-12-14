-- Creative Ballet (creativeballet), owner request 14 Dec 2026 ("Turn it on"):
-- switch on the automatic reminders to enrol (tenants.class_reminders.enrol, PR #579,
-- read by run-class-reminders, see supabase/functions/_shared/enrol-reminders.ts).
-- Same as ticking Notifications -> Automatic emails -> "Reminders to enrol".
-- Every other class_reminders setting is kept. No personal data.
-- Run only after the release with #579 is live on prod (before it, the key is ignored).
--
-- Expected: UPDATE 1.

UPDATE tenants
   SET class_reminders = class_reminders || jsonb_build_object('enrol', true)
 WHERE subdomain = 'creativeballet';
