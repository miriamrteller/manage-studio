-- Sign-up links can carry ?from=<tag> (WhatsApp Status, a marketing page, a friend's share).
-- The tag is saved on the new studio so OpalSwift can see where the sign-up came from.
-- Shown on the HQ lead as leads.campaign, the same field tagged enquiry links already use.
--
-- ADDITIVE: one nullable column. Existing studios stay null. A missing or bad tag never
-- blocks sign-up.

SET lock_timeout = '10s';

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS signup_from TEXT
  CHECK (signup_from IS NULL OR signup_from ~ '^[a-z0-9-]{1,40}$');

-- Studio admins read tenants by column grants. The value is written only by provision-studio
-- (service role) when the studio is created.
GRANT SELECT (signup_from) ON TABLE public.tenants TO authenticated;

COMMENT ON COLUMN public.tenants.signup_from IS
  'The ?from= tag on the sign-up link that brought this studio, or null when there was none.';
