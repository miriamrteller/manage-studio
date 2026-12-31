import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { Button } from '@/components/ui/button';
import { queryKeys } from '@/lib/queryKeys';
import { refreshClientLists } from '@/lib/clientLists';
import { friendlyError } from '@/lib/userError';
import { personPagePath } from '@/features/people/lib/personPagePath';
import { ClientImportUndoService, type JoinedRow } from './clientImportUndo';

/**
 * Client page: the sheet rows an import joined to this client (same email, phone or name), each
 * in full (owner, 24 Dec 2026: "when showing rows to confirm, it needs to be the full row"). Asked
 * politely, never blocking: "Separate them again" makes a new client from the row with what it
 * brought; "Yes, the same person" stops asking.
 */
export function JoinedRowsSection({ personId }: { personId: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const rowsQuery = useQuery({
    queryKey: queryKeys.clientImportJoins(personId),
    queryFn: () => ClientImportUndoService.joinedRows(personId),
  });

  const refresh = () =>
    Promise.all([
      refreshClientLists(queryClient),
      ...[queryKeys.clientImportJoins(), queryKeys.jobs(), queryKeys.ownValues()].map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    ]);
  const separate = useMutation({
    mutationFn: (row: JoinedRow) => ClientImportUndoService.separate(row.id),
    onSuccess: async (newId) => {
      await refresh();
      navigate(personPagePath(newId));
    },
  });
  const confirm = useMutation({
    mutationFn: (row: JoinedRow) => ClientImportUndoService.confirm(row.id),
    onSuccess: refresh,
  });

  const rows = rowsQuery.data ?? [];
  if (rows.length === 0) return null;
  const busy = separate.isPending || confirm.isPending;

  return (
    <section className="space-y-2 text-sm" aria-label={t('clients_import.joined_title')}>
      <h3 className="text-gray-500">{t('clients_import.joined_title')}</h3>
      <ul className="space-y-2">
        {rows.map((row) => {
          const d = row.row_details;
          const where = row.batch ? (row.batch.sheet_name ? `${row.batch.file_name} · ${row.batch.sheet_name}` : row.batch.file_name) : '';
          return (
            <li key={row.id} className="space-y-2 rounded border border-gray-200 p-3">
              <dl className="grid grid-cols-[max-content_1fr] gap-x-3 gap-y-0.5">
                <dt className="text-gray-500">{t('clients_import.field.name')}</dt>
                <dd dir="auto">{d.name}</dd>
                {d.email && (
                  <>
                    <dt className="text-gray-500">{t('clients_import.field.email')}</dt>
                    <dd dir="auto">{d.email}</dd>
                  </>
                )}
                {d.phone && (
                  <>
                    <dt className="text-gray-500">{t('clients_import.field.phone')}</dt>
                    <dd dir="ltr">{d.phone}</dd>
                  </>
                )}
                {(d.students ?? []).map((st, i) => (
                  <div key={`c${i}`} className="contents">
                    <dt className="text-gray-500">{t('clients_import.field.student_name')}</dt>
                    <dd dir="auto">{st.date_of_birth ? `${st.name} · ${st.date_of_birth}` : st.name}</dd>
                  </div>
                ))}
                {(d.shoots ?? []).map((s, i) => (
                  <div key={`s${i}`} className="contents">
                    <dt className="text-gray-500">{t('clients_import.field.shoot_name')}</dt>
                    <dd dir="auto">{s.date ? `${s.name} · ${s.date}` : s.name}</dd>
                  </div>
                ))}
                {(d.came_from || d.came_from_channel) && (
                  <>
                    <dt className="text-gray-500">{t('clients_import.field.came_from')}</dt>
                    <dd dir="auto">{d.came_from ?? t(`pages.crm.leads.channel_${d.came_from_channel}`)}</dd>
                  </>
                )}
                {d.referred_by && (
                  <>
                    <dt className="text-gray-500">{t('clients_import.field.referred_by')}</dt>
                    <dd dir="auto">{d.referred_by}</dd>
                  </>
                )}
                {(d.own ?? []).map((o) => (
                  <div key={`o${o.label}`} className="contents">
                    <dt className="text-gray-500" dir="auto">{o.label}</dt>
                    <dd dir="auto">{o.value}</dd>
                  </div>
                ))}
              </dl>
              {where && (
                <p className="text-xs text-gray-500" dir="auto">
                  {t('clients_import.joined_from', { sheet: where })}
                </p>
              )}
              <p>{t('clients_import.joined_question')}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => confirm.mutate(row)}>
                  {t('clients_import.joined_same')}
                </Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => separate.mutate(row)}>
                  {t('clients_import.joined_separate')}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {(separate.isError || confirm.isError) && (
        <p role="alert" className="text-destructive">
          {friendlyError(separate.error ?? confirm.error, t)}
        </p>
      )}
    </section>
  );
}
