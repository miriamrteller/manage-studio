import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { PersonConsentPanel } from '@/components/legal/PersonConsentPanel';
import { friendlyError } from '@/lib/userError';
import { isMinor } from '@shared/age';

export interface MyDetailsPerson {
  id: string;
  name: string;
  dateOfBirth: string | null;
  /** The signed-in parent or client themself (never treated as a minor). */
  self?: boolean;
}

/**
 * My details (audit C16): the family's consents in one place, off the account's home page,
 * with one Save for everyone.
 */
export function MyDetailsDialog({
  open,
  onOpenChange,
  tenantId,
  studioName,
  people,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  studioName: string;
  people: MyDetailsPerson[];
}) {
  const { t } = useTranslation();
  const saves = useRef(new Map<string, () => Promise<boolean>>());
  const register = useCallback((personId: string, save: (() => Promise<boolean>) | null) => {
    if (save) saves.current.set(personId, save);
    else saves.current.delete(personId);
  }, []);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const saveAll = async () => {
    setSaving(true);
    setMessage(null);
    try {
      let changed = false;
      for (const save of saves.current.values()) {
        if (await save()) changed = true;
      }
      setMessage(changed ? t('legal.consents.saved') : t('legal.consents.no_changes'));
    } catch (err) {
      setMessage(friendlyError(err, t));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setMessage(null);
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('pages.portal.my_details')}</DialogTitle>
          <DialogDescription>{t('legal.consents.portal_hint')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {people.map((person) => (
            <PersonConsentPanel
              key={person.id}
              tenantId={tenantId}
              personId={person.id}
              personName={person.name}
              studioName={studioName}
              isMinor={person.self ? false : person.dateOfBirth ? isMinor(person.dateOfBirth) : true}
              source="portal"
              title={person.name}
              register={register}
            />
          ))}
        </div>
        {message && (
          <p className="text-sm" role="status">
            {message}
          </p>
        )}
        <div className="flex justify-end">
          <Button type="button" variant="primary" disabled={saving} onClick={() => void saveAll()}>
            {saving ? t('common.loading') : t('legal.consents.save')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
