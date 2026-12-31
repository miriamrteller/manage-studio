SET lock_timeout = '10s';

-- =============================================================================
-- delete_client(p_person_id, p_confirm, p_with_parent)
--
-- Deleting a student can also delete their parent (owner yes, 31 Dec 2026; found by the
-- daily tester: the parent and their email stayed behind and could not be found).
-- The check (p_confirm = false) now also returns parent_name: the parent who would be left
-- with nothing (they hold the student's family account, nobody else is in it, they have no
-- class, booking or project of their own, no login, and no place in another family), or null. p_with_parent = true deletes
-- that parent and their family account in the same delete, under the same checks.
-- Everything else is as in 20261120063500_delete_client.sql.
--
-- The old two-argument function is dropped and remade here in one go, so the live app's
-- calls (two named arguments) keep working: p_with_parent defaults to false.
-- =============================================================================

DROP FUNCTION IF EXISTS public.delete_client(UUID, BOOLEAN);

CREATE FUNCTION public.delete_client(
  p_person_id UUID,
  p_confirm BOOLEAN DEFAULT false,
  p_with_parent BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id   UUID := client_import_admin_tenant();
  v_people      UUID[];
  v_accounts    UUID[];
  v_engagements UUID[];
  v_blockers    TEXT[] := '{}';
  v_parent      UUID;
  v_parent_name TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM people WHERE id = p_person_id AND tenant_id = v_tenant_id) THEN
    RAISE EXCEPTION 'Client not found';
  END IF;

  SELECT coalesce(array_agg(a.id), '{}') INTO v_accounts
  FROM accounts a WHERE a.person_id = p_person_id AND a.tenant_id = v_tenant_id;

  -- A student's parent who would be left with nothing: they hold the student's family account,
  -- nobody else is in it, and they have no class, booking or project of their own.
  SELECT hp.id, hp.name INTO v_parent, v_parent_name
  FROM people c
  JOIN accounts a ON a.id = c.account_id AND a.tenant_id = v_tenant_id
  JOIN people hp ON hp.id = a.person_id AND hp.tenant_id = v_tenant_id
  WHERE c.id = p_person_id
    AND a.person_id <> p_person_id
    AND NOT EXISTS (SELECT 1 FROM people o
                    WHERE o.account_id = a.id AND o.id NOT IN (p_person_id, a.person_id))
    AND NOT EXISTS (SELECT 1 FROM account_members m
                    WHERE m.account_id = a.id AND m.person_id NOT IN (p_person_id, a.person_id))
    AND NOT EXISTS (SELECT 1 FROM accounts oa WHERE oa.person_id = a.person_id AND oa.id <> a.id)
    AND NOT EXISTS (SELECT 1 FROM engagements e WHERE e.person_id = a.person_id)
    -- Never someone with a login (the owner, staff, or a parent who signs in): their login
    -- would be left pointing at nobody.
    AND hp.user_profile_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM user_profiles up WHERE up.person_id = a.person_id)
    AND NOT EXISTS (SELECT 1 FROM account_members m
                    WHERE m.person_id = a.person_id AND m.user_profile_id IS NOT NULL)
    -- Never someone who also belongs to another family.
    AND NOT EXISTS (SELECT 1 FROM account_members m
                    WHERE m.person_id = a.person_id AND m.account_id <> a.id)
  LIMIT 1;

  -- "Also delete their parent" ticked: the parent and their family account go in the same delete,
  -- under the same checks (any money or signed record keeps everything).
  IF p_with_parent AND v_parent IS NOT NULL THEN
    SELECT coalesce(array_agg(a.id), '{}') INTO v_accounts
    FROM accounts a WHERE a.tenant_id = v_tenant_id AND (a.person_id = p_person_id OR a.person_id = v_parent);
  END IF;

  SELECT coalesce(array_agg(DISTINCT p.id), '{}') INTO v_people
  FROM people p
  WHERE p.tenant_id = v_tenant_id
    AND (p.id = p_person_id OR p.account_id = ANY(v_accounts)
         OR (p_with_parent AND p.id = v_parent));

  SELECT coalesce(array_agg(e.id), '{}') INTO v_engagements
  FROM engagements e WHERE e.person_id = ANY(v_people);

  -- Money
  IF EXISTS (SELECT 1 FROM payments
             WHERE person_id = ANY(v_people) OR account_id = ANY(v_accounts) OR engagement_id = ANY(v_engagements))
     OR EXISTS (SELECT 1 FROM job_payment_requests
                WHERE engagement_id = ANY(v_engagements) AND status IN ('paid', 'refunded_manual'))
     OR EXISTS (SELECT 1 FROM billing_accounts WHERE person_id = ANY(v_people) OR account_id = ANY(v_accounts))
     OR EXISTS (SELECT 1 FROM billing_schedules WHERE engagement_id = ANY(v_engagements))
     OR EXISTS (SELECT 1 FROM service_credits WHERE person_id = ANY(v_people))
     OR EXISTS (SELECT 1 FROM class_cash_notes WHERE person_id = ANY(v_people))
  THEN
    v_blockers := v_blockers || 'payments'::text;
  END IF;

  -- Orders
  IF EXISTS (SELECT 1 FROM job_photo_orders WHERE person_id = ANY(v_people) OR engagement_id = ANY(v_engagements))
     OR EXISTS (SELECT 1 FROM shop_orders
                WHERE person_id = ANY(v_people) OR ordered_by = ANY(v_people) OR engagement_id = ANY(v_engagements))
  THEN
    v_blockers := v_blockers || 'orders'::text;
  END IF;

  -- Class cards
  IF EXISTS (SELECT 1 FROM class_cards WHERE person_id = ANY(v_people) OR account_id = ANY(v_accounts))
     OR EXISTS (SELECT 1 FROM class_card_visits WHERE person_id = ANY(v_people))
  THEN
    v_blockers := v_blockers || 'class_cards'::text;
  END IF;

  -- Signed forms
  IF EXISTS (SELECT 1 FROM waiver_evidence WHERE person_id = ANY(v_people))
     OR EXISTS (SELECT 1 FROM consent_records WHERE person_id = ANY(v_people))
     OR EXISTS (SELECT 1 FROM legal_acceptances WHERE engagement_id = ANY(v_engagements))
     OR EXISTS (SELECT 1 FROM quotes
                WHERE (engagement_id = ANY(v_engagements) OR account_id = ANY(v_accounts)) AND status = 'accepted')
  THEN
    v_blockers := v_blockers || 'signed_forms'::text;
  END IF;

  IF NOT p_confirm OR cardinality(v_blockers) > 0 THEN
    RETURN jsonb_build_object(
      'can_delete', cardinality(v_blockers) = 0,
      'deleted', false,
      'blockers', to_jsonb(v_blockers),
      'people', cardinality(v_people),
      'shoots', cardinality(v_engagements),
      'parent_name', v_parent_name
    );
  END IF;

  BEGIN
    UPDATE notification_log SET recipient_person_id = NULL WHERE recipient_person_id = ANY(v_people);
    UPDATE leads SET converted_account_id = NULL WHERE converted_account_id = ANY(v_accounts);
    UPDATE engagements SET scheduling_hold_id = NULL WHERE id = ANY(v_engagements);
    UPDATE scheduling_holds SET engagement_id = NULL WHERE engagement_id = ANY(v_engagements);

    DELETE FROM job_payment_requests WHERE engagement_id = ANY(v_engagements);
    DELETE FROM quotes WHERE engagement_id = ANY(v_engagements) OR account_id = ANY(v_accounts);
    DELETE FROM enrolment_resume_drafts WHERE engagement_id = ANY(v_engagements);
    DELETE FROM engagements WHERE id = ANY(v_engagements);

    DELETE FROM waitlist WHERE person_id = ANY(v_people);
    DELETE FROM requirement_overrides WHERE person_id = ANY(v_people);
    DELETE FROM contact_preferences WHERE person_id = ANY(v_people);
    DELETE FROM attendance WHERE person_id = ANY(v_people);
    DELETE FROM account_members WHERE person_id = ANY(v_people) OR account_id = ANY(v_accounts);

    UPDATE people SET account_id = NULL WHERE id = ANY(v_people);
    DELETE FROM accounts WHERE id = ANY(v_accounts);
    DELETE FROM people WHERE id = ANY(v_people);
  EXCEPTION WHEN foreign_key_violation OR check_violation THEN
    RETURN jsonb_build_object(
      'can_delete', false,
      'deleted', false,
      'blockers', jsonb_build_array('linked'),
      'people', cardinality(v_people),
      'shoots', cardinality(v_engagements)
    );
  END;

  -- Ids and counts only: no names or contact details in the audit log.
  INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, before_state)
  VALUES (
    v_tenant_id, auth.uid(), 'DELETE', 'people', p_person_id,
    jsonb_build_object('people', cardinality(v_people), 'shoots', cardinality(v_engagements),
                       'with_parent', p_with_parent AND v_parent IS NOT NULL)
  );

  RETURN jsonb_build_object(
    'can_delete', true,
    'deleted', true,
    'blockers', '[]'::jsonb,
    'people', cardinality(v_people),
    'shoots', cardinality(v_engagements)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_client(UUID, BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_client(UUID, BOOLEAN, BOOLEAN) TO authenticated;
