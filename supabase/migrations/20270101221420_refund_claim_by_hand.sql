-- A refund recorded by hand (the studio gave the money back itself, e.g. in its card company's
-- dashboard, and records it here) is kept as such on its claim. If that record stops before it
-- finishes, the studio is asked to look at the payment, never to "check with your payment
-- provider", which could lead it to give the money back a second time.
SET lock_timeout = '10s';

ALTER TABLE public.refund_request_claims
  ADD COLUMN IF NOT EXISTS by_hand BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.refund_request_claims.by_hand IS
  'The refund was recorded by hand: no payment provider was asked. Set by the server when it claims the key.';
