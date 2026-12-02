-- =============================================================================
-- Free trials sent by the studio (owner, 2 Dec 2026). The public form is an
-- enquiry only; from a lead the studio sends a trial link for one or more
-- classes. Each class is one row here:
--   * trial_date set: the trial is on that day (the class's next meeting with
--     a place). It is booked once the lead's form is signed
--     (leads.trial_waiver_evidence_id); unsigned, it holds its place for a few days.
--   * trial_date NULL and waitlist_at set: the class was full, the lead is on
--     its trial waiting list. When a place frees, the first in line is sent the
--     trial link automatically (offered_at).
-- Written by the edge functions only (service role); the studio's admins can read.
-- ADDITIVE.
-- =============================================================================

CREATE TABLE IF NOT EXISTS lead_trials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  offering_id UUID NOT NULL REFERENCES offerings(id) ON DELETE CASCADE,
  trial_date DATE,
  sent_at TIMESTAMPTZ,
  waitlist_at TIMESTAMPTZ,
  offered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (lead_id, offering_id)
);

COMMENT ON TABLE lead_trials IS
  'Free trial classes the studio sent a lead (one row per class): the day, or the class''s trial waiting list. _shared/trial-booking.ts.';

CREATE INDEX IF NOT EXISTS idx_lead_trials_day ON lead_trials(tenant_id, offering_id, trial_date);
CREATE INDEX IF NOT EXISTS idx_lead_trials_waitlist ON lead_trials(tenant_id, offering_id, waitlist_at)
  WHERE trial_date IS NULL AND waitlist_at IS NOT NULL;

ALTER TABLE lead_trials ENABLE ROW LEVEL SECURITY;

CREATE POLICY lead_trials_super_admin ON lead_trials FOR ALL USING (is_super_admin());
CREATE POLICY lead_trials_admin_read ON lead_trials FOR SELECT
  USING (tenant_id = get_my_tenant_id() AND EXISTS (
    SELECT 1 FROM user_profiles WHERE id = (SELECT auth.uid()) AND 'tenant_admin' = ANY(role)));

REVOKE ALL ON TABLE lead_trials FROM anon;
GRANT SELECT ON TABLE lead_trials TO authenticated;
GRANT ALL ON TABLE lead_trials TO service_role;
