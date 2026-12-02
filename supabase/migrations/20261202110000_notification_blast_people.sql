-- =============================================================================
-- Email the clients the admin ticked (owner, 2 Dec 2026: every action on clients
-- starts from the client's page or from ticked rows in the clients table).
--
-- resolve_people_blast_recipients: for each chosen person, the email that the
-- studio writes to about them: their family's contact (the parent) when they
-- belong to a family, otherwise the person themself. Unlike the 'all' scope it
-- does not need an active enrolment: the admin picked these people. Opt-outs
-- (email_opted_in, notify_announcements) and a missing email still apply.
--
-- preview_people_blast_recipients: the same list for the signed-in admin of the
-- studio (the email screen shows who it goes to before sending).
--
-- ADDITIVE: two new functions; nothing existing changes.
-- =============================================================================

CREATE OR REPLACE FUNCTION public.resolve_people_blast_recipients(
  p_tenant_id UUID,
  p_person_ids UUID[]
)
RETURNS TABLE (
  recipient_email TEXT,
  recipient_name TEXT,
  person_id UUID,
  account_member_id UUID,
  account_name TEXT,
  class_names TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_active_statuses TEXT[] := ARRAY[
    'active', 'pending_payment', 'pending_waiver', 'admin_review', 'pending_offer'
  ];
BEGIN
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id required';
  END IF;
  IF p_person_ids IS NULL OR cardinality(p_person_ids) = 0 THEN
    RETURN;
  END IF;
  IF cardinality(p_person_ids) > 500 THEN
    RAISE EXCEPTION 'Too many people (max 500)';
  END IF;

  RETURN QUERY
  WITH chosen AS (
    SELECT p.id, p.account_id
    FROM people p
    WHERE p.tenant_id = p_tenant_id
      AND p.id = ANY(p_person_ids)
  ),
  contacts AS (
    -- In a family: the family's contact person (the parent).
    SELECT ac.person_id AS contact_id, ac.id AS account_id, ch.id AS chosen_id
    FROM chosen ch
    INNER JOIN accounts ac
      ON ac.id = ch.account_id AND ac.tenant_id = p_tenant_id
    WHERE ac.person_id IS NOT NULL
    UNION
    -- No family (or a family without a contact): the person themself.
    SELECT ch.id AS contact_id, ch.account_id, ch.id AS chosen_id
    FROM chosen ch
    LEFT JOIN accounts ac
      ON ac.id = ch.account_id AND ac.tenant_id = p_tenant_id
    WHERE ac.person_id IS NULL
  ),
  candidates AS (
    SELECT
      lower(trim(contact.email)) AS email_key,
      trim(contact.email) AS recipient_email,
      contact.name AS recipient_name,
      contact.id AS person_id,
      am.id AS account_member_id,
      ac.name AS account_name,
      (
        SELECT string_agg(DISTINCT o2.name, ', ' ORDER BY o2.name)
        FROM engagements e2
        INNER JOIN offerings o2
          ON o2.id = e2.offering_id AND o2.tenant_id = p_tenant_id
        WHERE e2.tenant_id = p_tenant_id
          AND e2.person_id = c.chosen_id
          AND e2.status = ANY(v_active_statuses)
      ) AS class_names,
      COALESCE(cp.email_opted_in, true) AS email_opted_in,
      COALESCE(cp.notify_announcements, true) AS notify_announcements
    FROM contacts c
    INNER JOIN people contact
      ON contact.id = c.contact_id AND contact.tenant_id = p_tenant_id
    LEFT JOIN accounts ac
      ON ac.id = c.account_id AND ac.tenant_id = p_tenant_id
    LEFT JOIN account_members am
      ON am.account_id = ac.id
     AND am.person_id = contact.id
     AND am.role = 'account_holder'
    LEFT JOIN contact_preferences cp
      ON cp.person_id = contact.id
     AND cp.tenant_id = p_tenant_id
     AND cp.account_member_id IS NULL
    WHERE contact.email IS NOT NULL
      AND trim(contact.email) <> ''
  )
  SELECT DISTINCT ON (cd.email_key)
    cd.recipient_email,
    cd.recipient_name,
    cd.person_id,
    cd.account_member_id,
    cd.account_name,
    cd.class_names
  FROM candidates cd
  WHERE cd.email_opted_in
    AND cd.notify_announcements
  ORDER BY cd.email_key, cd.recipient_name;
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_people_blast_recipients(UUID, UUID[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.resolve_people_blast_recipients(UUID, UUID[]) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_people_blast_recipients(UUID, UUID[]) TO service_role;

CREATE OR REPLACE FUNCTION public.preview_people_blast_recipients(
  p_person_ids UUID[]
)
RETURNS TABLE (
  recipient_email TEXT,
  recipient_name TEXT,
  person_id UUID,
  account_member_id UUID,
  account_name TEXT,
  class_names TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM user_profiles
    WHERE id = auth.uid()
      AND ('tenant_admin' = ANY(role) OR 'super_admin' = ANY(role))
  ) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  v_tenant_id := get_my_tenant_id();
  IF v_tenant_id IS NULL THEN
    RAISE EXCEPTION 'Tenant not found';
  END IF;

  RETURN QUERY
  SELECT * FROM public.resolve_people_blast_recipients(v_tenant_id, p_person_ids);
END;
$$;

REVOKE ALL ON FUNCTION public.preview_people_blast_recipients(UUID[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.preview_people_blast_recipients(UUID[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.preview_people_blast_recipients(UUID[]) TO authenticated;
