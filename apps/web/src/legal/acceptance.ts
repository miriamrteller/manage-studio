import { supabase } from '@/lib/supabase';
import type { Language } from '@shared/i18n/languages';
import { currentPlatformTermsVersion, platformTermsFor } from '@shared/legal/platform-terms-changes';
import { studioDate } from '@shared/studioTime';

export type AcceptedDocument = 'platform_terms' | 'dpa' | 'opalswift_privacy' | 'enrolment_terms' | 'studio_privacy';

/**
 * Version of the OpalSwift platform terms + DPA that studio admins accept:
 * the latest important change (owner, 26 Dec 2026). Editing the words does
 * not ask again; only adding an entry to PLATFORM_TERMS_IMPORTANT_CHANGES does.
 * (Bug 26 Dec 2026: it was a hash of the whole files, so every edit, even to
 * a hidden lawyer note, asked every studio again.)
 */
export async function platformTermsVersion(): Promise<string> {
  return currentPlatformTermsVersion();
}

/** The day the studio was created (yyyy-mm-dd), or null when it can't be read. */
async function studioCreatedOn(tenantId: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.from('tenants').select('created_at').eq('id', tenantId).maybeSingle();
    const at = (data as { created_at?: string } | null)?.created_at;
    return error || !at ? null : studioDate(new Date(at));
  } catch {
    return null;
  }
}

/**
 * What this studio's terms need today: the version to accept, and the day a change already
 * announced will be asked for (terms §11's 30 days' notice for studios that already exist).
 */
export async function platformTermsForStudio(tenantId: string): Promise<ReturnType<typeof platformTermsFor>> {
  return platformTermsFor(await studioCreatedOn(tenantId), studioDate(new Date()));
}

/**
 * Has someone at the studio accepted the terms + DPA it needs today? Returns the
 * version to record when they accept now.
 */
export async function currentPlatformTermsAcceptance(
  tenantId: string,
): Promise<{ version: string; accepted: boolean }> {
  const { version, versionsThatCount } = await platformTermsForStudio(tenantId);
  for (const v of versionsThatCount) {
    if (await hasAcceptedPlatformTerms(tenantId, v)) return { version, accepted: true };
  }
  return { version, accepted: false };
}

export async function recordLegalAcceptance(input: {
  tenantId: string;
  documents: AcceptedDocument[];
  version: string;
  language: Language;
  engagementId?: string | null;
  role?: 'self' | 'guardian' | 'tenant_admin';
}): Promise<void> {
  const { error } = await supabase.rpc('record_legal_acceptance', {
    p_tenant_id: input.tenantId,
    p_documents: input.documents,
    p_version: input.version,
    p_language: input.language,
    p_engagement_id: input.engagementId ?? null,
    p_role: input.role ?? 'self',
  });
  if (error) throw error;
}

export async function hasAcceptedPlatformTerms(tenantId: string, version: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('get_platform_terms_acceptance', {
    p_tenant_id: tenantId,
    p_version: version,
  });
  if (error) throw error;
  // Only an explicit false blocks: the function always returns a boolean, and
  // anything else (an older backend, a test double) must not lock admins out.
  return data !== false;
}
