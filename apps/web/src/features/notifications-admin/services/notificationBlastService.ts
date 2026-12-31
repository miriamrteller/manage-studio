import { supabase } from '@/lib/supabase';
import {
  functionInvokeErrorMessage,
  parseFunctionInvokeBody,
} from '@/lib/parseFunctionInvokeError';
import type { Tenant } from '@shared/schemas';
import { fetchAllPages } from '@/features/finance-admin/lib/pagedFetch';
import { pickAccountExclusion, type AccountExclusion } from '../lib/accountExclusion';
import type {
  BlastAccountSearchResult,
  BlastRecipientPreview,
  NotificationBlastFormValues,
} from '../lib/notificationBlastSchema';

export interface BlastSendResult {
  sent: number;
  failed: number;
  total: number;
  /** A copy went to the admin who sent it. */
  copySent?: boolean;
  errors?: string[];
}

/** The scope the server knows: one package or service goes as its 'class' scope, which takes any offering. */
export function serverBlastScope(scope: NotificationBlastFormValues['scope']): Exclude<NotificationBlastFormValues['scope'], 'offering'> {
  return scope === 'offering' ? 'class' : scope;
}

function blastRpcParams(
  values: Pick<
    NotificationBlastFormValues,
    'scope' | 'categoryId' | 'offeringId' | 'accountId'
  >,
) {
  return {
    p_scope: serverBlastScope(values.scope),
    p_category_id: values.scope === 'level' ? values.categoryId ?? null : null,
    p_offering_id: serverBlastScope(values.scope) === 'class' ? values.offeringId ?? null : null,
    p_account_id: values.scope === 'account' ? values.accountId ?? null : null,
    p_recipient_query: null,
  };
}

/**
 * Of these leads, the ones who agreed to news and offers, so the list on screen is who an
 * advertisement goes to. send-notification checks each one's latest answer again as it sends.
 */
export async function onlyLeadsWhoAgreed(rows: BlastRecipientPreview[]): Promise<BlastRecipientPreview[]> {
  if (rows.length === 0) return rows;
  const leads = await fetchAllPages(async (page, size) => {
    const { data, error, count } = await supabase
      .from('leads')
      .select('email', { count: 'exact' })
      .eq('marketing_consent', true)
      .not('email', 'is', null)
      .order('id')
      .range((page - 1) * size, page * size - 1);
    if (error) throw new Error(error.message);
    return { rows: data ?? [], totalCount: count ?? 0 };
  });
  const agreed = new Set(leads.map((l) => (l.email ?? '').trim().toLowerCase()));
  return rows.filter((row) => agreed.has(row.recipient_email.trim().toLowerCase()));
}

/**
 * Of these clients, the ones whose latest answer to news and offers by email is yes, so the list
 * and the numbers on screen are who send-notification sends an advertisement to (it filters with
 * the same answers). A row with no client record can't have agreed, so it isn't sent to.
 */
export async function onlyPeopleWhoAgreed(rows: BlastRecipientPreview[]): Promise<BlastRecipientPreview[]> {
  const ids = rows.flatMap((row) => (row.person_id ? [row.person_id] : []));
  if (ids.length === 0) return [];
  const { data, error } = await supabase.rpc('preview_marketing_optins', { p_person_ids: ids });
  if (error) throw new Error(error.message);
  const agreed = new Set((data ?? []) as string[]);
  return rows.filter((row) => row.person_id !== null && agreed.has(row.person_id));
}

export async function previewRecipients(
  values: Pick<NotificationBlastFormValues, 'scope' | 'categoryId' | 'offeringId' | 'accountId'> &
    Partial<Pick<NotificationBlastFormValues, 'purpose'>>,
): Promise<BlastRecipientPreview[]> {
  const { data, error } = await supabase.rpc(
    'preview_notification_blast_recipients',
    blastRpcParams(values),
  );

  if (error) {
    throw new Error(error.message);
  }

  const rows = (data ?? []) as BlastRecipientPreview[];
  if (values.purpose !== 'marketing') return rows;
  return values.scope === 'leads' ? onlyLeadsWhoAgreed(rows) : onlyPeopleWhoAgreed(rows);
}

