import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useTenant } from '@/hooks/useTenant';
import { studioPageUrl } from '@/lib/devStudioPicker';
import { queryKeys } from '@/lib/queryKeys';
import { supabase } from '@/lib/supabase';
import { bookingLinkPath } from '@shared/bookingLink';
import { formatCurrency } from '@shared/format';

interface MySetupCall {
  offering_id: string;
  subdomain: string;
  price_minor: number;
  currency: string;
  duration_mins: number;
  /** The studio has a founder place whose call is free, with this code. */
  free_code: string | null;
  email: string | null;
  /** No plan yet: what it pays comes off its first plan payment. */
  comes_off_plan: boolean;
}

async function fetchMySetupCall(): Promise<MySetupCall | null> {
  const { data, error } = await supabase.rpc('my_setup_call');
  if (error) throw error;
  return ((data as MySetupCall[] | null) ?? [])[0] ?? null;
}

/**
 * "Want to do it together?" at the end of the set-up steps (owner, 29 Dec 2026): OpalSwift's set-up
 * call, booked on HQ's ordinary booking page with the email (and a founder's free code) filled in.
 * Shown only while the call has free times and the studio hasn't had one; nothing while loading or
 * if it can't be read, since the steps don't depend on it.
 */
export function SetupCallCard() {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const { data: call } = useQuery({
    queryKey: queryKeys.mySetupCall(tenant?.id),
    enabled: !!tenant?.id,
    queryFn: fetchMySetupCall,
  });
  if (!call) return null;
  const minutes = call.duration_mins;
  const price = formatCurrency(call.price_minor, call.currency, i18n.language);
  const href = studioPageUrl(call.subdomain, bookingLinkPath(call.offering_id, { email: call.email ?? '', code: call.free_code ?? '' }));
  return (
    <div className="flex flex-col items-start gap-3 rounded-lg border-2 border-primary bg-[var(--tint-2)] p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">
          {call.free_code ? t('setup_guide.call_free_title', { minutes }) : t('setup_guide.call_title')}
        </h3>
        <p className="text-sm">
          {call.free_code
            ? t('setup_guide.call_free_body', { minutes })
            : `${t('setup_guide.call_body', { minutes })} ${t(call.comes_off_plan ? 'setup_guide.call_price_off' : 'setup_guide.call_price', { price })}`}
        </p>
      </div>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-md bg-primary px-5 text-sm font-medium text-on-primary hover:bg-primary-hover"
      >
        {t('setup_guide.call_pick')}
      </a>
    </div>
  );
}
