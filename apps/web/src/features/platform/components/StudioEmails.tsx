import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { PhoneList } from '@/components/shared/table';
import { fetchStudioEmails, type StudioEmailsData } from '@/features/platform/services/studioEmailService';
import { queryKeys } from '@/lib/queryKeys';
import { formatDate } from '@shared/format';
import { languageInfo, languageOf } from '@shared/i18n/languages';
import { studioDate } from '@shared/studioTime';
import { OPEN_STUDIOS_DAYS, STUDIO_TIPS, studioEmailState, type StudioTip } from '@shared/studioTips';
import { SavedEmails } from './SavedEmails';
import { StudioEmailRow } from './StudioEmailRow';

/** What every studio already open gets. Card payments goes once a studio pays for a plan, so it isn't one of them. */
const OPEN_STUDIOS_TIPS = STUDIO_TIPS.filter((tip) => tip !== 'card_payments');
const atNoon = (day: string) => `${day}T12:00:00Z`;

/**
 * Platform → Emails to studios (owner, 29 Dec 2026): the short how-to emails OpalSwift sends each
 * studio after it joins, when each goes, and which studio got what. The job that sends them asks
 * the same rule (studioEmailState), so what this page says is what happens.
 */
export function StudioEmails() {
  const { t, i18n } = useTranslation();
  const emails = useQuery({ queryKey: queryKeys.platformStudioEmails(), queryFn: fetchStudioEmails });
  const lastOpenDay = OPEN_STUDIOS_TIPS.map((tip) => OPEN_STUDIOS_DAYS[tip]).sort().reverse()[0];
  const openList = [...OPEN_STUDIOS_TIPS]
    .sort((a, b) => OPEN_STUDIOS_DAYS[a].localeCompare(OPEN_STUDIOS_DAYS[b]))
    .map((tip) =>
      t('platform_emails.open_item', {
        email: t(`platform_emails.tip.${tip}`),
        day: formatDate(atNoon(OPEN_STUDIOS_DAYS[tip]), i18n.language, { weekday: 'long', year: undefined }),
      }),
    )
    .join(', ');
  const head = 'px-2 py-2 text-start font-semibold';
  return (
    <div className="space-y-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">{t('platform_emails.title')}</h1>
        <p className="text-muted-foreground">{t('platform_emails.intro')}</p>
      </header>
      {emails.isLoading && <p role="status">{t('common.loading')}</p>}
      {emails.isError && (
        <div role="alert" className="space-y-2">
          <p className="text-destructive">{t('platform_emails.load_failed')}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void emails.refetch()}>{t('common.try_again')}</Button>
        </div>
      )}
      {emails.data && (
        <>
          <PhoneList className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">{t('platform_emails.title')}</caption>
              <thead>
                <tr className="border-b">
                  <th scope="col" className={head}>{t('platform_emails.col_email')}</th>
                  <th scope="col" className={head}>{t('platform_emails.col_when')}</th>
                  <th scope="col" className={head}>{t('platform_emails.col_skipped')}</th>
                  <th scope="col" className={head} data-phone="actions"><span className="sr-only">{t('platform_emails.see')}</span></th>
                  <th scope="col" className={head}>{t('platform_emails.col_on')}</th>
                </tr>
              </thead>
              <tbody>
                {STUDIO_TIPS.map((tip) => <StudioEmailRow key={tip} tip={tip} setting={emails.data.settings[tip]} />)}
              </tbody>
            </table>
          </PhoneList>
          <p className="text-sm text-muted-foreground">{t('platform_emails.answer_note')}</p>
          {studioDate() <= lastOpenDay && <section className="space-y-1 rounded-lg border border-border p-4" aria-labelledby="open-studios-title">
            <h2 id="open-studios-title" className="font-semibold">{t('platform_emails.open_title')}</h2>
            <p className="text-sm text-muted-foreground">{t('platform_emails.open_body', { list: openList })}</p>
          </section>}
          <WhoGetsWhat data={emails.data} />
          <SavedEmails />
        </>
      )}
    </div>
  );
}

/** Each studio, the address and language its emails go in, and where it stands with each. */
function WhoGetsWhat({ data }: { data: StudioEmailsData }) {
  const { t, i18n } = useTranslation();
  const now = new Date();
  const head = 'px-2 py-2 text-start font-semibold';
  const stand = (tip: StudioTip, studio: StudioEmailsData['studios'][number]) => {
    const s = studioEmailState(tip, data.settings[tip], studio, now);
    return t(`platform_emails.state.${s.state}`, {
      day: 'day' in s ? formatDate(atNoon(s.day), i18n.language, { weekday: 'short', year: undefined }) : '',
    });
  };
  return (
    <section className="space-y-2" aria-labelledby="who-gets-what">
      <h2 id="who-gets-what" className="text-lg font-semibold">{t('platform_emails.who_title')}</h2>
      {data.studios.length === 0 ? (
        <p className="text-sm">{t('platform_emails.no_studios')}</p>
      ) : (
        <PhoneList className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b">
                <th scope="col" className={head}>{t('platform_emails.col_studio')}</th>
                <th scope="col" className={head}>{t('platform_emails.col_to')}</th>
                <th scope="col" className={head}>{t('platform_emails.col_language')}</th>
                {STUDIO_TIPS.map((tip) => <th key={tip} scope="col" className={head}>{t(`platform_emails.tip.${tip}`)}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.studios.map((studio) => {
                const language = languageInfo(languageOf(studio.language, 'he'));
                return (
                  <tr key={studio.tenant_id} className="border-b align-top">
                    <th scope="row" className="px-2 py-2 text-start font-normal"><bdi>{studio.name}</bdi></th>
                    <td className="px-2 py-2"><bdi>{studio.admin_email}</bdi></td>
                    <td className="px-2 py-2"><span lang={language.code}>{language.nativeName}</span></td>
                    {STUDIO_TIPS.map((tip) => <td key={tip} className="px-2 py-2">{stand(tip, studio)}</td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </PhoneList>
      )}
    </section>
  );
}
