-- =============================================================================
-- What the blog articles promise (owner, 23 Dec 2026, "Yes, all as written"):
--   appointment_reminder  the day before an appointment booked online
--   quote_nudge           once, a week after a quote nobody has answered
--   most_paid_line        "Most families have already paid" in unpaid-place reminders
-- Each has a switch in tenant_automatic_emails (missing row = on). The first two are sent once
-- each through automatic_email_log by run-shoot-emails (hourly); the numbers (days before,
-- days after, window) come from packages/shared/src/automaticNudges.ts as arguments.
-- No new Edge Function. DEPENDENCIES: 20261111171000_shoot_cancelled_email.sql
-- =============================================================================

ALTER TABLE tenant_automatic_emails
  DROP CONSTRAINT IF EXISTS tenant_automatic_emails_email_key_check;
ALTER TABLE tenant_automatic_emails
  ADD CONSTRAINT tenant_automatic_emails_email_key_check CHECK (email_key IN
    ('quote_sent', 'booking_confirmed', 'shoot_reminder', 'shoot_thank_you', 'gallery_ready',
     'contract_signed_client', 'contract_signed_studio', 'review_request', 'shoot_cancelled',
     'appointment_reminder', 'quote_nudge', 'most_paid_line'));

ALTER TABLE automatic_email_log
  DROP CONSTRAINT IF EXISTS automatic_email_log_email_key_check;
ALTER TABLE automatic_email_log
  ADD CONSTRAINT automatic_email_log_email_key_check CHECK (email_key IN
    ('quote_sent', 'booking_confirmed', 'shoot_reminder', 'shoot_thank_you', 'gallery_ready',
     'contract_signed_client', 'contract_signed_studio', 'review_request', 'shoot_cancelled',
     'appointment_reminder', 'quote_nudge'));

-- -----------------------------------------------------------------------------
-- Appointments booked online whose Israel date is p_days_before days from today.
-- Projects (job_details) keep their own shoot reminder. A booking still being paid for in an
-- open hold is skipped (the client is mid-checkout); a pay-later booking is a real booking.
-- Only active clients (owner, 22 Dec 2026: nothing automatic to inactive people).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION list_due_appointment_reminders(p_now TIMESTAMPTZ DEFAULT now(), p_days_before INT DEFAULT 1)
RETURNS TABLE (
  tenant_id UUID, engagement_id UUID, person_id UUID, recipient_person_id UUID,
  recipient_email TEXT, recipient_name TEXT,
  starts_at TIMESTAMPTZ, ends_at TIMESTAMPTZ, location TEXT, offering_name TEXT
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  v_day DATE := (p_now AT TIME ZONE 'Asia/Jerusalem')::date + p_days_before;
BEGIN
  RETURN QUERY
  SELECT e.tenant_id, e.id, e.person_id, COALESCE(pp.id, p.id),
         COALESCE(pp.email, p.email), COALESCE(pp.name, p.name),
         e.booked_starts_at, e.booked_ends_at, NULLIF(trim(o.location), ''), o.name
  FROM engagements e
  JOIN offerings o     ON o.id = e.offering_id AND o.offering_type = 'appointment'
  JOIN people p        ON p.id = e.person_id
  LEFT JOIN accounts a ON a.id = p.account_id
  LEFT JOIN people pp  ON pp.id = a.person_id
  WHERE e.booked_starts_at IS NOT NULL
    AND (e.booked_starts_at AT TIME ZONE 'Asia/Jerusalem')::date = v_day
    AND e.booked_starts_at > p_now
    AND e.status IN ('active', 'pending_payment', 'pending_waiver')
    AND COALESCE(p.status, 'active') = 'active'
    AND NOT EXISTS (SELECT 1 FROM job_details jd WHERE jd.engagement_id = e.id)
    AND NOT EXISTS (
      SELECT 1 FROM scheduling_holds h
      WHERE h.engagement_id = e.id AND h.released_at IS NULL AND h.expires_at > p_now)
    AND NULLIF(trim(COALESCE(pp.email, p.email)), '') IS NOT NULL
    AND is_automatic_email_enabled(e.tenant_id, 'appointment_reminder')
    AND NOT EXISTS (
      SELECT 1 FROM automatic_email_log l
      WHERE l.email_key = 'appointment_reminder' AND l.engagement_id = e.id
        AND (l.status = 'sent' OR l.attempts >= 3))
  LIMIT 200;
END;
$$;

-- -----------------------------------------------------------------------------
-- Quotes sent p_after_days ago (a missed run still sends within p_window_days more) that the
-- client has neither approved nor declined, and that are still valid. One nudge per quote.
-- Not for a lost lead or an inactive client.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION list_due_quote_nudges(
  p_now TIMESTAMPTZ DEFAULT now(), p_after_days INT DEFAULT 7, p_window_days INT DEFAULT 7
)
RETURNS TABLE (
  tenant_id UUID, quote_id UUID, public_token TEXT, recipient_email TEXT, recipient_name TEXT,
  total_minor INT, currency TEXT, valid_until DATE, shoot_date DATE
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  v_today DATE := (p_now AT TIME ZONE 'Asia/Jerusalem')::date;
BEGIN
  RETURN QUERY
  SELECT q.tenant_id, q.id, q.public_token, c.client_email, c.client_name,
         q.total_minor, q.currency, q.valid_until, q.shoot_date
  FROM quotes q
  CROSS JOIN LATERAL quote_client_contact(q.id) c
  LEFT JOIN leads l       ON l.id = q.lead_id
  LEFT JOIN accounts a    ON a.id = q.account_id
  LEFT JOIN people ap     ON ap.id = a.person_id
  LEFT JOIN engagements e ON e.id = q.engagement_id
  LEFT JOIN people ep     ON ep.id = e.person_id
  WHERE q.status = 'sent'
    AND q.accepted_at IS NULL AND q.declined_at IS NULL
    AND q.sent_at IS NOT NULL
    AND q.sent_at <= p_now - make_interval(days => p_after_days)
    AND q.sent_at >  p_now - make_interval(days => p_after_days + p_window_days)
    AND (q.valid_until IS NULL OR q.valid_until >= v_today)
    AND (l.id IS NULL OR l.stage <> 'lost')
    AND COALESCE(ap.status, ep.status, 'active') = 'active'
    AND (e.id IS NULL OR e.status <> 'cancelled')
    AND NULLIF(trim(c.client_email), '') IS NOT NULL
    AND is_automatic_email_enabled(q.tenant_id, 'quote_nudge')
    AND NOT EXISTS (
      SELECT 1 FROM automatic_email_log lg
      WHERE lg.email_key = 'quote_nudge' AND lg.quote_id = q.id
        AND (lg.status = 'sent' OR lg.attempts >= 3))
  LIMIT 200;
END;
$$;

REVOKE ALL ON FUNCTION list_due_appointment_reminders(TIMESTAMPTZ, INT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION list_due_quote_nudges(TIMESTAMPTZ, INT, INT)    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION list_due_appointment_reminders(TIMESTAMPTZ, INT) TO service_role;
GRANT EXECUTE ON FUNCTION list_due_quote_nudges(TIMESTAMPTZ, INT, INT)    TO service_role;
