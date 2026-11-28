-- =============================================================================
-- 20261128175753: Free trial class from the enquiry form (owner, 28 Nov 2026).
--
-- A studio can mark a select question on its enquiry form as a trial question
-- (tenants.lead_form custom[].trial, JSON only). When someone answers its first
-- option ("Yes"), they sign the studio's waiver straight after sending the
-- form, and signing books the free trial. Nothing to pay.
--
--   * leads.trial_requested_at  when the enquiry asked for the trial.
--   * leads.trial_person_id     who comes to the trial (the child, or the person
--                               who sent the form for themselves). Made when they
--                               start signing, so the waiver has a participant.
--   * leads.trial_waiver_evidence_id  the signed waiver. Set = trial booked.
--
-- ADDITIVE MIGRATION: three nullable columns, no data change.
-- =============================================================================

ALTER TABLE leads
  ADD COLUMN IF NOT EXISTS trial_requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS trial_person_id UUID REFERENCES people(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS trial_waiver_evidence_id UUID REFERENCES waiver_evidence(id) ON DELETE SET NULL;

COMMENT ON COLUMN leads.trial_requested_at IS
  'When the enquiry asked for a free trial class (a trial question answered Yes).';
COMMENT ON COLUMN leads.trial_person_id IS
  'Who comes to the free trial: the child, or the sender for themselves. Set when signing starts.';
COMMENT ON COLUMN leads.trial_waiver_evidence_id IS
  'The waiver signed for the free trial. Set = the trial is booked.';

CREATE INDEX IF NOT EXISTS idx_leads_trial_person ON leads(trial_person_id) WHERE trial_person_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_leads_trial_evidence ON leads(trial_waiver_evidence_id) WHERE trial_waiver_evidence_id IS NOT NULL;
