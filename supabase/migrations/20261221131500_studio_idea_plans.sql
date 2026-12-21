-- =============================================================================
-- 20261221131500: studio ideas get a plan, the studio confirms it, the platform
-- owner decides, and approved ideas are built (owner, 21 Dec 2026).
--
-- Flow (supabase/functions/_shared/ideas/):
--   drafting    the idea came in; a plan is being written (retried by the cron)
--   with_studio the plan was emailed to the studio: "Yes, that's it" or
--               "Suggest changes" (at most 2 rounds; 7 days with no answer = final)
--   with_owner  the studio's final version: the owner taps Build it or Not doing
--   building    approved; the scheduled build task builds it
--   live        the feature reached the studio; it was emailed
--   declined    Not doing; the studio was emailed
--
-- Only ideas sent after the flow reached the studio get a stage; older rows and
-- bugs/help keep idea_stage NULL. The new columns are written only by Edge
-- Functions (service role). The owner still reads every row (RLS unchanged).
--
-- ADDITIVE MIGRATION: new columns and a schedule only.
-- =============================================================================

ALTER TABLE studio_feedback
  ADD COLUMN idea_stage TEXT
    CHECK (idea_stage IS NULL OR idea_stage IN ('drafting', 'with_studio', 'with_owner', 'building', 'live', 'declined')),
  ADD COLUMN idea_plan JSONB,
  ADD COLUMN idea_rounds SMALLINT NOT NULL DEFAULT 0 CHECK (idea_rounds BETWEEN 0 AND 2),
  ADD COLUMN idea_changes JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN idea_language TEXT CHECK (idea_language IS NULL OR idea_language IN ('en', 'he')),
  ADD COLUMN idea_draft_attempts SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN idea_plan_sent_at TIMESTAMPTZ,
  ADD COLUMN idea_decided_at TIMESTAMPTZ,
  ADD COLUMN idea_owner_note TEXT CHECK (idea_owner_note IS NULL OR length(idea_owner_note) <= 500),
  ADD COLUMN idea_live_at TIMESTAMPTZ;

COMMENT ON COLUMN studio_feedback.idea_stage IS
  'Idea flow: drafting, with_studio, with_owner, building, live, declined. NULL for bugs, help and ideas sent before the flow.';
COMMENT ON COLUMN studio_feedback.idea_plan IS
  'Latest plan: studio lines (what, where, to do) in idea_language, plus the owner check (fits, sensible, breaking, recommendation). See _shared/ideas/plan.ts.';
COMMENT ON COLUMN studio_feedback.idea_rounds IS
  'How many times the studio suggested changes (at most 2).';
COMMENT ON COLUMN studio_feedback.idea_changes IS
  'The studio''s suggested changes, oldest first (array of strings).';

CREATE INDEX idx_studio_feedback_idea_stage ON studio_feedback(idea_stage) WHERE idea_stage IS NOT NULL;

-- Every hour: write plans that failed the first time, make 7-day-old plans final,
-- and email studios whose idea has gone live.
SELECT cron.unschedule(jobid)
FROM cron.job
WHERE command ILIKE '%/functions/v1/run-idea-steps%';

SELECT cron.schedule(
  '23 * * * *',
  $$
  SELECT net.http_post(
    url := get_supabase_functions_url() || '/functions/v1/run-idea-steps',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', get_cron_secret()
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);
