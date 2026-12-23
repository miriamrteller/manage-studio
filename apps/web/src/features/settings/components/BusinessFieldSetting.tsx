import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import queryClient from '@/lib/query-client';
import { queryKeys } from '@/lib/queryKeys';
import { useLiveSkins } from '@/features/skins/useSkins';
import { wizardFieldOptions } from '@/features/skins/wizardFields';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { saveBusinessField } from '@/features/settings/services/businessFieldService';
import { signedFormsForSkin } from '@shared/legal/signed-template';
import type { Skin } from '@shared/config/skins';

/** The agreement new clients sign on a field (not the health declaration, which a change keeps). */
function agreementOn(skinId: string, liveSkins: Skin[] | undefined): string {
  const legalAddon = liveSkins?.find((s) => s.id === skinId)?.legalAddon ?? null;
  return JSON.stringify(
    signedFormsForSkin(skinId, legalAddon).filter((f) => f.key === 'agreement').map((f) => [f.doc, f.addon ?? null]),
  );
}

/**
 * Settings → Business, "Your field" (owner, 23 Dec 2026: every choice in onboarding can also be
 * changed later). The same list as the set-up wizard. Changing it changes the wording, the
 * details the legal pack asks for and the ready-made enquiry questions; clients, bookings,
 * payments and the studio's own choices below stay as they are. Before saving it says what
 * changes and what stays, for a yes (owner, 23 Dec 2026): a different agreement for new clients
 * when the field's agreement differs, and different email wording to or from photography. The
 * note about the legal pack is informational and never blocks.
 */
export function BusinessFieldSetting() {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const id = useId();
  const released = useIsReleased()('field_in_settings');
  const { data: liveSkins } = useLiveSkins();
  const saved = tenant?.skin ?? null;
  const [field, setField] = useState<string | null>(saved);
  const [changed, setChanged] = useState(false);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => setField(saved), [saved]);

  const save = useMutation({
    mutationFn: (skin: string) => saveBusinessField(tenant!.id, skin),
    onSuccess: () => {
      setChanged(true);
      setConfirming(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.tenant() });
    },
  });

  if (!released || !tenant) return null;
  const options = wizardFieldOptions(liveSkins, i18n.language);
  // A studio on a skin that is no longer offered keeps it, listed first.
  if (saved && !options.some((o) => o.id === saved)) options.unshift({ id: saved });
  const dirty = field !== null && field !== saved;
  const fieldName = (skin: string) =>
    options.find((o) => o.id === skin)?.name ?? t(`studio_setup.vertical_${skin}`, { defaultValue: skin });
  const newAgreement = dirty && !!saved && agreementOn(saved, liveSkins) !== agreementOn(field, liveSkins);
  const newEmailWording = dirty && (saved === 'photographer') !== (field === 'photographer');

  return (
    <fieldset className="space-y-3 min-w-0" aria-describedby={`${id}-hint`}>
      <legend className="text-sm font-medium">{t('settings.business.field_legend')}</legend>
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">{t('settings.business.field_hint')}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map(({ id: skin, name, hint }) => (
          <label
            key={skin}
            className={`cursor-pointer rounded-xl p-3 min-w-0 break-words ${field === skin ? 'border-2 border-primary bg-primary/5' : 'border border-border'}`}
          >
            <input
              type="radio"
              name={`${id}-field`}
              className="sr-only"
              checked={field === skin}
              onChange={() => setField(skin)}
            />
            <span className="block font-semibold">{name ?? t(`studio_setup.vertical_${skin}`, { defaultValue: skin })}</span>
            {(hint ?? t(`studio_setup.vertical_${skin}_hint`, { defaultValue: '' })) && (
              <span className="mt-1 block text-sm text-muted-foreground">{hint ?? t(`studio_setup.vertical_${skin}_hint`)}</span>
            )}
          </label>
        ))}
      </div>
      {confirming && dirty && field ? (
        <div className="space-y-2 rounded-md border border-gray-200 p-3 min-w-0" role="group" aria-labelledby={`${id}-confirm`}>
          <p id={`${id}-confirm`} className="text-sm font-medium">{t('settings.business.field_confirm_title', { field: fieldName(field) })}</p>
          <ul className="list-disc ps-5 space-y-1 text-sm">
            <li>{t('settings.business.field_confirm_changes')}</li>
            {newAgreement && <li>{t('settings.business.field_confirm_agreement')}</li>}
            {newEmailWording && <li>{t('settings.business.field_confirm_emails')}</li>}
            <li>{t('settings.business.field_confirm_stays')}</li>
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" disabled={save.isPending} isLoading={save.isPending} onClick={() => save.mutate(field)}>
              {t('settings.business.field_confirm_yes')}
            </Button>
            <Button type="button" variant="outline" disabled={save.isPending} onClick={() => setConfirming(false)}>
              {t('settings.business.field_confirm_back')}
            </Button>
            {save.isError && <span role="alert" className="text-sm text-destructive">{t('settings.business.error')}</span>}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" disabled={!dirty} onClick={() => setConfirming(true)}>
            {t('settings.business.field_save')}
          </Button>
        </div>
      )}
      {changed && !dirty && (
        <p role="status" className="text-sm">
          {t('settings.business.field_saved')}{' '}
          <Link className="underline" to="/admin/settings?tab=legal">{t('settings.business.field_legal_link')}</Link>
        </p>
      )}
    </fieldset>
  );
}
