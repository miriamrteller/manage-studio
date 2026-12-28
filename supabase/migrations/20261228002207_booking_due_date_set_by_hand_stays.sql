-- A booking balance's due date set by hand stays when the booking moves (coordinator, 28 Dec 2026).
--
-- booking_balance_follows_booking (20261222093627) moved every unpaid booking balance to the
-- new booking day, so a due date the studio had set by hand was overwritten. Now only a balance
-- still due on the booking's old day moves with it: that is a date nobody changed. A date the
-- studio set to any other day stays. (A studio date that happens to equal the old booking day
-- cannot be told apart, and moving it keeps it "on the booking day", as before.)
-- The rest of a part-paid balance copies its due date, so it follows (or stays) the same way.
-- Cancelling a booking still cancels its unpaid balance. Live check 28 Dec: no booking balances.
-- =============================================================================

CREATE OR REPLACE FUNCTION booking_balance_follows_booking()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Only bookings at a time; a project (job_details) keeps its quote's deposit and balance.
  IF NOT EXISTS (
    SELECT 1 FROM offerings o WHERE o.id = NEW.offering_id AND o.offering_type = 'appointment'
  ) OR EXISTS (SELECT 1 FROM job_details j WHERE j.engagement_id = NEW.id) THEN
    RETURN NEW;
  END IF;

  IF NEW.status IN ('cancelled', 'withdrawn') AND OLD.status IS DISTINCT FROM NEW.status THEN
    UPDATE job_payment_requests
       SET status = 'cancelled'
     WHERE engagement_id = NEW.id
       AND created_by IS NULL
       AND status IN ('pending', 'sent');
  ELSIF NEW.booked_starts_at IS NOT NULL
        AND NEW.booked_starts_at IS DISTINCT FROM OLD.booked_starts_at THEN
    UPDATE job_payment_requests
       -- The studio's day: studios have no time zone of their own; Asia/Jerusalem is the one
       -- studio time zone (STUDIO_TIME_ZONE in packages/shared/src/studioTime.ts, as #681).
       SET due_date = (NEW.booked_starts_at AT TIME ZONE 'Asia/Jerusalem')::date,
           due_reminder_sent_at = NULL,
           overdue_reminder_sent_at = NULL
     WHERE engagement_id = NEW.id
       AND created_by IS NULL
       AND status IN ('pending', 'sent')
       -- Still on the old booking day = nobody changed it. A date set by hand stays.
       AND due_date IS NOT DISTINCT FROM (OLD.booked_starts_at AT TIME ZONE 'Asia/Jerusalem')::date;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION booking_balance_follows_booking() FROM PUBLIC, anon, authenticated;