export async function sendBlast(
  tenant: Tenant,
  values: NotificationBlastFormValues,
  selectedRecipientEmails: string[],
): Promise<BlastSendResult> {
  const { data, error } = await supabase.functions.invoke('send-notification', {
    body: {
      mode: 'admin_blast',
      tenantId: tenant.id,
      scope: serverBlastScope(values.scope),
      categoryId: values.scope === 'level' ? values.categoryId : undefined,
      offeringId: serverBlastScope(values.scope) === 'class' ? values.offeringId : undefined,
      accountId: values.scope === 'account' ? values.accountId : undefined,
      selectedRecipientEmails,
      subject: values.subject,
      body: values.body,
      purpose: values.purpose ?? 'service',
    },
  });

  const responseBody = await parseFunctionInvokeBody(data, error);

  if (error || responseBody?.error) {
    throw new Error(
      functionInvokeErrorMessage(error, responseBody, 'Failed to send notification blast'),
    );
  }

  if (!responseBody || typeof responseBody.sent !== 'number') {
    throw new Error('Unexpected response from send-notification');
  }

  return {
    sent: responseBody.sent,
    failed: typeof responseBody.failed === 'number' ? responseBody.failed : 0,
    total: typeof responseBody.total === 'number' ? responseBody.total : responseBody.sent,
    copySent: responseBody.copySent === true,
    ...(Array.isArray(responseBody.errors)
      ? {
          errors: responseBody.errors.filter(
            (entry): entry is string => typeof entry === 'string',
          ),
        }
      : {}),
  };
}

/**
 * One account of this studio by id, labelled like a search result (for the
 * `?account=` preset). Reads with the admin's own session (RLS: their studio
 * only). Null when it doesn't exist or can't be read; never throws.
 */
export async function fetchBlastAccount(accountId: string): Promise<BlastAccountSearchResult | null> {
  try {
    const { data: account } = await supabase
      .from('accounts')
      .select('id, name, person_id')
      .eq('id', accountId)
      .maybeSingle();
    if (!account?.id) return null;
    const { data: contact } = account.person_id
      ? await supabase.from('people').select('name, email').eq('id', account.person_id).maybeSingle()
      : { data: null };
    return {
      account_id: account.id,
      account_name: account.name ?? null,
      contact_name: contact?.name ?? null,
      contact_email: contact?.email ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * For a hand-picked account: the reason its contact would not get this email, or null
 * when nothing excludes them (or the reason cannot be found). Reads with the admin's own
 * session, so only their studio's data is visible. Never throws: the preview just falls
 * back to its generic message.
 */
export async function explainAccountExclusion(
  accountId: string,
  purpose: 'service' | 'marketing',
): Promise<AccountExclusion | null> {
  try {
    const { data: account } = await supabase
      .from('accounts')
      .select('person_id')
      .eq('id', accountId)
      .maybeSingle();
    const personId = account?.person_id;
    if (!personId) return null;

    const [{ data: person }, { data: prefs }, { data: consent }] = await Promise.all([
      supabase.from('people').select('email').eq('id', personId).maybeSingle(),
      supabase
        .from('contact_preferences')
        .select('email_opted_in, notify_announcements')
        .eq('person_id', personId)
        .is('account_member_id', null)
        .maybeSingle(),
      purpose === 'marketing'
        ? supabase
            .from('consent_records')
            .select('granted')
            .eq('person_id', personId)
            .eq('kind', 'marketing_email')
            .order('created_at', { ascending: false })
            .limit(1)
        : Promise.resolve({ data: null }),
    ]);

    return pickAccountExclusion({
      email: person?.email,
      emailOptedIn: prefs?.email_opted_in,
      notifyAnnouncements: prefs?.notify_announcements,
      purpose,
      marketingGranted: Boolean(consent?.[0]?.granted),
    });
  } catch {
    return null;
  }
}
