import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useTenant } from '@/hooks/useTenant';
import { useWorkModes } from '@/hooks/useWorkModes';
import { EnrolmentOnboardingService } from '@/features/enrolment/onboardingService';
import { SendLinkDialog } from './SendLinkDialog';
import { friendlyError } from '@/lib/userError';
import { PasteMessage, useFilledFromMessage } from '@/features/paste-message/PasteMessage';
import type { MessageReading } from '@shared/messageReading';
import { NO_CAME_FROM } from '@/features/client-sources/cameFromValue';
import { ClientSourceService } from '@/features/client-sources/clientSourceService';
import { NewClientCameFrom } from '@/features/client-sources/NewClientCameFrom';

import { refreshClientLists } from '@/lib/clientLists';
import { NewWorkPausedNote, useNewWorkPaused } from '@/components/billing/planPause';
/** The girl just added, for the step after Save (e.g. the free trial). */
export interface AddedClient {
  personId: string;
  childName: string;
  childBirthDate: string | null;
  parentName: string;
  email: string | null;
  phone: string | null;
}

/** Pure: what Save needs before it can add someone. Both names; everything else optional. */
export function canSaveClient(form: { childName: string; parentName: string }): boolean {
  return form.childName.trim().length > 0 && form.parentName.trim().length > 0;
}

/**
 * Add (owner, 2 Dec 2026): add a girl and her parent with no class yet, then, in the same window,
 * offer the next step: the free trial, a class link, or Done. `trial` renders the free-trial step
 * for the person just added (wired to Send trial link); without it that choice is not shown.
 */
