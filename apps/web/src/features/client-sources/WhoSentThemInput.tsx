import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePersonSearch } from '@/hooks/usePersonSearch';
import { SENT_BY_NAME_MAX, type SentBy } from '@shared/clientSources';

interface Props {
  value: SentBy;
  /** The client's name when value.person_id is set. */
  clientName: string | null;
  onChange: (value: SentBy, clientName: string | null) => void;
  /** Leave this client out of the suggestions (no one sends themselves). */
  excludePersonId?: string;
}

/**
 * "Who sent them?": type a name, then pick a client from the suggestions, or keep the name
 * as typed for someone who is not a client.
 */
export function WhoSentThemInput({ value, clientName, onChange, excludePersonId }: Props) {
  const { t } = useTranslation();
  const id = useId();
  const [text, setText] = useState(value.person_id ? '' : value.name ?? '');
  const { results } = usePersonSearch(text, !value.person_id && text.trim().length > 1);
  const suggestions = results.filter((r) => r.person.id !== excludePersonId).slice(0, 5);

  if (value.person_id) {
    return (
      <div>
        <span className="block text-sm font-medium mb-1">{t('client_sources.who_label')}</span>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="rounded border px-2 py-1">
            {t('client_sources.who_client', { name: clientName ?? '' })}
          </span>
          <button
            type="button"
            className="text-primary underline"
            onClick={() => {
              setText('');
              onChange({ person_id: null, name: null }, null);
            }}
          >
            {t('client_sources.who_change')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium mb-1">
        {t('client_sources.who_label')}
      </label>
      <input
        id={id}
        className="w-full border rounded px-3 py-2"
        value={text}
        maxLength={SENT_BY_NAME_MAX}
        autoComplete="off"
        onChange={(e) => {
          setText(e.target.value);
          onChange({ person_id: null, name: e.target.value.trim() || null }, null);
        }}
      />
      {suggestions.length > 0 && (
        <ul className="mt-1 rounded border text-sm" aria-label={t('client_sources.who_suggestions')}>
          {suggestions.map((r) => (
            <li key={r.person.id}>
              <button
                type="button"
                className="w-full px-3 py-2 text-start hover:bg-gray-50"
                onClick={() => onChange({ person_id: r.person.id, name: null }, r.person.name)}
              >
                {t('client_sources.who_client', { name: r.person.name })}
              </button>
            </li>
          ))}
        </ul>
      )}
      {text.trim() && <p className="mt-1 text-xs text-muted-foreground">{t('client_sources.who_typed_hint')}</p>}
    </div>
  );
}
