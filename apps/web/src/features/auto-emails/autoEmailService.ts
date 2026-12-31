import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import {
  AUTO_EMAIL_EVENT_RULES,
  parseAutoEmailRule,
  autoEmailGiftAllowed,
  type AutoEmailDirection,
  type AutoEmailGift,
  type AutoEmailEvent,
  type AutoEmailKind,
  type AutoEmailModes,
  type AutoEmailRule,
  type AutoEmailStarterId,
  type AutoEmailWords,
} from '@shared/index';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';

/**
 * The studio's own automatic emails (owner, 22 Dec 2026), saved in auto_emails and sent each
 * morning by run-auto-emails. Rules: packages/shared/src/autoEmails.ts.
 */
export const AUTO_EMAILS_QUERY_KEY = 'auto-emails';

/** What the Add / Edit window saves. */
export interface AutoEmailDraft {
  name: string;
  event: AutoEmailEvent;
  direction: AutoEmailDirection;
  days: number;
  offering_id: string | null;
  kind: AutoEmailKind;
  words: AutoEmailWords;
  /** A gift (news and offers only); null for none. */
  gift?: AutoEmailGift | null;
}

const COLUMNS = 'id, name, event, direction, days, offering_id, kind, words, enabled, enabled_since, starter, gift, created_at';

export function useAutoEmails() {
  const tenant = useTenant();
  return useQuery({
    queryKey: [AUTO_EMAILS_QUERY_KEY, tenant?.id],
    enabled: Boolean(tenant?.id),
    queryFn: async (): Promise<AutoEmailRule[]> => {
      const { data, error } = await supabase
        .from('auto_emails')
        .select(COLUMNS)
        .eq('tenant_id', tenant!.id)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return (data ?? []).map(parseAutoEmailRule).filter((r): r is AutoEmailRule => r !== null);
    },
  });
}

/** Add, change, switch on or off, and delete. Each refreshes the list. */
export function useAutoEmailMutations() {
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: [AUTO_EMAILS_QUERY_KEY] });
  const row = (d: AutoEmailDraft) => ({
    name: d.name.trim().slice(0, 80),
    event: d.event,
    direction: d.direction,
    days: d.direction === 'on' ? 0 : d.days,
    offering_id: AUTO_EMAIL_EVENT_RULES[d.event].narrows ? d.offering_id : null,
    kind: d.kind,
    words: d.words as never,
    gift: (autoEmailGiftAllowed(d.kind) ? (d.gift ?? null) : null) as never,
    updated_at: new Date().toISOString(),
  });

  const save = useMutation({
    mutationFn: async ({
      id,
      draft,
      starter = null,
      enabled = true,
    }: {
      id: string | null;
      draft: AutoEmailDraft;
      /** Saving a ready-made email (READY_MADE_AUTO_EMAILS) for the first time. */
      starter?: AutoEmailStarterId | null;
      /** A ready-made email stays off until the studio switches it on. */
      enabled?: boolean;
    }) => {
      if (!tenant?.id) throw new Error('No studio');
      if (id) {
        const { error } = await supabase.from('auto_emails').update(row(draft)).eq('id', id).eq('tenant_id', tenant.id);
        if (error) throw error;
        return;
      }
      const { data: auth } = await supabase.auth.getUser();
      const { error } = await supabase
        .from('auto_emails')
        .insert({ ...row(draft), tenant_id: tenant.id, enabled, starter, created_by: auth.user?.id ?? null });
      if (error) throw error;
    },
    onSuccess: refresh,
  });

  const setEnabled = useMutation({
    mutationFn: async ({ id, enabled }: { id: string; enabled: boolean }) => {
      const now = () => new Date().toISOString();
      if (!tenant?.id) throw new Error('No studio');
      const { error } = await supabase
        .from('auto_emails')
        // Switched back on: it starts from today and never catches up on the days it was off.
        .update(enabled ? { enabled, enabled_since: now(), updated_at: now() } : { enabled, updated_at: now() })
        .eq('id', id)
        .eq('tenant_id', tenant.id);
      if (error) throw error;
    },
    onSuccess: refresh,
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      if (!tenant?.id) throw new Error('No studio');
      const { error } = await supabase.from('auto_emails').delete().eq('id', id).eq('tenant_id', tenant.id);
      if (error) throw error;
    },
    onSuccess: refresh,
  });

  return { save, setEnabled, remove };
}

