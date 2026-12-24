-- A booking's rest is held in one place only: the booking balance (job_payment_requests).
-- Recording part of a booking's price by hand also wrote a month part (payments.period_due_minor),
-- so the rest was owed twice, or a part payment showed the booking as paid (bug 24 Dec 2026,
-- PR #848). No payment on a booking may carry a month part, whichever code path wrote it.
SELECT count(*)
FROM payments p
JOIN engagements e ON e.id = p.engagement_id
JOIN offerings o ON o.id = e.offering_id
WHERE p.period_due_minor IS NOT NULL
  AND o.offering_type = 'appointment'
  AND e.booked_starts_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM job_details j WHERE j.engagement_id = e.id);
