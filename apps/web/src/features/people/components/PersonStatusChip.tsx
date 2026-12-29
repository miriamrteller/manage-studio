import { useTranslation } from 'react-i18next';
import type { Person } from '@shared/schemas';

/** Active, inactive or withdrawn, beside the client's name and in their details. */
export function PersonStatusChip({ status }: { status: Person['status'] }) {
  const { t } = useTranslation();
  const active = status === 'active';
  return (
    <span
      className="rounded px-2 py-0.5 text-xs font-medium"
      style={{
        backgroundColor: active ? 'var(--color-success-light)' : 'var(--color-neutral-100)',
        color: active ? 'var(--color-success)' : 'var(--color-text-secondary)',
      }}
    >
      {t(`pages.people.status_${status}`)}
    </span>
  );
}
