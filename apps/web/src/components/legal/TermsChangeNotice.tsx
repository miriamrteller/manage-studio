import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Alert } from '@/components/ui/alert';
import { useTenant } from '@/hooks/useTenant';
import { platformTermsForStudio } from '@/legal/acceptance';
import { localStore } from '@/lib/browserStorage';
import { isDevSite } from '@/lib/devStudioPicker';
import { queryKeys } from '@/lib/queryKeys';
import { formatCalendarDay, localeFor } from '@shared/format';

/**
 * Terms §11's 30 days' notice (coordinator, 26 Dec 2026): a studio that already existed when
 * an important change to the terms took effect is told here, and asked to accept it only from
 * the change's `existingStudiosFrom` day. Information only: it can be closed and blocks nothing.
 * Never on the dev website, where the terms always count as accepted.
 */
const DISMISS_KEY = 'terms-change-notice-dismissed';

export function TermsChangeNotice({ devSite = isDevSite() }: { devSite?: boolean }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const [dismissed, setDismissed] = useState(() => localStore.getItem(DISMISS_KEY));
  const terms = useQuery({
    queryKey: queryKeys.platformTermsNotice(tenant?.id),
    enabled: !devSite && !!tenant?.id,
    staleTime: 30 * 60 * 1000,
    retry: false,
    queryFn: () => platformTermsForStudio(tenant!.id),
  });
  const from = terms.data?.notice?.from;
  if (!from || dismissed === from) return null;
  const date = formatCalendarDay(from, localeFor(i18n.language), { year: undefined });

  return (
    <Alert
      variant="info"
      role="note"
      className="mb-4"
      dismissLabel={t('terms_change_notice.dismiss')}
      onDismiss={() => {
        localStore.setItem(DISMISS_KEY, from);
        setDismissed(from);
      }}
    >
      <p className="text-sm font-semibold">{t('terms_change_notice.title', { date })}</p>
      <p className="text-sm">
        {t('terms_change_notice.body', { date })}{' '}
        <Link to="/legal/platform-terms" target="_blank" rel="noopener noreferrer" className="font-medium underline">
          {t('terms_change_notice.read')}
        </Link>
      </p>
    </Alert>
  );
}
