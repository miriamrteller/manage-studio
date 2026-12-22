-- Places left in each public class (workflow audit C19, owner yes 22 Dec 2026): the public
-- Classes page shows "3 places left" or "Full". Only a number per class; no one's details.
-- A place counts as taken by the same statuses the studio's class list counts
-- (IN_CLASS_STATUSES in apps/web/src/features/classes/moveStudents.ts).
CREATE OR REPLACE FUNCTION public.get_public_class_places(p_subdomain TEXT)
RETURNS TABLE (offering_id UUID, places_left INT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT o.id,
         GREATEST(o.max_capacity - count(e.id)::int, 0)
  FROM offerings o
  JOIN tenants t ON t.id = o.tenant_id
  LEFT JOIN engagements e
    ON e.offering_id = o.id
   AND e.status IN ('active', 'pending_payment', 'pending_waiver', 'admin_review', 'pending_offer')
  WHERE t.subdomain = trim(p_subdomain)
    AND o.offering_type = 'class'
    AND o.is_public = true
    AND o.status = 'active'
  GROUP BY o.id, o.max_capacity;
$$;

REVOKE EXECUTE ON FUNCTION public.get_public_class_places(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_class_places(TEXT) TO anon, authenticated;
