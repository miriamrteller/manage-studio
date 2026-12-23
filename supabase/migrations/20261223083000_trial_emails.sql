-- Trial-end emails (owner, 23 Dec 2026): 3 days before the free trial ends, on the day, and 7
-- days after. Which ones a studio has had, so a rerun never sends one twice.
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS trial_emails_sent TEXT[] NOT NULL DEFAULT '{}';
GRANT SELECT (trial_emails_sent) ON TABLE public.tenants TO authenticated;
COMMENT ON COLUMN public.tenants.trial_emails_sent IS
  'Trial-end emails already sent to this studio''s admins: before, ended, bookings_pause.';
