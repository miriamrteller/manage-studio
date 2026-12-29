-- Two more automatic emails for studios with appointments or projects (owner, 29 Dec 2026:
-- "put them both in, switched off, for the client to turn on"): after a client's first
-- booking, and a year to the day after an appointment or project. They show, ready-made and
-- switched off, in every such studio's list; a studio's own copy is saved (with `starter`)
-- the first time it edits or switches one on. Rules and words: packages/shared/src/autoEmails.ts.
-- ADDITIVE: a wider event list and a new nullable column.

ALTER TABLE auto_emails DROP CONSTRAINT IF EXISTS auto_emails_event_check;
ALTER TABLE auto_emails ADD CONSTRAINT auto_emails_event_check
  CHECK (event IN ('enrolled', 'first_class', 'trial_class', 'birthday', 'last_visit', 'booking', 'first_booking', 'anniversary'));

-- The ready-made email a row was made from (READY_MADE_AUTO_EMAILS); NULL for the studio's own.
ALTER TABLE auto_emails ADD COLUMN IF NOT EXISTS starter TEXT
  CHECK (starter IS NULL OR starter IN ('first_booking', 'anniversary'));

-- One copy of each ready-made email per studio (a double tap never makes two).
CREATE UNIQUE INDEX IF NOT EXISTS auto_emails_tenant_starter ON auto_emails (tenant_id, starter) WHERE starter IS NOT NULL;

-- A gift in a news-and-offers email (owner, 29 Dec 2026: "add a birthday gift - discount or
-- offer", then yes to every news-and-offers email). {type:'discount', unit, value, days} or
-- {type:'offer', text, days}; NULL = none. Checked in packages/shared/src/autoEmails.ts.
ALTER TABLE auto_emails ADD COLUMN IF NOT EXISTS gift JSONB
  CHECK (gift IS NULL OR (jsonb_typeof(gift) = 'object' AND gift->>'type' IN ('discount', 'offer') AND pg_column_size(gift) < 2000));

-- run-auto-emails makes each client's own gift code (a coupon for their email, used once).
GRANT SELECT, INSERT ON class_discount_coupons TO service_role;
