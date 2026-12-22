-- =============================================================================
-- Deposit at booking (owner, 22 Dec 2026: "Build classes, bookings and quotes as drawn", step 3)
--
-- A package that clients book at a time can take a deposit when they book, instead of the
-- full price. The deposit is the package's deposit percent (the one quotes use, NULL = 30).
-- The rest becomes a payment due (job_payment_requests, like a quote's balance), due on the
-- day of the booking, so reminders, Owed, Record a payment and receipts work as they do for
-- quotes. finalise-payment makes the balance when the deposit is paid.
--
-- The balance follows its booking: when the booking moves, its due date moves with it; when
-- the booking is cancelled, an unpaid balance is cancelled too. Only balances the booking made
-- (created_by NULL) on bookings at a time (offering_type 'appointment', no job_details) are
-- touched: projects keep their quote's deposit and balance as before.
-- =============================================================================

ALTER TABLE offerings
  ADD COLUMN IF NOT EXISTS booking_deposit BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN offerings.booking_deposit IS
  'Bookings at a time: clients pay the deposit (deposit_percent, NULL = 30) when they book; the rest is a payment due on the day. Off = the full price when they book.';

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
       AND status IN ('pending', 'sent');
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION booking_balance_follows_booking() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trigger_booking_balance_follows_booking ON engagements;
CREATE TRIGGER trigger_booking_balance_follows_booking
  AFTER UPDATE OF status, booked_starts_at ON engagements
  FOR EACH ROW EXECUTE FUNCTION booking_balance_follows_booking();
