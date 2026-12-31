-- =============================================================================
-- Monthly payment reminders (owner yes, 31 Dec 2026, on the drawing): one more automatic email
-- with a switch in tenant_automatic_emails (missing row = on), and the two days of the month the
-- reminders go. NULL days = the usual ones, the 5th and the 15th (packages/shared/src/monthlyFees.ts,
-- which has the same limits). Sent by run-auto-emails; each goes once (notification_log dunning_key).
-- Undo: drop the column and put the old list of keys back.
-- =============================================================================

SET lock_timeout = '10s';

ALTER TABLE public.tenant_automatic_emails
  ADD COLUMN IF NOT EXISTS month_days SMALLINT[]
    CONSTRAINT tenant_automatic_emails_month_days_check CHECK (
      month_days IS NULL OR (
        cardinality(month_days) = 2
        AND array_position(month_days, NULL) IS NULL
        AND month_days[1] BETWEEN 3 AND 20
        AND month_days[2] BETWEEN month_days[1] + 5 AND 28
      )
    );

COMMENT ON COLUMN public.tenant_automatic_emails.month_days IS
  'monthly_reminder only: the two days of the month the reminders go. NULL = the 5th and the 15th.';

-- safe: the same rule with one more key; every saved row already fits it.
ALTER TABLE public.tenant_automatic_emails
  DROP CONSTRAINT IF EXISTS tenant_automatic_emails_email_key_check;
ALTER TABLE public.tenant_automatic_emails
  ADD CONSTRAINT tenant_automatic_emails_email_key_check CHECK (email_key IN
    ('quote_sent', 'booking_confirmed', 'shoot_reminder', 'shoot_thank_you', 'gallery_ready',
     'contract_signed_client', 'contract_signed_studio', 'review_request', 'shoot_cancelled',
     'appointment_reminder', 'quote_nudge', 'most_paid_line', 'monthly_reminder'));
