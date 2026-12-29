SET lock_timeout = '10s';

-- =============================================================================
-- Owner, 29 Dec 2026: "we need another receipt setting: english or hebrew ... default to hebrew",
-- and "add a switch to each client page setting to choose english or hebrew receipts".
--
-- * tenants.receipt_language: the language this studio's receipts are made in. Null: not chosen,
--   so Hebrew in Israel (receiptLanguage, packages/shared/src/receiptLanguage.ts).
-- * people.receipt_language: this client's own. Null: the studio's. Only the studio changes it.
--
-- ADDITIVE: two nullable columns, empty for everyone. No saved record is changed. To undo: drop the
-- two triggers, their function and the two columns; receipts go back to Hebrew in Israel.
-- =============================================================================
ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS receipt_language TEXT
    CONSTRAINT tenants_receipt_language_check CHECK (public.is_language(receipt_language));
COMMENT ON COLUMN public.tenants.receipt_language IS
  'Finance › Receipt settings: the language receipts are made in. Null: not chosen (Hebrew in Israel).';
GRANT SELECT (receipt_language) ON TABLE public.tenants TO authenticated;

ALTER TABLE public.people
  ADD COLUMN IF NOT EXISTS receipt_language TEXT;
-- Holds for every change from now on, without reading every row now; the column starts empty.
ALTER TABLE public.people
  ADD CONSTRAINT people_receipt_language_check CHECK (public.is_language(receipt_language)) NOT VALID;
COMMENT ON COLUMN public.people.receipt_language IS
  'The language of this client''s receipts. Null: the studio''s Receipt settings.';

-- A client can edit their own row: this choice, like the one for emails, stays the studio's.
CREATE FUNCTION private.receipt_language_is_the_studios()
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
  NEW.receipt_language := CASE WHEN TG_OP = 'UPDATE' THEN OLD.receipt_language ELSE NULL END;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.receipt_language_is_the_studios() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER receipt_language_is_the_studios_insert
  BEFORE INSERT ON public.people
  FOR EACH ROW
  WHEN (NEW.receipt_language IS NOT NULL)
  EXECUTE FUNCTION private.receipt_language_is_the_studios();
CREATE TRIGGER receipt_language_is_the_studios_update
  BEFORE UPDATE OF receipt_language ON public.people
  FOR EACH ROW
  WHEN (OLD.receipt_language IS DISTINCT FROM NEW.receipt_language)
  EXECUTE FUNCTION private.receipt_language_is_the_studios();
