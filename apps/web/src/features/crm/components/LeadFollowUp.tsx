import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation } from '@tanstack/react-query';
import { useTenant } from '@/hooks/useTenant';
import { friendlyError } from '@/lib/userError';
import { LeadService, type Lead } from '../services/leadService';

/**
 * When to get back to a lead, changed right in the list (owner, 29 Dec 2026). It saves as soon as a
 * day is picked, and says so.
 */
export function LeadFollowUp({ lead, onSaved }: { lead: Pick<Lead, 'id' | 'name' | 'next_follow_up_at'>; onSaved: () => void }) {
  const { t } = useTranslation();
  const tenant = useTenant();
  const saved = lead.next_follow_up_at?.slice(0, 10) ?? '';
  const [day, setDay] = useState(saved);
  const save = useMutation({
    mutationFn: async (value: string) => {
      if (!tenant) throw new Error('Tenant not initialized');
      await LeadService.updateFollowUp(tenant, lead.id, value || null);
    },
    onSuccess: onSaved,
    onError: () => setDay(saved),
  });
  return (
    <span className="block space-y-0.5">
      <input
        type="date"
        className="rounded border px-2 py-1"
        aria-label={t('pages.crm.leads.follow_up_for', { name: lead.name })}
        value={day}
        onChange={(e) => {
          setDay(e.target.value);
          save.mutate(e.target.value);
        }}
      />
      {save.isSuccess && (
        <span role="status" className="block text-xs text-success">
          ✓ {t('pages.crm.leads.follow_up_saved')}
        </span>
      )}
      {save.error && (
        <span role="alert" className="block text-xs text-error">
          {friendlyError(save.error, t)}
        </span>
      )}
    </span>
  );
}
