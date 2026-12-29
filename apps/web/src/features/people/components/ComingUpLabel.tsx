import { useTranslation } from 'react-i18next';

/** "Upcoming" over the next project or booking, "Latest" over a past one; nothing while it has no date. */
export function ComingUpLabel({ ahead, dated }: { ahead: boolean; dated: boolean }) {
  const { t } = useTranslation();
  if (!dated) return null;
  return (
    <p className={`text-xs font-semibold ${ahead ? 'text-primary' : 'text-gray-500'}`}>
      {t(ahead ? 'pages.people.upcoming' : 'pages.people.latest')}
    </p>
  );
}
