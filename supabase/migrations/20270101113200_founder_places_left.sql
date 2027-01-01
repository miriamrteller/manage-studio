-- How many founder places the owner can still give (owner, 1 Jan 2027: "I want me to be in charge
-- of the number, but I need to manually choose who's a founder"). HQ's email about a new trial
-- studio asks whether to offer it a place while this is above 0. The same count
-- add_platform_founder_place refuses on, so the email and Platform → Billing never disagree.
-- NULL: no founder price saved yet.
SET lock_timeout = '10s';

CREATE OR REPLACE FUNCTION founder_places_left()
RETURNS INT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT greatest(o.places - (SELECT count(*)::INT FROM platform_private_codes k WHERE private.founder_place_used(k)), 0)
    FROM platform_private_offer o;
$$;
REVOKE ALL ON FUNCTION founder_places_left() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION founder_places_left() TO service_role;
