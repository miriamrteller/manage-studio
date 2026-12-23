-- A payment request marked paid has received at least what it asks for. Recording part of a
-- payment due once marked the whole request paid, so the rest left Owed to you (#708); now the
-- request is paid for what came in and a new request opens for the rest.
SELECT count(*)
FROM job_payment_requests r
WHERE r.status = 'paid'
  AND coalesce((
    SELECT sum(p.total_amount_minor)
    FROM payments p
    WHERE p.status = 'succeeded'
      AND (p.id = r.payment_id OR p.job_payment_request_id = r.id)
  ), 0) < r.amount_minor;