export function AddClientDialog({
  onClose,
  onAdded,
  trial,
}: {
  onClose: () => void;
  onAdded?: (added: AddedClient) => void;
  trial?: (added: AddedClient, done: () => void) => ReactNode;
}) {
  const { t } = useTranslation();
  // The first pause step (31 Dec 2026): no new work, said kindly, while the studio isn't paying.
  const newWorkPaused = useNewWorkPaused();
  const id = useId();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const { classes } = useWorkModes();
  const [form, setForm] = useState({ childName: '', birthDate: '', parentName: '', email: '', phone: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<(AddedClient & { existingFamily: boolean }) | null>(null);
  const [next, setNext] = useState<'trial' | 'link' | null>(null);
  const [cameFrom, setCameFrom] = useState(NO_CAME_FROM);
  const kept = useKeptTyping({
    key: 'add-client',
    values: { ...form, cameFrom },
    restore: ({ cameFrom: from, ...v }) => {
      setForm(v);
      setCameFrom(from ?? NO_CAME_FROM);
    },
  });

  const filled = useFilledFromMessage();
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    filled.changed(key);
    setForm((f) => ({ ...f, [key]: e.target.value }));
  };

  /** Paste a message: fill what the message says, keep what it doesn't. */
  const fillFromMessage = (reading: MessageReading) => {
    const found: Partial<typeof form> = {};
    if (reading.childName) found.childName = reading.childName;
    if (reading.birthDate) found.birthDate = reading.birthDate;
    if (reading.personName) found.parentName = reading.personName;
    if (reading.email) found.email = reading.email;
    if (reading.phone) found.phone = reading.phone;
    setForm((f) => ({ ...f, ...found }));
    filled.mark(Object.keys(found));
  };

  const save = async () => {
    if (!tenant || !canSaveClient(form)) return;
    setSaving(true);
    setError(null);
    try {
      const result = await EnrolmentOnboardingService.addChildWithParent(tenant, {
        child_name: form.childName,
        child_date_of_birth: form.birthDate || null,
        parent_name: form.parentName,
        parent_email: form.email || null,
        parent_phone: form.phone || null,
        came_from: await ClientSourceService.columnsForNewClient(tenant.id, cameFrom),
      });
      const person: AddedClient = {
        personId: result.child.id,
        childName: form.childName.trim(),
        childBirthDate: form.birthDate || null,
        parentName: form.parentName.trim(),
        email: form.email.trim().toLowerCase() || null,
        phone: form.phone.trim() || null,
      };
      kept.done();
      setAdded({ ...person, existingFamily: result.existingFamily });
      onAdded?.(person);
      void refreshClientLists(queryClient);
    } catch (e) {
      setError(friendlyError(e, t, 'client_actions.add.failed'));
    } finally {
      setSaving(false);
    }
  };

  if (added && next === 'trial' && trial) return <>{trial(added, onClose)}</>;
  if (added && next === 'link') {
    return (
      <SendLinkDialog
        recipients={[
          {
            personId: added.personId,
            name: added.childName,
            email: added.email,
            greetName: added.parentName,
            classHints: { offeringIds: [], texts: [], birthDates: added.childBirthDate ? [added.childBirthDate] : [] },
          },
        ]}
        initialChoice={classes ? 'class_link' : undefined}
        onClose={onClose}
      />
    );
  }

  if (newWorkPaused && !added) {
    return (
      <Modal isOpen title={t('client_actions.add.title')} onClose={onClose} size="lg">
        <NewWorkPausedNote />
      </Modal>
    );
  }

  return (
    <Modal isOpen title={t('client_actions.add.title')} onClose={onClose} size="lg">
      {added ? (
        <div className="space-y-4">
          <p role="status" className="text-sm">
            {t(added.existingFamily ? 'client_actions.add.added_to_family' : 'client_actions.add.added', {
              name: added.childName,
              parent: added.parentName,
            })}
          </p>
          <p className="text-sm font-medium">{t('client_actions.add.next')}</p>
          <div className="flex flex-wrap gap-2">
            {trial && (
              <Button variant="primary" disabled={!added.email} onClick={() => setNext('trial')}>
                {t('client_actions.add.trial')}
              </Button>
            )}
            <Button variant="outline" disabled={!added.email} onClick={() => setNext('link')}>
              {t('client_actions.link.button')}
            </Button>
            <Button variant="ghost" onClick={onClose}>
              {t('client_actions.add.done')}
            </Button>
          </div>
          {!added.email && <p className="text-sm text-amber-800">{t('client_actions.add.no_email')}</p>}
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
          <PasteMessage form="family" showOther onReading={fillFromMessage} />
          <div className="space-y-1">
            <label htmlFor={`${id}-child`} className="block text-sm font-medium">
              {t('client_actions.add.child_name')}
            </label>
            <Input id={`${id}-child`} className={filled.edge('childName')} value={form.childName} onChange={set('childName')} autoComplete="off" required />
          </div>
          <div className="space-y-1">
            <label htmlFor={`${id}-dob`} className="block text-sm font-medium">
              {t('client_actions.add.birth_date')}
            </label>
            <Input id={`${id}-dob`} className={filled.edge('birthDate')} type="date" value={form.birthDate} onChange={set('birthDate')} />
          </div>
          <div className="space-y-1">
            <label htmlFor={`${id}-parent`} className="block text-sm font-medium">
              {t('client_actions.add.parent_name')}
            </label>
            <Input id={`${id}-parent`} className={filled.edge('parentName')} value={form.parentName} onChange={set('parentName')} autoComplete="off" required />
          </div>
          <div className="space-y-1">
            <label htmlFor={`${id}-email`} className="block text-sm font-medium">
              {t('client_actions.add.email')}
            </label>
            <Input id={`${id}-email`} className={filled.edge('email')} type="email" dir="ltr" value={form.email} onChange={set('email')} autoComplete="off" />
          </div>
          <div className="space-y-1">
            <label htmlFor={`${id}-phone`} className="block text-sm font-medium">
              {t('client_actions.add.phone')}
            </label>
            <Input id={`${id}-phone`} className={filled.edge('phone')} type="tel" dir="ltr" value={form.phone} onChange={set('phone')} autoComplete="off" />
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
            <Button type="submit" variant="primary" isLoading={saving} disabled={saving || !canSaveClient(form)}>
              {t('client_actions.add.save')}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
