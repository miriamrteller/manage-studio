SET lock_timeout = '10s';

-- One refund of a payment at a time (1 Jan 2027).
--
-- Each refund claims its own key first (refund_request_claims), but the Refund window's key is its
-- own, not the payment's id that OpalSwift's automatic refund uses. So a studio pressing Refund
-- while a late payment was being given back by itself could ask the provider twice. Now a payment
-- can have only one refund being made ('working') at any moment, whoever started it. Part refunds
-- one after the other still work: a finished one is 'done' (or freed), never 'working'.
--
-- A 'working' claim older than an Edge Function can run is never finished; the server marks it
-- 'unsure' (the studio checks its provider) before it lets a new refund start
-- (record-request-key.ts).
--
-- Additive. Live had no two working claims for one payment when this was written (read-only check).

CREATE UNIQUE INDEX IF NOT EXISTS refund_request_claims_one_working_per_payment
  ON public.refund_request_claims (original_payment_id)
  WHERE state = 'working';
