import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { cameFromFromKey, cameFromKey, cleanSourceName, SOURCE_NAME_MAX } from '@shared/clientSources';
import type { CameFromValue } from './cameFromValue';
import { ClientSourceService } from './clientSourceService';
import { useClientSources } from './useClientSources';
import { WhoSentThemInput } from './WhoSentThemInput';

interface Props {
  value: CameFromValue;
  onChange: (value: CameFromValue) => void;
  /** Clients may have no answer; a lead always has one. */
  allowEmpty?: boolean;
  /** The client being edited, left out of "Who sent them?". */
  personId?: string;
  /** The two questions next to each other where there is room, for a wide form. */
  sideBySide?: boolean;
}

const ADD_NEW = '__add_new__';

/**
 * "Where did they come from?" (the studio's list, with "Add a new one…") and "Who sent them?".
 * Used on leads and clients (owner, 24 Dec 2026).
 */
export function CameFromFields({ value, onChange, allowEmpty = false, personId, sideBySide = false }: Props) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const id = useId();
  const { options, rows, labelOf } = useClientSources();
  // Part of the value, so a name typed here is kept and saved with the form, "Add" pressed or not.
  const adding = value.typedSource !== undefined;
  const newName = value.typedSource ?? '';
  const { typedSource: _typed, ...answered } = value;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const currentKey = cameFromKey(value.cameFrom) ?? '';
  // A lead or client may still point at a choice the studio has since hidden: keep it listed.
  const listed = options.some((o) => o.key === currentKey) || !currentKey
    ? options
    : [...options, { key: currentKey, label: labelOf(value.cameFrom) ?? '', cameFrom: value.cameFrom, own: false }];

  const addName = async () => {
    const clean = cleanSourceName(newName);
    if (!clean || !tenant) return;
    setSaving(true);
    setError(null);
    try {
      const row = await ClientSourceService.addName(tenant.id, clean, rows);
      await queryClient.invalidateQueries({ queryKey: queryKeys.clientSources(tenant.id) });
      onChange({ ...answered, cameFrom: { channel: null, source_id: row.id } });
    } catch (err) {
      setError(friendlyError(err, t));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={sideBySide ? 'grid gap-3 sm:grid-cols-2' : 'space-y-3'}>
      <div className="space-y-3">
        <div>
          <label htmlFor={`${id}-from`} className="block text-sm font-medium mb-1">
            {t('client_sources.from_label')}
          </label>
          <select
            id={`${id}-from`}
            className="w-full border rounded px-3 py-2"
            value={adding ? ADD_NEW : currentKey}
            onChange={(e) => {
              if (e.target.value === ADD_NEW) {
                onChange({ ...value, typedSource: '' });
                return;
              }
              onChange({
                ...answered,
                cameFrom: e.target.value ? cameFromFromKey(e.target.value) : { channel: null, source_id: null },
              });
            }}
          >
            {allowEmpty && <option value="">{t('client_sources.not_known')}</option>}
            {listed.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
            <option value={ADD_NEW}>{t('client_sources.add_new')}</option>
          </select>
        </div>
        {adding && (
          <div className="flex flex-wrap items-end gap-2">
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
                onChange={(e) => onChange({ ...value, typedSource: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void addName();
                  }
                }}
              />
            </div>
            <Button type="button" variant="secondary" disabled={saving || !cleanSourceName(newName)} onClick={() => void addName()}>
              {t('client_sources.add')}
            </Button>
            <Button type="button" variant="ghost" onClick={() => onChange(answered)}>
              {t('common.cancel')}
            </Button>
          </div>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      <WhoSentThemInput
        value={value.sentBy}
        clientName={value.sentByClientName}
        excludePersonId={personId}
        onChange={(sentBy, sentByClientName) => onChange({ ...value, sentBy, sentByClientName })}
      />
    </div>
  );
}
