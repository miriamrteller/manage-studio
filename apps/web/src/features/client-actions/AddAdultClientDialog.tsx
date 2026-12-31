import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useTenant } from '@/hooks/useTenant';
import { EnrolmentOnboardingService } from '@/features/enrolment/onboardingService';
import { friendlyError } from '@/lib/userError';
import { NO_CAME_FROM } from '@/features/client-sources/cameFromValue';
import { ClientSourceService } from '@/features/client-sources/clientSourceService';
import { NewClientCameFrom } from '@/features/client-sources/NewClientCameFrom';
import { personPagePath } from '@/features/people/lib/personPagePath';
import { refreshClientLists } from '@/lib/clientLists';
import { NewWorkPausedNote, useNewWorkPaused } from '@/components/billing/planPause';

/**
 * Add client for studios that work by appointment only (owner yes, 31 Dec 2026): one adult, saved
 * the way a guest booking or a sheet import makes them. Name is all Save needs. An email the studio
 * already has opens that client instead of making a second one.
 */
export function AddAdultClientDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const newWorkPaused = useNewWorkPaused();
  const id = useId();
  const tenant = useTenant();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ name: '', email: '', phone: '' });
  const [cameFrom, setCameFrom] = useState(NO_CAME_FROM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ personId: string; name: string; already: boolean } | null>(null);
  const kept = useKeptTyping({
    key: 'add-adult-client',
    values: { ...form, cameFrom },
    restore: ({ cameFrom: from, ...v }) => {
      setForm(v);
      setCameFrom(from ?? NO_CAME_FROM);
    },
  });

  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));
  const canSave = form.name.trim().length > 0 && !saving;

  const save = async () => {
    if (!tenant || !canSave) return;
    setSaving(true);
    setError(null);
    try {
      const email = form.email.trim().toLowerCase();
      const existing = email ? await ClientSourceService.clientWithEmail(tenant.id, email) : null;
      if (existing) {
        kept.done();
        setResult({ personId: existing.id, name: existing.name, already: true });
        return;
      }
      const { person } = await EnrolmentOnboardingService.createAdultSolo(tenant, {
        name: form.name.trim(),
        ...(email ? { email } : {}),
        ...(form.phone.trim() ? { phone: form.phone.trim() } : {}),
        came_from: await ClientSourceService.columnsForNewClient(tenant.id, cameFrom),
      });
      kept.done();
      setResult({ personId: person.id, name: person.name, already: false });
      void refreshClientLists(queryClient);
    } catch (e) {
      setError(friendlyError(e, t, 'client_actions.add_adult.failed'));
    } finally {
      setSaving(false);
    }
  };

  if (newWorkPaused && !result) {
    return (
      <Modal isOpen title={t('client_actions.add_adult.title')} onClose={onClose}>
        <NewWorkPausedNote />
      </Modal>
    );
  }

  return (
    <Modal isOpen title={t('client_actions.add_adult.title')} onClose={onClose}>
      {result ? (
        <div className="space-y-4">
          <p role="status" className="text-sm">
            {t(result.already ? 'client_actions.add_adult.already' : 'client_actions.add_adult.added', {
              name: result.name,
            })}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => navigate(personPagePath(result.personId))}>
              {t('client_actions.add_adult.open')}
            </Button>
            <Button variant="ghost" onClick={onClose}>
              {t('client_actions.add.done')}
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <KeptTyping kept={kept} />
          <div className="space-y-1">
            <label htmlFor={`${id}-name`} className="block text-sm font-medium">
              {t('client_actions.add_adult.name')}
            </label>
            <Input id={`${id}-name`} value={form.name} onChange={set('name')} autoComplete="off" required />
          </div>
          <div className="space-y-1">
            <label htmlFor={`${id}-email`} className="block text-sm font-medium">
              {t('client_actions.add_adult.email')}
            </label>
            <Input id={`${id}-email`} type="email" dir="ltr" value={form.email} onChange={set('email')} autoComplete="off" />
          </div>
          <div className="space-y-1">
            <label htmlFor={`${id}-phone`} className="block text-sm font-medium">
              {t('client_actions.add_adult.phone')}
            </label>
            <Input id={`${id}-phone`} type="tel" dir="ltr" value={form.phone} onChange={set('phone')} autoComplete="off" />
          </div>
          <NewClientCameFrom email={form.email} value={cameFrom} onChange={setCameFrom} />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" isLoading={saving} disabled={!canSave}>
              {t('client_actions.add.save')}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
