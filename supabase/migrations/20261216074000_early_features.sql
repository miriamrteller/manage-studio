-- "Get new features early" (owner, 16 Dec 2026).
-- Off (the default): a studio gets new features together on the 1st of each month, with a
-- short "What's new". On: it gets each new feature the day it goes live. Fixes always reach
-- every studio straight away; only new features wait (see apps/web/src/features/whats-new).
-- No studio's data changes here: every studio starts with it off. OpalSwift HQ and the dev
-- website are treated as early in the app's code, not by a data change.

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS early_features BOOLEAN NOT NULL DEFAULT false;

-- Studio admins read tenants by column grants; the value is changed only through
-- set_tenant_early_features below.
GRANT SELECT (early_features) ON TABLE public.tenants TO authenticated;

COMMENT ON COLUMN public.tenants.early_features IS
  'Studio gets new features the day they go live (true) or on the 1st of each month (false).';

-- Read: anyone on the studio's site (guests and parents see new features on the same day
-- as the studio). It is a plain yes/no about the studio, nothing private.
CREATE OR REPLACE FUNCTION public.tenant_early_features(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((SELECT early_features FROM tenants WHERE id = p_tenant_id), false);
$$;

REVOKE ALL ON FUNCTION public.tenant_early_features(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.tenant_early_features(UUID) TO anon, authenticated;

-- Write: the studio's own admin only, audited.
CREATE OR REPLACE FUNCTION public.set_tenant_early_features(p_tenant_id UUID, p_on BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_was BOOLEAN;
BEGIN
  PERFORM private.assert_studio_admin(p_tenant_id);

  SELECT early_features INTO v_was FROM tenants WHERE id = p_tenant_id;
  UPDATE tenants SET early_features = p_on WHERE id = p_tenant_id;

  IF v_was IS DISTINCT FROM p_on THEN
    INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, before_state, after_state)
    VALUES (p_tenant_id, auth.uid(), 'UPDATE', 'early_features', p_tenant_id,
            jsonb_build_object('early_features', v_was),
            jsonb_build_object('early_features', p_on));
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_tenant_early_features(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_tenant_early_features(UUID, BOOLEAN) TO authenticated;
