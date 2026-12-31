SET lock_timeout = '10s';

-- Messages › Compose: who "All" reaches (owner yes, 31 Dec 2026; found by the daily tester:
-- "All clients" reached only families with an active class, so adult clients and past or
-- imported clients were never reached, and nothing said so).
--
-- * 'all' / 'level' / 'class': everyone with an active class or booking in that scope. A
--   student in a family is reached through the family's contact (as before); a client with
--   no family is now reached themself (before, they were left out).
-- * 'everyone' (new): every client of the studio, with or without a class or booking:
--   past, imported and current, through the same family-or-self contact. The studio's own
--   owner and staff are left out unless they are also a client.
-- * 'account' and 'leads': unchanged from 20261115093000_notification_blast_leads_scope.sql.
-- Email opt-outs and "no announcements" are applied as before. One row per email; a row with
-- the family wins over the same email on its own.
-- Same signature, SECURITY DEFINER and grants (CREATE OR REPLACE keeps them).

CREATE OR REPLACE FUNCTION public.resolve_notification_blast_recipients(
  p_tenant_id UUID,
  p_scope TEXT,
  p_category_id UUID DEFAULT NULL,
  p_offering_id UUID DEFAULT NULL,
  p_account_id UUID DEFAULT NULL,
  p_recipient_query TEXT DEFAULT NULL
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
  v_query TEXT;
  v_query_is_uuid BOOLEAN;
  v_active_statuses TEXT[] := ARRAY[
    'active', 'pending_payment', 'pending_waiver', 'admin_review', 'pending_offer'
  ];
BEGIN
  IF p_tenant_id IS NULL THEN
    RAISE EXCEPTION 'tenant_id required';
  END IF;
  IF p_scope NOT IN ('all', 'level', 'class', 'account', 'leads', 'everyone') THEN
    RAISE EXCEPTION 'Invalid scope: %', p_scope;
  END IF;
  IF p_scope = 'level' AND p_category_id IS NULL THEN
    RAISE EXCEPTION 'category_id required for level scope';
  END IF;
  IF p_scope = 'class' AND p_offering_id IS NULL THEN
    RAISE EXCEPTION 'offering_id required for class scope';
  END IF;
  IF p_scope = 'account' AND p_account_id IS NULL THEN
    RAISE EXCEPTION 'account_id required for account scope';
  END IF;

  v_query := NULLIF(btrim(p_recipient_query), '');
  v_query_is_uuid := v_query IS NOT NULL
    AND v_query ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

  RETURN QUERY
  WITH in_scope AS (
    -- Active classes and bookings in the chosen scope ('everyone' and 'account': any, for the
    -- class names shown beside each person).
    SELECT e.person_id, o.name AS offering_name
    FROM engagements e
    INNER JOIN offerings o
      ON o.id = e.offering_id AND o.tenant_id = e.tenant_id
    WHERE e.tenant_id = p_tenant_id
      AND p_scope IN ('all', 'level', 'class', 'everyone', 'account')
      AND e.status = ANY(v_active_statuses)
      AND (
        p_scope IN ('all', 'everyone', 'account')
        OR (p_scope = 'level' AND o.category_id = p_category_id)
        OR (p_scope = 'class' AND e.offering_id = p_offering_id)
      )
  ),
  chosen AS (
    SELECT p.id, p.account_id
    FROM people p
    WHERE p.tenant_id = p_tenant_id
      AND (
        (p_scope IN ('all', 'level', 'class') AND p.id IN (SELECT s.person_id FROM in_scope s))
        OR (
          p_scope = 'everyone'
          -- The studio's own owner and staff are not clients just because they have a person
          -- record; one who is also a real client (a class, booking or project of their own or
          -- of someone in their family, at any time) stays in.
          AND NOT (
            EXISTS (SELECT 1 FROM user_profiles up
                    WHERE (up.id = p.user_profile_id OR up.person_id = p.id)
                      AND up.role && ARRAY['tenant_admin', 'super_admin', 'staff'])
            AND NOT EXISTS (
              SELECT 1 FROM engagements e2
              INNER JOIN people m ON m.id = e2.person_id AND m.tenant_id = p_tenant_id
              WHERE e2.tenant_id = p_tenant_id
                AND (m.id = p.id
                     OR m.account_id IN (SELECT a2.id FROM accounts a2
                                         WHERE a2.person_id = p.id AND a2.tenant_id = p_tenant_id))
            )
          )
        )
      )
  ),
  contacts AS (
    -- In a family: the family's contact person (the parent).
    SELECT ac.person_id AS contact_id, ac.id AS account_id
    FROM chosen ch
    INNER JOIN accounts ac
      ON ac.id = ch.account_id AND ac.tenant_id = p_tenant_id
    WHERE ac.person_id IS NOT NULL
    UNION
    -- The family's contact chosen themself ('everyone'): with their family.
    SELECT ac.person_id, ac.id
    FROM chosen ch
    INNER JOIN accounts ac
      ON ac.person_id = ch.id AND ac.tenant_id = p_tenant_id
    UNION
    -- No family (or a family without a contact): the person themself.
    SELECT ch.id, NULL::UUID
    FROM chosen ch
    LEFT JOIN accounts ac
      ON ac.id = ch.account_id AND ac.tenant_id = p_tenant_id
    WHERE ac.person_id IS NULL
    UNION
    -- A hand-picked account is the admin's explicit choice: it does not need an
    -- active enrolment (e.g. the owner's own family, or a family between seasons).
    SELECT ac.person_id, ac.id
    FROM accounts ac
    WHERE p_scope = 'account'
      AND ac.id = p_account_id
      AND ac.tenant_id = p_tenant_id
      AND ac.person_id IS NOT NULL
  ),
  candidates AS (
    SELECT
      lower(trim(contact.email)) AS email_key,
      trim(contact.email) AS recipient_email,
      contact.name AS recipient_name,
      contact.id AS person_id,
      am.id AS account_member_id,
      ac.name AS account_name,
      c.account_id IS NOT NULL AS in_family,
      (
        SELECT string_agg(DISTINCT s.offering_name, ', ' ORDER BY s.offering_name)
        FROM in_scope s
        INNER JOIN people member
          ON member.id = s.person_id AND member.tenant_id = p_tenant_id
        WHERE (c.account_id IS NOT NULL AND member.account_id = c.account_id)
           OR member.id = c.contact_id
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
  SELECT DISTINCT ON (c.email_key)
    c.recipient_email,
    c.recipient_name,
    c.person_id,
    c.account_member_id,
    c.account_name,
    c.class_names
  FROM candidates c
  WHERE c.email_opted_in
    AND c.notify_announcements
    AND (
      v_query IS NULL
      OR (
        NOT v_query_is_uuid
        AND (
          c.recipient_email ILIKE '%' || v_query || '%'
          OR c.recipient_name ILIKE '%' || v_query || '%'
          OR c.account_name ILIKE '%' || v_query || '%'
          OR COALESCE(c.class_names, '') ILIKE '%' || v_query || '%'
        )
      )
    )
  ORDER BY c.email_key, c.in_family DESC, c.recipient_name;

  -- 'leads': everyone on the studio's leads list who is still open (not
  -- enrolled, not lost), e.g. families waiting to hear when classes start.
  RETURN QUERY
  SELECT DISTINCT ON (lower(trim(l.email)))
    trim(l.email) AS recipient_email,
    l.name AS recipient_name,
    NULL::UUID AS person_id,
    NULL::UUID AS account_member_id,
    NULL::TEXT AS account_name,
    COALESCE(o.name, NULLIF(trim(l.interest), '')) AS class_names
  FROM leads l
  LEFT JOIN offerings o
    ON o.id = l.offering_id AND o.tenant_id = p_tenant_id
  WHERE p_scope = 'leads'
    AND l.tenant_id = p_tenant_id
    AND l.email IS NOT NULL
    AND trim(l.email) <> ''
    AND l.stage NOT IN ('won', 'lost')
    AND l.converted_account_id IS NULL
    AND (
      v_query IS NULL
      OR (
        NOT v_query_is_uuid
        AND (l.email ILIKE '%' || v_query || '%' OR l.name ILIKE '%' || v_query || '%')
      )
    )
  ORDER BY lower(trim(l.email)), l.created_at DESC;
END;
$$;

-- -----------------------------------------------------------------------------
-- preview_marketing_optins(p_person_ids): which of these people said yes to news and offers by
-- email, for the admin's own studio. Compose uses it so the list and the numbers shown before
-- sending a news-and-offers message are exactly who send-notification will send to (it filters
-- with marketing_optins in the same way).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.preview_marketing_optins(p_person_ids UUID[])
RETURNS SETOF UUID
LANGUAGE plpgsql
STABLE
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
  IF p_person_ids IS NULL OR cardinality(p_person_ids) = 0 THEN
    RETURN;
  END IF;
  IF cardinality(p_person_ids) > 5000 THEN
    RAISE EXCEPTION 'Too many people (max 5000)';
  END IF;
  RETURN QUERY SELECT * FROM public.marketing_optins(v_tenant_id, p_person_ids, 'marketing_email');
END;
$$;

REVOKE ALL ON FUNCTION public.preview_marketing_optins(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.preview_marketing_optins(UUID[]) TO authenticated;
