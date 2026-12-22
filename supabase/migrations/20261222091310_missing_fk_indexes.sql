-- Indexes for the nine foreign keys that had none (Supabase performance advisor,
-- "unindexed foreign keys"). Without them, a lookup or delete through the link
-- reads the whole table.
CREATE INDEX IF NOT EXISTS idx_attendance_marked_by ON public.attendance (marked_by);
CREATE INDEX IF NOT EXISTS idx_client_sign_in_links_tenant_id ON public.client_sign_in_links (tenant_id);
CREATE INDEX IF NOT EXISTS idx_expense_categories_catalog_key ON public.expense_categories (catalog_key);
CREATE INDEX IF NOT EXISTS idx_job_photo_order_items_product_id ON public.job_photo_order_items (product_id);
CREATE INDEX IF NOT EXISTS idx_lead_trials_offering_id ON public.lead_trials (offering_id);
CREATE INDEX IF NOT EXISTS idx_photo_shop_links_created_by ON public.photo_shop_links (created_by);
CREATE INDEX IF NOT EXISTS idx_photo_shop_links_tenant_id ON public.photo_shop_links (tenant_id);
CREATE INDEX IF NOT EXISTS idx_studio_feedback_sent_by ON public.studio_feedback (sent_by);
CREATE INDEX IF NOT EXISTS idx_tenant_term_pricing_trial_offering_id ON public.tenant_term_pricing (trial_offering_id);
