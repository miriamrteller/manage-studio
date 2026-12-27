-- "Ask OpalSwift about your studio" (owner yes, 24 Dec 2026).
-- Off (the default): Ask OpalSwift answers "how do I…?" questions only, as before. On: it can
-- also answer questions about the studio's own records ("Did Maya pay yet?"). The AI only picks
-- which check to run; the app runs it with the admin's own sign-in and writes the answer.
-- Only the studio's own admin can switch it on or off. Every studio starts with it off, and no
-- studio's data changes here.

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS assistant_studio_data BOOLEAN NOT NULL DEFAULT false;

-- Studio admins read tenants by column grants; the value is changed only through
-- set_tenant_assistant_studio_data below.
GRANT SELECT (assistant_studio_data) ON TABLE public.tenants TO authenticated;

COMMENT ON COLUMN public.tenants.assistant_studio_data IS
  'Ask OpalSwift may answer questions about the studio''s own records (true), or only how-to questions (false).';

-- Write: the studio's own admin only, audited.
CREATE OR REPLACE FUNCTION public.set_tenant_assistant_studio_data(p_tenant_id UUID, p_on BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_was BOOLEAN;
BEGIN
  PERFORM private.assert_studio_admin(p_tenant_id);

  SELECT assistant_studio_data INTO v_was FROM tenants WHERE id = p_tenant_id;
  UPDATE tenants SET assistant_studio_data = p_on WHERE id = p_tenant_id;

  IF v_was IS DISTINCT FROM p_on THEN
    INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, before_state, after_state)
    VALUES (p_tenant_id, auth.uid(), 'UPDATE', 'assistant_studio_data', p_tenant_id,
            jsonb_build_object('assistant_studio_data', v_was),
            jsonb_build_object('assistant_studio_data', p_on));
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_tenant_assistant_studio_data(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_tenant_assistant_studio_data(UUID, BOOLEAN) TO authenticated;
