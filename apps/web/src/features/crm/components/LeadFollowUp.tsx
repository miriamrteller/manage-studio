import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { friendlyError } from '@/lib/userError';
import type { Lead } from '../services/leadService';

/**
 * When to get back to a lead, changed right in the list (owner, 29 Dec 2026). It saves as soon as a
 * day is picked, and says so. A day that couldn't be saved stays in the box, with Try again.
 */
export function LeadFollowUp({
  lead,
  save,
}: {
  lead: Pick<Lead, 'id' | 'name' | 'next_follow_up_at'>;
  save: (day: string | null) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [day, setDay] = useState(lead.next_follow_up_at?.slice(0, 10) ?? '');
  const [state, setState] = useState<{ kind: 'idle' | 'saved' } | { kind: 'failed'; error: unknown }>({ kind: 'idle' });
  // One save after the other, so the last day picked is the one that stays.
  const last = useRef<Promise<unknown>>(Promise.resolve());
  async function keep(next: string) {
    setDay(next);
    setState({ kind: 'idle' });
    // Typed by hand, the year goes through 0002, 0020 and 0202 on its way to 2026.
    if (next && next < '2000') return;
    try {
      last.current = last.current.catch(() => undefined).then(() => save(next || null));
      await last.current;
      setState({ kind: 'saved' });
    } catch (error) {
      setState({ kind: 'failed', error });
    }
  }
  return (
    <span className="block space-y-0.5">
      <input
        type="date"
        className="rounded border px-2 py-1"
        aria-label={t('pages.crm.leads.follow_up_for', { name: lead.name })}
        value={day}
        onChange={(e) => void keep(e.target.value)}
      />
      {state.kind === 'saved' && (
        <span role="status" className="block text-xs text-success">
          ✓ {t('pages.crm.leads.follow_up_saved')}
        </span>
      )}
      {state.kind === 'failed' && (
        <span role="alert" className="block text-xs text-error">
          {friendlyError(state.error, t)}{' '}
          <button type="button" className="underline" onClick={() => void keep(day)}>
            {t('common.try_again')}
          </button>
        </span>
      )}
    </span>
  );
}
