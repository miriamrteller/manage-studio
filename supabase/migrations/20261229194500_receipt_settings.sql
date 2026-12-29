-- Finance › Receipt settings (owner yes, 29 Dec 2026): one place for a studio's receipt defaults,
-- and a choice per client.
--
-- * tenants.receipt_make_now / receipt_email_client / email_every_receipt (already there) become
--   the studio's settings: when a payment is recorded, whether the client is emailed its receipt,
--   and whether the studio gets a copy of every receipt. The payment form no longer remembers ticks.
-- * tenants.receipt_comment_parts: the details a receipt's comment starts with, in a fixed order
--   (packages/shared/src/receiptComment.ts). Starts with the shoot's title and its date.
-- * people.receipt_email_client: this client's own choice. Null: the studio's setting. True: always
--   emailed. False: never emailed by itself (the studio can still press Send). Only the studio's
--   admins change it (a client can edit their own row).
-- * One studio setting, "Email me every receipt": a studio that unticked "Email me a copy" before
--   29 Dec 2026 (receipt_email_studio false) keeps that choice. receipt_email_studio is no longer
--   read, and is dropped later in its own change.

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS receipt_comment_parts TEXT[] NOT NULL DEFAULT ARRAY['title', 'shoot_date']::TEXT[]
    CONSTRAINT tenants_receipt_comment_parts_known
    CHECK (receipt_comment_parts <@ ARRAY['title', 'payment_name', 'shoot_date', 'location', 'quote_notes', 'paid_on']::TEXT[]);
COMMENT ON COLUMN public.tenants.receipt_comment_parts IS
  'Finance › Receipt settings: the details a receipt''s comment starts with. Each can be changed before the receipt is made.';
GRANT SELECT (receipt_comment_parts) ON TABLE public.tenants TO authenticated;

UPDATE public.tenants SET email_every_receipt = false WHERE receipt_email_studio = false AND email_every_receipt;

ALTER TABLE public.people
  ADD COLUMN IF NOT EXISTS receipt_email_client BOOLEAN;
COMMENT ON COLUMN public.people.receipt_email_client IS
  'Receipt emails for this client: null = the studio''s Receipt settings, true = always, false = only when the studio presses Send.';

-- ------------------------------------------------------------ the client's choice is the studio's
CREATE OR REPLACE FUNCTION private.receipt_email_choice_is_the_studios()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR is_super_admin() OR EXISTS (
    SELECT 1 FROM user_profiles up
    WHERE up.id = auth.uid() AND up.tenant_id = NEW.tenant_id AND 'tenant_admin' = ANY(up.role)
  ) THEN
    RETURN NEW;
  END IF;
  NEW.receipt_email_client := CASE WHEN TG_OP = 'UPDATE' THEN OLD.receipt_email_client ELSE NULL END;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.receipt_email_choice_is_the_studios() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER receipt_email_choice_is_the_studios_insert
  BEFORE INSERT ON public.people
  FOR EACH ROW
  WHEN (NEW.receipt_email_client IS NOT NULL)
  EXECUTE FUNCTION private.receipt_email_choice_is_the_studios();
CREATE TRIGGER receipt_email_choice_is_the_studios_update
  BEFORE UPDATE OF receipt_email_client ON public.people
  FOR EACH ROW
  WHEN (OLD.receipt_email_client IS DISTINCT FROM NEW.receipt_email_client)
  EXECUTE FUNCTION private.receipt_email_choice_is_the_studios();
