-- A client's own discount follows the client when their email changes.
--
-- WHY: owner rule 24 Dec 2026 "all linked info is avail in each place (not
-- duplicated)". A studio's discount for one client (class_discount_clients)
-- is saved against an email, and prices match it on the child's or a
-- parent's email. When the studio changed that client's email on their page,
-- the discount stayed on the old address and the client quietly lost it.
--
-- WHAT: when a person's email changes, a discount saved on the old address
-- moves to the new one (an email belongs to one person in a studio:
-- people_tenant_id_email_key). Prices still match on email exactly as
-- before, so no price rule changes. It does not move when the new email
-- already has its own discount: the studio's own choice for that address
-- is kept.
-- Already-saved enrolment prices never change (they are set at enrolment).
--
-- ADDITIVE. No new table or column; one trigger on people.

CREATE OR REPLACE FUNCTION private.client_discount_follows_email()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_old TEXT := lower(btrim(OLD.email));
  v_new TEXT := lower(btrim(NEW.email));
BEGIN
  IF v_old IS NULL OR v_old = '' OR v_new IS NULL OR position('@' IN v_new) <= 1 OR v_old = v_new THEN
    RETURN NEW;
  END IF;

  UPDATE class_discount_clients c
  SET email = v_new, updated_at = now()
  WHERE c.tenant_id = NEW.tenant_id
    AND c.email = v_old
    AND NOT EXISTS (
      SELECT 1 FROM class_discount_clients d WHERE d.tenant_id = NEW.tenant_id AND d.email = v_new
    );

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.client_discount_follows_email() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS client_discount_follows_email ON people;
CREATE TRIGGER client_discount_follows_email
  AFTER UPDATE OF email ON people
  FOR EACH ROW
  WHEN (OLD.email IS DISTINCT FROM NEW.email)
  EXECUTE FUNCTION private.client_discount_follows_email();
