-- =============================================================================
-- Help questions answered from the code (owner, 24 Dec 2026).
--
-- The scheduled run that handles questions Ask OpalSwift couldn't answer writes
-- the answer here (through idea-plan with the planner key), with a line for the
-- owner on what it fixed so the next person gets the answer straight away. The
-- owner sees it under "Answers ready for you" on Platform > Feedback, and can
-- edit it. Sending it to the studio waits for the owner's own yes
-- (HELP_ANSWER_SENDING in packages/shared/src/feedback.ts); help_sent_at is set
-- when it is sent.
-- =============================================================================

ALTER TABLE public.studio_feedback
  ADD COLUMN help_answer      TEXT CHECK (help_answer IS NULL OR char_length(help_answer) <= 2000),
  ADD COLUMN help_fixed_note  TEXT CHECK (help_fixed_note IS NULL OR char_length(help_fixed_note) <= 600),
  ADD COLUMN help_answered_at TIMESTAMPTZ,
  ADD COLUMN help_sent_at     TIMESTAMPTZ;

-- The owner edits the answer from Platform > Feedback (the existing super_admin update policy).
GRANT UPDATE (help_answer) ON TABLE public.studio_feedback TO authenticated;
