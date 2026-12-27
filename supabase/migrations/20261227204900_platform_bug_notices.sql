-- =============================================================================
-- Bug emails to the studio admin (owner, 24 and 27 Dec 2026: "transparent emails
-- to the admin if there's a bug, and when it is fixed").
--
-- One row per studio per problem (GitHub issue): "we found it, we're fixing it",
-- then "fixed" once the fix is live. The unique key keeps it to one pair per
-- problem per studio. The text is written for that studio only, in English and
-- Hebrew. Written by the service role only (idea-plan with the planner key, and
-- the hourly run-idea-steps); the platform owner can read it on Platform >
-- Feedback. Rules: packages/shared/src/bugNotices.ts.
-- =============================================================================

CREATE TABLE public.platform_bug_notices (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  -- The studio's own bug report, when it reported this problem itself.
  feedback_id       UUID REFERENCES public.studio_feedback(id) ON DELETE SET NULL,
  issue             INTEGER NOT NULL CHECK (issue > 0),
  -- { "en": { topic, what_wrong, affects, meanwhile, works_now, todo }, "he": { ... } }
  text              JSONB NOT NULL,
  confirmed_sent_at TIMESTAMPTZ,
  -- When the deployed code first listed the fix (cleared if a release is rolled back).
  fix_seen_at       TIMESTAMPTZ,
  fixed_sent_at     TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, issue)
);

CREATE INDEX platform_bug_notices_feedback_idx ON public.platform_bug_notices (feedback_id);
CREATE INDEX platform_bug_notices_open_idx ON public.platform_bug_notices (created_at) WHERE fixed_sent_at IS NULL;

ALTER TABLE public.platform_bug_notices ENABLE ROW LEVEL SECURITY;
CREATE POLICY platform_bug_notices_super_admin_select ON public.platform_bug_notices
  FOR SELECT USING (public.is_super_admin());
REVOKE ALL ON TABLE public.platform_bug_notices FROM anon, authenticated;
GRANT SELECT ON TABLE public.platform_bug_notices TO authenticated;
GRANT ALL ON TABLE public.platform_bug_notices TO service_role;
