import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { LEAD_CHANNELS } from '@shared/leadChannels';
import { cleanSourceName, SOURCE_NAME_MAX } from '@shared/clientSources';
import { ClientSourceService, type ClientSourceRow } from './clientSourceService';
import { channelLabelKey, useClientSources } from './useClientSources';

/**
 * Settings: "Where clients come from". Our ready-made channels can be hidden; the studio adds,
 * renames and hides its own names. Used on leads, clients and the client import.
 */
export function ClientSourcesSettings() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const id = useId();
  const { rows, hiddenChannels } = useClientSources();
  const [newName, setNewName] = useState('');
  // By name, so renaming a second one leaves what was typed in the first.
  const [renaming, setRenaming] = useState<Record<string, string>>({});
  const stopRenaming = (sourceId: string) =>
    setRenaming((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== sourceId)));

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.clientSources(tenant?.id) });
  const run = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: refresh,
  });

  if (!tenant) return null;
  const own = rows.filter((r): r is ClientSourceRow & { name: string } => !!r.name);

  return (
    <section className="space-y-3" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-lg font-semibold text-foreground">
        {t('client_sources.settings_title')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('client_sources.settings_hint')}</p>

      <h3 className="text-sm font-semibold">{t('client_sources.ready_made')}</h3>
      <ul className="flex flex-wrap gap-2">
        {LEAD_CHANNELS.map((channel) => {
          const hidden = hiddenChannels.has(channel);
          return (
            <li key={channel}>
              <label className="flex items-center gap-1 rounded-full border px-3 py-1 text-sm">
                <input
                  type="checkbox"
                  checked={!hidden}
                  disabled={run.isPending}
                  onChange={(e) => {
                    // Read now: the save starts a moment later, when the box shows the saved state again.
                    const hide = !e.target.checked;
                    run.mutate(() => ClientSourceService.setChannelHidden(tenant.id, channel, hide, rows));
                  }}
                />
                {t(channelLabelKey(channel))}
              </label>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">{t('client_sources.ready_made_hint')}</p>

      <h3 className="text-sm font-semibold">{t('client_sources.yours')}</h3>
      {own.length === 0 && <p className="text-sm text-gray-500">{t('client_sources.yours_empty')}</p>}
      <ul className="divide-y">
        {own.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
            {renaming[r.id] !== undefined ? (
              <form
                className="flex grow flex-wrap gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!cleanSourceName(renaming[r.id])) return;
                  run.mutate(() => ClientSourceService.rename(r.id, renaming[r.id]), { onSuccess: () => stopRenaming(r.id) });
                }}
              >
                <input
                  className="grow border rounded px-2 py-1"
                  aria-label={t('client_sources.rename_label', { name: r.name })}
                  value={renaming[r.id]}
                  maxLength={SOURCE_NAME_MAX}
                  onChange={(e) => setRenaming((all) => ({ ...all, [r.id]: e.target.value }))}
                />
                <Button type="submit" size="sm" variant="secondary" disabled={run.isPending}>
                  {t('common.save')}
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => stopRenaming(r.id)}>
                  {t('common.cancel')}
                </Button>
              </form>
            ) : (
              <>
                <span className={r.hidden ? 'text-gray-500' : undefined}>
                  {r.name}
                  {r.hidden && ` (${t('client_sources.hidden')})`}
                </span>
                <span className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setRenaming((all) => ({ ...all, [r.id]: r.name }))}>
                    {t('client_sources.rename')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={run.isPending}
                    onClick={() => run.mutate(() => ClientSourceService.setHidden(r.id, !r.hidden))}
                  >
                    {r.hidden ? t('client_sources.show') : t('client_sources.hide')}
                  </Button>
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!cleanSourceName(newName)) return;
          run.mutate(() => ClientSourceService.addName(tenant.id, newName, rows), { onSuccess: () => setNewName('') });
        }}
      >
        <div className="grow">
          <label htmlFor={`${id}-new`} className="block text-sm font-medium mb-1">
            {t('client_sources.new_name_label')}
          </label>
          <input
            id={`${id}-new`}
            className="w-full border rounded px-3 py-2"
            value={newName}
            maxLength={SOURCE_NAME_MAX}
            placeholder={t('client_sources.new_name_placeholder')}
            onChange={(e) => setNewName(e.target.value)}
          />
        </div>
        <Button type="submit" variant="primary" disabled={run.isPending || !cleanSourceName(newName)}>
          {t('client_sources.add')}
        </Button>
      </form>
      <p className="text-xs text-muted-foreground">{t('client_sources.hide_hint')}</p>
      {run.isError && (
        <p role="alert" className="text-sm text-destructive">
          {friendlyError(run.error, t)}
        </p>
      )}
    </section>
  );
}
