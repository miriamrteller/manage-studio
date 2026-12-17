-- =============================================================================
-- The studio's own words in the emails it sends by hand (owner, 17 Dec 2026:
-- "all emails need to be editable on send").
--
-- tenants.email_texts = { <email key>: { message: { en, he }, signoff: { en, he } } }
-- Only the words are saved: names, classes, prices, dates, buttons and links are
-- always filled in by OpalSwift. Empty = our standard words / no sign-off.
-- See packages/shared/src/emailTexts.ts.
--
-- The enrol reminder's words (class_reminders.enrol_text, 16 Dec 2026) move here
-- as email_texts.enrol_reminder.message, so every email keeps its words in one place.
-- ADDITIVE: class_reminders.enrol_text is left as it was and is no longer read.
-- =============================================================================

ALTER TABLE tenants
  ADD COLUMN email_texts JSONB NOT NULL DEFAULT '{}'::jsonb
  CONSTRAINT tenants_email_texts_shape
    CHECK (jsonb_typeof(email_texts) = 'object' AND pg_column_size(email_texts) <= 131072);

COMMENT ON COLUMN tenants.email_texts IS
  'Studio''s own words per email: { <key>: { message: {en, he}, signoff: {en, he} } }. See packages/shared/src/emailTexts.ts.';

-- Column-level SELECT on tenants (002700_grants.sql) does not cover new columns.
-- Admins read it through RLS ("users see own tenant") and save it under
-- "admins update own tenant". Not granted to anon.
GRANT SELECT (email_texts) ON TABLE public.tenants TO authenticated;

UPDATE tenants
SET email_texts = jsonb_build_object(
  'enrol_reminder',
  jsonb_build_object(
    'message', jsonb_build_object(
      'en', COALESCE(class_reminders->'enrol_text'->>'en', ''),
      'he', COALESCE(class_reminders->'enrol_text'->>'he', '')
    ),
    'signoff', jsonb_build_object('en', '', 'he', '')
  )
)
WHERE jsonb_typeof(class_reminders->'enrol_text') = 'object'
  AND (COALESCE(class_reminders->'enrol_text'->>'en', '') <> '' OR COALESCE(class_reminders->'enrol_text'->>'he', '') <> '');
