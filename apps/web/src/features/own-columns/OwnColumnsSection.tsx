import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { OWN_VALUE_MAX } from '@shared/ownColumns';
import { OwnColumnsService, type OwnValueDifference } from './ownColumnsService';
import { YOUR_COLUMNS_PATH } from './yourColumnsPath';

/**
 * Client page: "Your columns", the studio's own columns from its sheets (owner, 24 Dec 2026),
 * with its own Edit. A later sheet's different value waits here, asked politely: use it, or keep
 * the one the client has. Hidden columns are left out (Settings > Your columns shows them).
 */
export function OwnColumnsSection({ personId }: { personId: string }) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Record<string, string> | null>(null);

  const columnsQuery = useQuery({
    queryKey: queryKeys.ownColumns(tenant?.id),
    queryFn: () => OwnColumnsService.list(),
    enabled: !!tenant?.id,
    staleTime: 5 * 60_000,
  });
  const valuesQuery = useQuery({
    queryKey: queryKeys.ownValues(personId),
    queryFn: () => OwnColumnsService.forClient(personId),
  });

  // Private columns (health, ID, bank ...) are never kept on the device.
  const isPrivate = new Set((columnsQuery.data ?? []).filter((c) => c.private).map((c) => c.id));
  const kept = useKeptTyping<Record<string, string>>({
    key: editing ? `own-columns:${personId}` : null,
    values: Object.fromEntries(Object.entries(editing ?? {}).filter(([columnId]) => !isPrivate.has(columnId))),
    restore: (v) => setEditing((e) => ({ ...e, ...v })),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.ownValues() });

  const save = useMutation({
    mutationFn: (values: Record<string, string>) => OwnColumnsService.saveForClient(tenant!.id, personId, values),
    onSuccess: async () => {
      kept.done();
      setEditing(null);
      await refresh();
    },
  });
  const choose = useMutation({
    mutationFn: ({ difference, useSheet }: { difference: OwnValueDifference; useSheet: boolean }) =>
      useSheet
        ? OwnColumnsService.takeDifference(tenant!.id, personId, difference)
        : OwnColumnsService.dropDifference(difference.id),
    onSuccess: async (_data, { difference, useSheet }) => {
      // With the form open, the chosen value goes in it too, so Save doesn't put the old one back.
      if (useSheet) setEditing((e) => (e ? { ...e, [difference.column_id]: difference.value } : e));
      await refresh();
    },
  });

  const columns = (columnsQuery.data ?? []).filter((c) => !c.hidden);
  const data = valuesQuery.data;
  if (!data || columns.length === 0) return null;
  const shown = columns.filter((c) => data.values[c.id]);
  const nameOf = new Map(columns.map((c) => [c.id, c.name]));
  const differences = data.differences.filter((d) => nameOf.has(d.column_id));

  return (
    <section className="space-y-3" aria-label={t('own_columns.title')}>
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-sm text-gray-500">{t('own_columns.title')}</h3>
        {!editing && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setEditing(Object.fromEntries(columns.map((c) => [c.id, data.values[c.id] ?? ''])))}
          >
            {t('common.edit')}
          </Button>
        )}
      </div>

      {editing ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(editing);
          }}
        >
          <KeptTyping kept={kept} />
          {columns.map((c) => (
            <label key={c.id} className="block space-y-1 text-sm">
              <span className="text-gray-600" dir="auto">
                {c.name}
              </span>
              <Input
                dir="auto"
                value={editing[c.id] ?? ''}
                maxLength={OWN_VALUE_MAX}
                onChange={(e) => setEditing({ ...editing, [c.id]: e.target.value })}
              />
            </label>
          ))}
          {save.isError && (
            <p role="alert" className="text-sm text-destructive">
              {friendlyError(save.error, t)}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="primary" size="sm" disabled={save.isPending}>
              {t('common.save')}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </Button>
            <Link to={YOUR_COLUMNS_PATH} className="text-sm text-primary underline">
              {t('own_columns.manage')}
            </Link>
          </div>
        </form>
      ) : shown.length > 0 ? (
        <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
          {shown.map((c) => (
            <div key={c.id} className="contents">
              <dt className="text-gray-500" dir="auto">
                {c.name}
              </dt>
              <dd className="whitespace-pre-line" dir="auto">
                {data.values[c.id]}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-sm text-gray-500">{t('own_columns.none_yet')}</p>
      )}

      {differences.length > 0 && (
        <div className="space-y-2 rounded border border-amber-200 bg-amber-50 p-3 text-sm" role="status">
          <p className="font-medium">{t('own_columns.differences_title')}</p>
          <ul className="space-y-2">
            {differences.map((d) => (
              <li key={d.id} className="space-y-1">
                <p dir="auto">
                  {t('own_columns.difference_line', {
                    column: nameOf.get(d.column_id),
                    sheet: d.value,
                    yours: data.values[d.column_id] ?? '—',
                  })}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={choose.isPending}
                    onClick={() => choose.mutate({ difference: d, useSheet: true })}
                  >
                    {t('own_columns.use_sheet')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={choose.isPending}
                    onClick={() => choose.mutate({ difference: d, useSheet: false })}
                  >
                    {t('own_columns.keep_yours')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          {choose.isError && (
            <p role="alert" className="text-destructive">
              {friendlyError(choose.error, t)}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
