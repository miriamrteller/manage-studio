-- "How to pay" in one place (easy to find, step 6; owner rule 24 Dec 2026: one record,
-- shown wherever it belongs).
--
-- A studio can describe paying directly twice: its ways to pay (tenant_pay_ways) and its
-- older free text (tenants.offline_payment_instructions). Clients could read both. The
-- studio now picks once, from a polite card in Settings:
--   'ways' = show just the ways to pay (its words are kept, so it can bring them back),
--   'both' = keep both (Settings stops asking),
--   NULL   = not asked yet: both still show, nothing changes.
-- Every place a client reads how to pay applies the one rule in
-- packages/shared/src/payText.ts.
--
-- ADDITIVE: one nullable column; no data changes. Studio admins already update their own
-- tenants row (Payment settings), so no new policy or function is needed. Reading it needs
-- the column grant (tenants columns are granted one by one).

ALTER TABLE tenants
  ADD COLUMN IF NOT EXISTS offline_instructions_choice TEXT
    CHECK (offline_instructions_choice IN ('ways', 'both'));

COMMENT ON COLUMN tenants.offline_instructions_choice IS
  'Which "how to pay" text clients see when a studio wrote both: ways (just tenant_pay_ways), both, or NULL (not asked yet, both show). Rule: packages/shared/src/payText.ts.';

GRANT SELECT (offline_instructions_choice) ON TABLE public.tenants TO authenticated;
