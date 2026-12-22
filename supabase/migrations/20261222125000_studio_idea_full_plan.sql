-- 20261222125000: studio idea plans come from the scheduled planning run, which reads the
-- code (owner, 22 Dec 2026). The studio is told at once that its idea arrived; the plan follows
-- within a day. The run hands the plan to the idea-plan Edge Function, which stores it here.

ALTER TABLE studio_feedback
  ADD COLUMN IF NOT EXISTS idea_full_plan TEXT
    CHECK (idea_full_plan IS NULL OR length(idea_full_plan) <= 20000);

COMMENT ON COLUMN studio_feedback.idea_full_plan IS
  'Full plan (markdown) from the planning run, for the platform owner and the build. Never shown to the studio.';

COMMENT ON COLUMN studio_feedback.idea_stage IS
  'Idea flow: drafting (waiting for the planning run), with_studio, with_owner, building, live, declined. NULL for bugs, help and ideas sent before the flow.';
