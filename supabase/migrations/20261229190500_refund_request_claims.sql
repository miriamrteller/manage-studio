-- A refund pressed twice at the same instant gives money back once (29 Dec 2026, follow-up to
-- #1212 / #1222).
--
-- process-refund calls the payment provider before it saves the refund row, so the unique
-- payments.record_request_key alone came too late: two presses at the same moment could both
-- reach the provider. The refund's key is now claimed here first, before the provider is called:
--   working  the refund is being made
--   done     made; payment_id is the refund row
--   unsure   the provider gave no clear answer: never tried again by itself (the studio checks
--            its provider; a new refund, started on purpose, has a new key)
-- A clear "no" (nothing was refunded) frees the key again.
--
-- Only Edge Functions (service role) use this table. Additive: existing data is unchanged.

CREATE TABLE IF NOT EXISTS public.refund_request_claims (
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  request_key UUID NOT NULL,
  original_payment_id UUID NOT NULL REFERENCES public.payments(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'working' CHECK (state IN ('working', 'done', 'unsure')),
  payment_id UUID REFERENCES public.payments(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, request_key)
);

CREATE INDEX IF NOT EXISTS refund_request_claims_original_idx
  ON public.refund_request_claims (original_payment_id);
CREATE INDEX IF NOT EXISTS refund_request_claims_payment_idx
  ON public.refund_request_claims (payment_id);

COMMENT ON TABLE public.refund_request_claims IS
  'A refund''s key, claimed before the provider is called. Server only; never shown to a studio.';
ALTER TABLE public.refund_request_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.refund_request_claims FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.refund_request_claims TO service_role;
