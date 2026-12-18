import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatCurrency } from '@shared/format';
import { useWorkModes } from '@/hooks/useWorkModes';
import { useStudioWeekGlance } from '../hooks/useStudioWeekGlance';
import { studioWeekTiles, type StudioWeekTile } from '../lib/studioWeekTiles';
import { localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';

/**
 * Home "Your studio this week" (owner, 17 Dec 2026): a few figures for what this studio
 * uses, each against last week, from the daily read. Each tile opens its page.
 * Informational only: if the figures can't load, the section is simply left out.
 */
export function StudioThisWeek() {
  const { t, i18n } = useTranslation();
  const modes = useWorkModes();
  const { data, isLoading, isError } = useStudioWeekGlance();
  const locale = localeFor(i18n.language);

  if (isError) return null;

  return (
    <section aria-labelledby="this-week-heading" className="space-y-3">
      <h2 id="this-week-heading" className="text-xl font-bold text-primary">
        {t('pages.admin.this_week.title')}
      </h2>
      {isLoading || !data ? (
        <p role="status" className="text-gray-600">
          {t('common.loading')}
        </p>
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {studioWeekTiles(data, modes).map((tile) => (
              <li key={tile.key}>
                <Tile tile={tile} currency={data.today.currency} locale={locale} />
              </li>
            ))}
          </ul>
          <p className="text-xs text-gray-500">
            {t('pages.admin.this_week.updated', {
              time: new Intl.DateTimeFormat(locale, {
                timeZone: STUDIO_TIME_ZONE,
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
                hourCycle: 'h23',
              }).format(new Date(data.computed_at)),
            })}
          </p>
        </>
      )}
    </section>
  );
}

function Tile({ tile, currency, locale }: { tile: StudioWeekTile; currency: string; locale: string }) {
  const { t } = useTranslation();
  const money = (minor: number) => formatCurrency(minor, currency, locale);
  const note = noteText(tile, t, money);
  const diff = tile.note.kind === 'change' || tile.note.kind === 'last_week' ? tile.note.diff : 0;
  const tone = diff > 0 ? 'text-emerald-700' : diff < 0 ? 'text-amber-700' : 'text-gray-500';

  return (
    <Link
      to={tile.to}
      className="card flex h-full flex-col gap-1 p-4 transition-shadow hover:shadow-md focus-visible:shadow-md"
    >
      <span className="text-sm text-gray-600">{t(`pages.admin.this_week.${tile.key}`)}</span>
      <span className="text-2xl font-bold text-gray-900">
        {tile.money ? money(tile.value) : tile.value.toLocaleString(locale)}
      </span>
      {note && (
        <span className={`text-xs ${tone}`}>
          {diff !== 0 && <span aria-hidden="true">{diff > 0 ? '▲ ' : '▼ '}</span>}
          {note}
        </span>
      )}
    </Link>
  );
}

function noteText(
  tile: StudioWeekTile,
  t: (key: string, o?: Record<string, unknown>) => string,
  money: (minor: number) => string,
): string | null {
  const n = tile.note;
  switch (n.kind) {
    case 'change':
      if (n.diff === 0) return t('pages.admin.this_week.same_as_last_week');
      return t(n.diff > 0 ? 'pages.admin.this_week.more_than_last_week' : 'pages.admin.this_week.fewer_than_last_week', {
        count: Math.abs(n.diff),
      });
    case 'last_week':
      return t('pages.admin.this_week.last_week', { count: n.count });
    case 'this_month':
      return t('pages.admin.this_week.this_month');
    case 'last_month':
      return t('pages.admin.this_week.last_month', { amount: money(n.amountMinor) });
    default:
      return tile.key === 'new_leads' || tile.key === 'new_enrolments' ? t('pages.admin.this_week.this_week') : null;
  }
}
