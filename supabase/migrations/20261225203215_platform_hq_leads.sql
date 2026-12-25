-- Trial studios show as HQ leads (25 Dec 2026). A studio that starts OpalSwift's free trial
-- is a lead in HQ (the studio at hq.opalswift.com, OpalSwift's own), so the platform owner
-- sees who is trying OpalSwift beside the paying studios (platform_hq_clients). It becomes
-- "won" when the studio first pays.
--
-- These leads are sent nothing: enrol-reminder-send leaves out every lead listed here, and
-- they have no follow-up date, offering or trial class, so no other lead email reaches them.
--
-- ADDITIVE: one service-only table and one trigger.
CREATE TABLE IF NOT EXISTS platform_hq_leads (
  tenant_id     UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  hq_tenant_id  UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  lead_id       UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE platform_hq_leads IS
  'Each studio that started the free trial, as a lead in HQ. Platform-only.';
CREATE UNIQUE INDEX IF NOT EXISTS uq_platform_hq_leads_lead ON platform_hq_leads (lead_id);
ALTER TABLE platform_hq_leads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON platform_hq_leads FROM PUBLIC, anon, authenticated;
GRANT ALL ON platform_hq_leads TO service_role;

-- When the studio is deleted, its lead goes too, unless it became a paying studio (then HQ
-- keeps it with its client and payments). Account data is kept no longer than the account.
-- Not a definer: it runs as whoever deletes the studio (the service role).
CREATE OR REPLACE FUNCTION private.platform_hq_lead_gone()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM leads WHERE id = OLD.lead_id AND stage <> 'won';
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION private.platform_hq_lead_gone() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trigger_platform_hq_lead_gone ON platform_hq_leads;
CREATE TRIGGER trigger_platform_hq_lead_gone
  AFTER DELETE ON platform_hq_leads
  FOR EACH ROW EXECUTE FUNCTION private.platform_hq_lead_gone();
