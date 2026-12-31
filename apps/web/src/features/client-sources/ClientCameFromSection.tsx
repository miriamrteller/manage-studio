import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { Button } from '@/components/ui/button';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { personPagePath } from '@/features/people/lib/personPagePath';
import { formatDate } from '@shared/format';
import { ClientSourceService } from './clientSourceService';
import { useTenant } from '@/hooks/useTenant';
import { CameFromFields } from './CameFromFields';
import type { CameFromValue } from './cameFromValue';
import { useClientSources } from './useClientSources';

/**
 * Client page: "Came from" (where they came from and who sent them), with its own Edit, and
 * "Clients they sent you" when this client sent anyone (owner, 24 Dec 2026).
 */
export function ClientCameFromSection({ personId }: { personId: string }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const { labelOf } = useClientSources();
  const [editing, setEditing] = useState<CameFromValue | null>(null);

  const cameFromQuery = useQuery({
    queryKey: queryKeys.clientCameFrom(personId),
    queryFn: () => ClientSourceService.getForClient(personId),
  });
  const sentQuery = useQuery({
    queryKey: queryKeys.clientsSentBy(personId),
    queryFn: () => ClientSourceService.clientsSentBy(personId),
  });

  const save = useMutation({
    mutationFn: async (value: CameFromValue) => {
      const settled = await ClientSourceService.settle(tenant!.id, value);
      await ClientSourceService.saveForClient(personId, settled.cameFrom, settled.sentBy);
    },
    onSuccess: async (_data, value) => {
      setEditing(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.clientCameFrom() });
      if (value.typedSource) await queryClient.invalidateQueries({ queryKey: queryKeys.clientSources(tenant?.id) });
      if (value.sentBy.person_id) await queryClient.invalidateQueries({ queryKey: queryKeys.clientsSentBy() });
    },
  });

  const data = cameFromQuery.data;
  if (!data) return null;
  const from = labelOf(data.cameFrom);
  const sender = data.sentBy.person_id ? data.sentByClientName : data.sentBy.name;
  const sent = sentQuery.data ?? [];

  return (
    <section className="space-y-3" aria-label={t('client_sources.came_from')}>
      {editing ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(editing);
          }}
        >
          <CameFromFields value={editing} onChange={setEditing} allowEmpty personId={personId} />
          {save.isError && (
            <p role="alert" className="text-sm text-destructive">
              {friendlyError(save.error, t)}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" variant="primary" size="sm" disabled={save.isPending}>
              {t('common.save')}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(null)}>
              {t('common.cancel')}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex items-start justify-between gap-2 text-sm">
          <div>
            <div className="text-gray-500">{t('client_sources.came_from')}</div>
            <div>
              {from || sender ? (
                <>
                  {from}
                  {from && sender && ' · '}
                  {data.sentBy.person_id && sender ? (
                    <Link className="text-primary underline" to={personPagePath(data.sentBy.person_id)}>
                      {sender}
                    </Link>
                  ) : (
                    sender
                  )}
                </>
              ) : (
                <span className="text-gray-500">{t('client_sources.not_known')}</span>
              )}
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              setEditing({ cameFrom: data.cameFrom, sentBy: data.sentBy, sentByClientName: data.sentByClientName })
            }
          >
            {t('common.edit')}
          </Button>
        </div>
      )}

      {sent.length > 0 && (
        <div className="text-sm">
          <h4 className="font-semibold text-gray-700">{t('client_sources.sent_title')}</h4>
          <p className="text-gray-500">{t('client_sources.sent_count', { count: sent.length })}</p>
          <ul className="mt-1 list-disc ps-5">
            {sent.map((c) => (
              <li key={c.id}>
                <Link className="text-primary underline" to={personPagePath(c.id)}>
                  {c.name}
                </Link>
                {' · '}
                {t('client_sources.since', { date: formatDate(c.created_at, i18n.language, { month: 'long', year: 'numeric' }) })}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
