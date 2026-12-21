-- DEV ONLY (run by the dev-task workflow on the dev project, never on prod).
--
-- Owner rule (15 Dec 2026): nothing is held back on dev. The dev website already shows every
-- new feature early in the browser; this does the same for the server side (studio ideas get
-- a plan on dev today, not on the 1st), by turning "Get new features early" on for every
-- dev studio.
--
-- Idempotent: safe to re-run (a new file is needed to run it again).
UPDATE tenants SET early_features = true WHERE early_features IS DISTINCT FROM true;
