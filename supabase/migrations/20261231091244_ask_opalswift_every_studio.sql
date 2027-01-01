-- =============================================================================
-- Ask OpalSwift for every studio (owner, 31 Dec 2026: studios have a setting to
-- ask about their own records; it must be there for every studio, new sign-ups
-- included).
--
--   * Feature 'platform:assistant.help' was profile_gate 'opt_in' (on only where
--     the platform owner added an override). It now has no gate, so every studio
--     gets it with its plan, like any other included feature.
--   * "Ask about your studio's records" stays off until the studio's admin turns
--     it on (tenants.assistant_studio_data, default false): nothing changes there.
--   * Overrides stay as they are: the studios already switched on keep it, and an
--     override set to off still switches it off for that studio.
--   * The spending caps in the assistant-chat function are unchanged (20 questions
--     per person a day, 100 a day for all studios together).
--
-- DATA MIGRATION: one feature_definitions row. No new tables, no new functions.
-- DEPENDENCIES: 20261124194500 (the feature row)
-- =============================================================================

SET lock_timeout = '10s';

UPDATE feature_definitions
SET profile_gate = NULL,
    description = 'Ask OpalSwift: AI answers from the help guides, read-only, for every studio'
WHERE key = 'platform:assistant.help';
