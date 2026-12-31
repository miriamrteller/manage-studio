import { supabase } from '@/lib/supabase';
import type { DeletionHold, DeletionReason } from '@shared/studioDeletion';

/** Platform → Billing, "Due to be deleted" (owner, 31 Dec 2026): read from platform_studio_deletions. */
export interface DeletionStudio {
  tenant_id: string;
  name: string;
  stopped_at: string | null;
  reason: DeletionReason | null;
  paid_before: boolean;
  hold: DeletionHold | null;
  closed_at: string | null;
  sent: Record<string, { at?: string; delivered?: boolean } | undefined>;
  files: Array<{ id: string; kind: 'warning' | 'closing'; delivered: boolean | null; copy_checked: boolean }>;
}

export interface DeletionOverview {
  switched_on: boolean;
  /** When a real copy was opened with the backup key; null: nothing is emailed, closed or deleted yet. */
  copy_opened_at: string | null;
  studios: DeletionStudio[];
  kept: Array<{ tenant_id: string; name: string }>;
  deleted: Array<{ subdomain: string; reason: DeletionReason; deleted_at: string }>;
}

export async function fetchStudioDeletions(): Promise<DeletionOverview> {
  const { data, error } = await supabase.rpc('platform_studio_deletions');
  if (error) throw error;
  // Never shown as an empty list when the answer is missing.
  if (!data || typeof data !== 'object' || !Array.isArray((data as DeletionOverview).studios)) {
    throw new Error('The list of studios due to be deleted could not be read.');
  }
  return data as DeletionOverview;
}

export async function setStudioDeletionKeep(tenantId: string, keep: boolean): Promise<void> {
  const { error } = await supabase.rpc('platform_set_studio_deletion_keep', { p_tenant_id: tenantId, p_keep: keep });
  if (error) throw error;
}

export async function setStudioDeletionOn(on: boolean): Promise<void> {
  const { error } = await supabase.rpc('platform_set_studio_deletion', { p_on: on });
  if (error) throw error;
}

export async function retryStudioDeletion(tenantId: string): Promise<void> {
  const { error } = await supabase.rpc('platform_retry_studio_deletion', { p_tenant_id: tenantId });
  if (error) throw error;
}

/** The platform owner opened a real encrypted copy with the backup key: deleting can start. */
export async function studioCopyOpened(): Promise<void> {
  const { error } = await supabase.rpc('platform_studio_copy_opened');
  if (error) throw error;
}

/** The backup key was replaced: every studio is held again until a copy made with the new key was opened. */
export async function studioCopyTestAgain(): Promise<void> {
  const { error } = await supabase.rpc('platform_studio_copy_test_again');
  if (error) throw error;
}

/** The platform owner checked in Takbull that nothing was paid: a payment with no answer stops holding the studio. */
export async function studioNothingPaid(tenantId: string): Promise<void> {
  const { error } = await supabase.rpc('platform_studio_nothing_paid', { p_tenant_id: tenantId });
  if (error) throw error;
}

/** A 5-minute link to a studio's encrypted copy (HQ opens it with the backup key). Logged. */
export async function studioCopyLink(filesId: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke('run-platform-billing', { body: { action: 'studio_copy_link', files_id: filesId } });
  if (error || typeof data?.url !== 'string') throw error ?? new Error('no link');
  return data.url;
}
