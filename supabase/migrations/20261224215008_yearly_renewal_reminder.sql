-- Email 2 weeks before a yearly plan renews (owner, 23 Dec 2026; platform terms §3, lawyer row 65):
-- the amount, the date and how to cancel. Sent once per renewal date.
ALTER TABLE studio_subscriptions
  ADD COLUMN IF NOT EXISTS renewal_reminder_for DATE;
COMMENT ON COLUMN studio_subscriptions.renewal_reminder_for IS
  'The yearly renewal date the 2-week reminder email was sent for. NULL = none sent yet.';