/** The studio's classes, services and packages, for "For". */
export interface OfferingChoice {
  id: string;
  name: string;
  isClass: boolean;
  /** Cancelled: offered only where it is already chosen, marked as cancelled. */
  cancelled: boolean;
}

/**
 * Whether any client of the studio has a birthday saved, for the note in the Add window when
 * the email follows birthdays. Only asked while it is needed.
 */
export function useHasBirthdays(enabled: boolean) {
  const tenant = useTenant();
  return useQuery({
    queryKey: [AUTO_EMAILS_QUERY_KEY, 'has-birthdays', tenant?.id],
    enabled: enabled && Boolean(tenant?.id),
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase
        .from('people')
        .select('id')
        .eq('tenant_id', tenant!.id)
        .not('date_of_birth', 'is', null)
        .limit(1);
      if (error) throw error;
      return (data ?? []).length > 0;
    },
  });
}

export function useOfferingChoices() {
  const tenant = useTenant();
  return useQuery({
    queryKey: [AUTO_EMAILS_QUERY_KEY, 'offerings', tenant?.id],
    enabled: Boolean(tenant?.id),
    queryFn: async (): Promise<OfferingChoice[]> => {
      const { data, error } = await supabase
        .from('offerings')
        .select('id, name, offering_type, status')
        .eq('tenant_id', tenant!.id)
        .in('offering_type', ['class', 'appointment'])
        .order('name', { ascending: true });
      if (error) throw error;
      return ((data ?? []) as Array<{ id: string; name: string | null; offering_type: string; status: string | null }>).map(
        (o) => ({
          id: o.id,
          name: o.name ?? '',
          isClass: o.offering_type === 'class',
          cancelled: o.status === 'cancelled',
        }),
      );
    },
  });
}

/** The choices to offer: none cancelled, except the one already chosen (`keepId`), so it still shows. */
export function choosableOfferings(all: readonly OfferingChoice[], keepId?: string | null): OfferingChoice[] {
  return all.filter((o) => !o.cancelled || o.id === keepId);
}

/**
 * Which offerings fit an event: classes for class events, services and packages for bookings.
 * Cancelled ones are left out, except the one already chosen (`keepId`).
 */
export function offeringsForEvent(
  event: AutoEmailEvent,
  all: readonly OfferingChoice[],
  keepId?: string | null,
): OfferingChoice[] {
  const open = choosableOfferings(all, keepId);
  if (event === 'booking') return open.filter((o) => !o.isClass);
  if (event === 'last_visit') return open;
  return open.filter((o) => o.isClass);
}

/** The i18n key of an event's words, by what the studio does (appointments, projects, classes). */
export function eventKey(event: AutoEmailEvent, modes: AutoEmailModes): string {
  if (event === 'booking' || event === 'first_booking' || event === 'anniversary') {
    const k = `${modes.appointments ? 'a' : ''}${modes.projects ? 'p' : ''}` || 'a';
    return `auto_emails.event.${event}_${k}`;
  }
  if (event === 'last_visit') {
    const k = `${modes.classes ? 'c' : ''}${modes.appointments ? 'a' : ''}${modes.projects ? 'p' : ''}` || 'c';
    return `auto_emails.event.last_visit_${k}`;
  }
  if (event === 'birthday' && !modes.classes) return 'auto_emails.event.birthday_general';
  return `auto_emails.event.${event}`;
}

/** Birthday emails for studios without classes (owner, 29 Dec 2026); class studios always had them. */
export const BIRTHDAY_EVERY_STUDIO_RELEASE = 'birthday_every_studio';

/** A gift (discount code or offer) in news-and-offers emails (owner, 29 Dec 2026). */
export const EMAIL_GIFTS_RELEASE = 'email_gifts';

export type TestResult = { ok: true; to: string } | { ok: false; reason: 'daily_limit' | 'failed' };

/** "Send a test to me": the email as clients get it, to the signed-in admin only. */
export async function sendAutoEmailTest(input: {
  words: AutoEmailWords;
  kind: AutoEmailKind;
  offering_id: string | null;
  gift?: AutoEmailGift | null;
  event?: AutoEmailEvent;
}): Promise<TestResult> {
  try {
    const { data, error } = await supabase.functions.invoke('send-auto-email-test', { body: input });
    const body = await parseFunctionInvokeBody(data, error);
    if (!error && body && typeof body.to === 'string') return { ok: true, to: body.to };
    return { ok: false, reason: body?.error === 'daily_limit' ? 'daily_limit' : 'failed' };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}
