-- Dev only (28 Dec 2026). Migration 20261228001624 (PR #1126) went into dev's history, then its
-- file was replaced by 20261228004917 (PR #1127) because it was out of order for live. Live never
-- had it. deploy-dev now stops with "Remote migration versions not found in local migrations
-- directory". This forgets that one version on dev, like `supabase migration repair --status
-- reverted 20261228001624`. Its SQL is in 20261228004917 (CREATE OR REPLACE), which the next
-- deploy-dev applies.
DELETE FROM supabase_migrations.schema_migrations WHERE version = '20261228001624';
