-- HQ takes OpalSwift's plan payments (owner, 23 Dec 2026). OpalSwift's billing uses HQ's own
-- saved Takbull keys (the studio at hq.opalswift.com), so every plan, set-up and card-check
-- payment, and every refund, goes through HQ's account and Takbull issues HQ's receipt. Each
-- paying studio is an HQ client (a person in HQ) and each of those payments is recorded as an
-- HQ payment linked to Takbull's own receipt: no second receipt is made.
--
-- These clients never get HQ's own automatic client emails: they have no classes or bookings,
-- and auto-email-send also leaves out every person listed here.
CREATE TABLE IF NOT EXISTS platform_hq_clients (
  tenant_id     UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  hq_tenant_id  UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  hq_person_id  UUID NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
COMMENT ON TABLE platform_hq_clients IS
  'Each studio paying OpalSwift, as a client (person) of HQ. Platform-only.';
CREATE UNIQUE INDEX IF NOT EXISTS uq_platform_hq_clients_person ON platform_hq_clients (hq_person_id);
ALTER TABLE platform_hq_clients ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON platform_hq_clients FROM PUBLIC, anon, authenticated;
GRANT ALL ON platform_hq_clients TO service_role;
