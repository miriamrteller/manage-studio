-- Payment screenshots sent by replying to a payment email (owner, 24 Dec 2026).
--
-- Emails that ask for money get a private reply address, reply-<token>@<platform domain>,
-- in place of the studio's own Reply-To. The email worker (workers/lead-email-ingest)
-- receives the reply, client-pay-direct passes the whole reply on to the studio's inbox
-- and saves the picture on that payment, marked "By email". The studio still confirms the
-- payment: nothing here marks anything paid.

-- One private reply address per payment, reused by every email about it.
CREATE TABLE IF NOT EXISTS email_reply_addresses (
  token              TEXT        PRIMARY KEY CHECK (token ~ '^[a-z2-7]{24}$'),
  tenant_id          UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  -- Set null when the payment is deleted: the reply still reaches the studio.
  payment_request_id UUID        REFERENCES job_payment_requests(id) ON DELETE SET NULL,
  engagement_id      UUID        REFERENCES engagements(id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT email_reply_addresses_at_most_one_subject
    CHECK (payment_request_id IS NULL OR engagement_id IS NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS email_reply_addresses_request_key
  ON email_reply_addresses (payment_request_id) WHERE payment_request_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS email_reply_addresses_engagement_key
  ON email_reply_addresses (engagement_id) WHERE engagement_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS email_reply_addresses_tenant ON email_reply_addresses (tenant_id);

COMMENT ON TABLE email_reply_addresses IS
  'Private reply address per payment email subject. Server only: Edge Functions use the service role.';
ALTER TABLE email_reply_addresses ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE email_reply_addresses TO service_role;

-- A reply that couldn't be passed on to the studio yet. Kept only until it is; the hourly job
-- (expire-scheduling-holds) tries again. Files sit in the private bucket email-reply-relays.
CREATE TABLE IF NOT EXISTS email_reply_relays (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  message_id  TEXT        NOT NULL,
  payload     JSONB       NOT NULL,
  attempts    INT         NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT email_reply_relays_message UNIQUE (tenant_id, message_id)
);
COMMENT ON TABLE email_reply_relays IS
  'Replies to payment emails waiting to be passed on to the studio inbox. Deleted once sent.';
ALTER TABLE email_reply_relays ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE email_reply_relays TO service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('email-reply-relays', 'email-reply-relays', false, 26214400)
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit;

-- Where a screenshot came from, for the "By email" mark in Finance › Payments.
ALTER TABLE client_payment_proofs
  ADD COLUMN IF NOT EXISTS proof_source TEXT NOT NULL DEFAULT 'upload'
    CHECK (proof_source IN ('upload', 'email')),
  ADD COLUMN IF NOT EXISTS proof_from_other_address BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN client_payment_proofs.proof_source IS
  'upload: sent on the payment page. email: attached to a reply to a payment email.';
COMMENT ON COLUMN client_payment_proofs.proof_from_other_address IS
  'The emailed screenshot came from an address that is not the client''s (or parent''s) email.';

-- ---------------------------------------------------------------------------------------------
-- The studio's forwarding address, payments-<studio>@ (owner, 24 Dec 2026): a screenshot that
-- came on WhatsApp or in a new email. A forwarded picture doesn't say whose payment it is, so
-- it waits here, at the top of Finance › Payments, until the studio picks. Pictures sit in the
-- private bucket payment-proofs under <tenant>/unmatched/.
CREATE TABLE IF NOT EXISTS payment_screenshots_to_match (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  proof_path  TEXT        NOT NULL,
  from_email  TEXT,
  subject     TEXT,
  -- The start of the email's text, to help the studio (and the guess of whose it is).
  excerpt     TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payment_screenshots_to_match_tenant
  ON payment_screenshots_to_match (tenant_id, received_at DESC);
COMMENT ON TABLE payment_screenshots_to_match IS
  'Payment screenshots forwarded to the studio''s payments address, waiting for the studio to pick whose payment each is.';

ALTER TABLE payment_screenshots_to_match ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS payment_screenshots_to_match_admin_read ON payment_screenshots_to_match;
CREATE POLICY payment_screenshots_to_match_admin_read ON payment_screenshots_to_match FOR SELECT
  USING (tenant_id = get_my_tenant_id() AND is_my_studio_admin());
GRANT SELECT ON TABLE payment_screenshots_to_match TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE payment_screenshots_to_match TO service_role;

-- A studio admin may delete a waiting picture (one that turned out not to be a payment).
DROP POLICY IF EXISTS "Studio admins delete unmatched payment screenshots" ON storage.objects;
CREATE POLICY "Studio admins delete unmatched payment screenshots"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'payment-proofs'
    AND (storage.foldername(name))[1] = public.get_my_tenant_id()::text
    AND (storage.foldername(name))[2] = 'unmatched'
    AND public.is_my_studio_admin()
  );

-- Put a waiting picture on the payment the studio picked: a /pay request or a class place.
-- It then shows in Finance › Payments like any other screenshot. Never marks anything paid.
CREATE OR REPLACE FUNCTION public.match_payment_screenshot(
  p_id                 UUID,
  p_payment_request_id UUID DEFAULT NULL,
  p_engagement_id      UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID := get_my_tenant_id();
  v_row       payment_screenshots_to_match%ROWTYPE;
  v_proof_id  UUID;
BEGIN
  IF v_tenant_id IS NULL OR NOT is_my_studio_admin() THEN
    RAISE EXCEPTION 'match_payment_screenshot: tenant_admin role required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (p_payment_request_id IS NULL) = (p_engagement_id IS NULL) THEN
    RAISE EXCEPTION 'match_payment_screenshot: pick one payment';
  END IF;

  SELECT * INTO v_row FROM payment_screenshots_to_match WHERE id = p_id AND tenant_id = v_tenant_id;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'match_payment_screenshot: screenshot not found';
  END IF;

  IF p_payment_request_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM job_payment_requests WHERE id = p_payment_request_id AND tenant_id = v_tenant_id) THEN
      RAISE EXCEPTION 'match_payment_screenshot: payment not found';
    END IF;
    INSERT INTO client_payment_proofs AS c
      (tenant_id, payment_request_id, proof_path, proof_sent_at, proof_requested, proof_source, proof_from_other_address)
    VALUES (v_tenant_id, p_payment_request_id, v_row.proof_path, v_row.received_at, true, 'email', false)
    ON CONFLICT (payment_request_id) WHERE payment_request_id IS NOT NULL DO UPDATE
      SET proof_path = EXCLUDED.proof_path, proof_sent_at = EXCLUDED.proof_sent_at, proof_requested = true,
          proof_source = 'email', proof_from_other_address = false
    RETURNING c.id INTO v_proof_id;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM engagements WHERE id = p_engagement_id AND tenant_id = v_tenant_id) THEN
      RAISE EXCEPTION 'match_payment_screenshot: payment not found';
    END IF;
    INSERT INTO client_payment_proofs AS c
      (tenant_id, engagement_id, proof_path, proof_sent_at, proof_requested, proof_source, proof_from_other_address)
    VALUES (v_tenant_id, p_engagement_id, v_row.proof_path, v_row.received_at, true, 'email', false)
    ON CONFLICT (engagement_id) WHERE engagement_id IS NOT NULL DO UPDATE
      SET proof_path = EXCLUDED.proof_path, proof_sent_at = EXCLUDED.proof_sent_at, proof_requested = true,
          proof_source = 'email', proof_from_other_address = false
    RETURNING c.id INTO v_proof_id;
  END IF;

  DELETE FROM payment_screenshots_to_match WHERE id = v_row.id;
  RETURN v_proof_id;
END;
$$;
REVOKE ALL ON FUNCTION public.match_payment_screenshot(UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_payment_screenshot(UUID, UUID, UUID) TO authenticated, service_role;

-- Not a payment screenshot: forget it (the app deletes the picture first).
CREATE OR REPLACE FUNCTION public.dismiss_payment_screenshot(p_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF get_my_tenant_id() IS NULL OR NOT is_my_studio_admin() THEN
    RAISE EXCEPTION 'dismiss_payment_screenshot: tenant_admin role required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  DELETE FROM payment_screenshots_to_match WHERE id = p_id AND tenant_id = get_my_tenant_id();
END;
$$;
REVOKE ALL ON FUNCTION public.dismiss_payment_screenshot(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dismiss_payment_screenshot(UUID) TO authenticated, service_role;
