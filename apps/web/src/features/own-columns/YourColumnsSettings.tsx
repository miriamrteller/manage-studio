import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { OWN_LABEL_MAX } from '@shared/ownColumns';
import { OwnColumnsService, type OwnColumn } from './ownColumnsService';

type Pending =
  | { kind: 'rename'; id: string; name: string }
  | { kind: 'join'; id: string; into: string }
  | { kind: 'delete'; id: string };

/** A rename to a name the studio already has: Postgres unique violation. */
function nameTaken(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505';
}

/**
 * Settings > Your columns (owner, 24 Dec 2026): the columns kept from the studio's sheets. Rename,
 * hide, join two into one, delete, and choose whether teachers see one. Private-sounding columns
 * start private (admins only). Clients never see them.
 */
export function YourColumnsSettings() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const id = useId();
  const [pending, setPending] = useState<Pending | null>(null);

  const columnsQuery = useQuery({
    queryKey: queryKeys.ownColumns(tenant?.id),
    queryFn: () => OwnColumnsService.list(),
    enabled: !!tenant?.id,
  });

  const run = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.ownColumns() });
      await queryClient.invalidateQueries({ queryKey: queryKeys.ownValues() });
    },
  });

  /** For what is asked in the open box: it closes once done. A tick on the same row leaves it open. */
  const finish = (fn: () => Promise<unknown>) => run.mutate(fn, { onSuccess: () => setPending(null) });

  const columns = columnsQuery.data ?? [];
  const nameOf = (columnId: string) => columns.find((c) => c.id === columnId)?.name ?? '';

  const row = (c: OwnColumn) => {
    const mine = pending && pending.id === c.id ? pending : null;
    return (
      <li key={c.id} className="space-y-2 rounded border border-gray-200 p-3">
        {mine?.kind === 'rename' ? (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (mine.name.trim()) finish(() => OwnColumnsService.update(c.id, { name: mine.name }));
            }}
          >
            <Input
              dir="auto"
              className="max-w-xs"
              aria-label={t('own_columns.rename_label', { name: c.name })}
              value={mine.name}
              maxLength={OWN_LABEL_MAX}
              onChange={(e) => setPending({ ...mine, name: e.target.value })}
            />
            <Button type="submit" size="sm" variant="primary" disabled={run.isPending || !mine.name.trim()}>
              {t('common.save')}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setPending(null)}>
              {t('common.cancel')}
            </Button>
          </form>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={c.hidden ? 'font-medium text-gray-500' : 'font-medium'} dir="auto">
              {c.name}
              {c.hidden && <span className="ms-2 text-xs font-normal">{t('own_columns.hidden_badge')}</span>}
            </span>
            <div className="flex flex-wrap gap-1">
              <Button size="sm" variant="ghost" onClick={() => setPending({ kind: 'rename', id: c.id, name: c.name })}>
                {t('own_columns.rename')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={run.isPending}
                onClick={() => run.mutate(() => OwnColumnsService.update(c.id, { hidden: !c.hidden }))}
              >
                {c.hidden ? t('own_columns.show') : t('own_columns.hide')}
              </Button>
              {columns.length > 1 && (
                <Button size="sm" variant="ghost" onClick={() => setPending({ kind: 'join', id: c.id, into: '' })}>
                  {t('own_columns.join')}
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setPending({ kind: 'delete', id: c.id })}>
                {t('own_columns.delete')}
              </Button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={c.private}
              disabled={run.isPending}
              onChange={(e) => {
                // Read now: the save starts a moment later, when the box shows the saved state again.
                const on = e.target.checked;
                run.mutate(() => OwnColumnsService.update(c.id, { private: on }));
              }}
            />
            {t('own_columns.private')}
          </label>
          <label className={c.private ? 'flex items-center gap-2 text-gray-500' : 'flex items-center gap-2'}>
            <input
              type="checkbox"
              checked={c.teachers_can_see && !c.private}
              disabled={run.isPending || c.private}
              onChange={(e) => {
                // Read now: the save starts a moment later, when the box shows the saved state again.
                const on = e.target.checked;
                run.mutate(() => OwnColumnsService.update(c.id, { teachers_can_see: on }));
              }}
            />
            {t('own_columns.teachers_can_see')}
          </label>
        </div>

        {mine?.kind === 'join' && (
          <div className="space-y-2 rounded bg-gray-50 p-2 text-sm">
            <label className="flex flex-wrap items-center gap-2">
              {t('own_columns.join_into', { name: c.name })}
              <select
                className="rounded border px-2 py-1"
                value={mine.into}
                onChange={(e) => setPending({ ...mine, into: e.target.value })}
              >
                <option value="">{t('own_columns.join_choose')}</option>
                {columns
                  .filter((o) => o.id !== c.id)
                  .map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
              </select>
            </label>
            {mine.into && <p className="text-gray-600">{t('own_columns.join_hint', { name: c.name, into: nameOf(mine.into) })}</p>}
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="primary"
                disabled={!mine.into || run.isPending}
                onClick={() => finish(() => OwnColumnsService.join(mine.into, c.id))}
              >
                {t('own_columns.join_confirm')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setPending(null)}>
                {t('common.cancel')}
              </Button>
            </div>
          </div>
        )}

        {mine?.kind === 'delete' && (
          <div className="space-y-2 rounded bg-gray-50 p-2 text-sm">
            <p>{t('own_columns.delete_question', { name: c.name })}</p>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="primary"
                disabled={run.isPending}
                onClick={() => finish(() => OwnColumnsService.remove(c.id))}
              >
                {t('own_columns.delete_confirm')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setPending(null)}>
                {t('common.cancel')}
              </Button>
            </div>
          </div>
        )}
      </li>
    );
  };

  return (
    <section className="max-w-3xl space-y-4" aria-labelledby={`${id}-title`}>
      <h1 id={`${id}-title`} className="text-2xl font-semibold">
        {t('own_columns.settings_title')}
      </h1>
      <p className="text-sm text-gray-600">{t('own_columns.settings_hint')}</p>
      {columnsQuery.isError && (
        <p role="alert" className="text-sm text-destructive">
          {friendlyError(columnsQuery.error, t)}
        </p>
      )}
      {columnsQuery.isSuccess && columns.length === 0 && (
        <p className="text-sm text-gray-500">{t('own_columns.settings_empty')}</p>
      )}
      <ul className="space-y-2">{columns.map(row)}</ul>
      {run.isError && (
        <p role="alert" className="text-sm text-destructive">
          {nameTaken(run.error) ? t('own_columns.name_taken') : friendlyError(run.error, t)}
        </p>
      )}
    </section>
  );
}
