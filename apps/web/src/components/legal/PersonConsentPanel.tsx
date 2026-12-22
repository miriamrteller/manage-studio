import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { ConsentCheckboxes } from './ConsentCheckboxes';
import {
  MARKETING_KINDS,
  PHOTO_KINDS,
  recordConsents,
  usePersonConsents,
  type ConsentKind,
  type ConsentSource,
  type ConsentState,
} from '@/legal/consents';
import { useLegalLang } from '@/legal/useLegalDocument';
import { friendlyError } from '@/lib/userError';

import { queryKeys } from '@/lib/queryKeys';
export interface PersonConsentPanelProps {
  tenantId: string;
  personId: string;
  personName?: string;
  studioName?: string;
  /** Photographer clients: portfolio opt-in instead of class photo purposes. */
  photographer?: boolean;
  /** Minors: no marketing options here (marketing belongs to the parent). */
  isMinor?: boolean;
  source: Extract<ConsentSource, 'admin' | 'portal'>;
  title?: string;
  /**
   * Several people saved with one button (audit C16, My details): the panel hands its save
   * to the parent form instead of showing its own Save. The function resolves true when it
   * recorded a change.
   */
  register?: (personId: string, save: (() => Promise<boolean>) | null) => void;
}

/**
 * View and change a person's consents (photo purposes or portfolio, marketing
 * per channel). Every save appends records with the wording shown — the
 * history is kept, nothing is overwritten. Used by admins (person page) and by
 * parents/clients (portal) to withdraw or give consent.
 */
export function PersonConsentPanel({
  tenantId,
  personId,
  personName,
  studioName,
  photographer = false,
  isMinor = false,
  source,
  title,
  register,
}: PersonConsentPanelProps) {
  const { t } = useTranslation();
  const lang = useLegalLang();
  const queryClient = useQueryClient();
  const { data: current, isLoading } = usePersonConsents(personId);
  const [photo, setPhoto] = useState<ConsentState>({});
  const [marketing, setMarketing] = useState<ConsentState>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!current) return;
    setPhoto(current);
    setMarketing(current);
  }, [current]);

  const photoKinds: ConsentKind[] = photographer ? ['portfolio'] : PHOTO_KINDS;
  const vars = { student: personName, studio: studioName };

  // Record only what changed (or was never recorded and is now ticked).
  const changes = (): Array<{ kind: ConsentKind; granted: boolean }> => {
    if (!current) return [];
    const items: Array<{ kind: ConsentKind; granted: boolean }> = [];
    for (const kind of photoKinds) {
      const next = photo[kind] === true;
      if (current[kind] !== next && !(current[kind] === undefined && !next)) items.push({ kind, granted: next });
    }
    if (!isMinor) {
      for (const kind of MARKETING_KINDS) {
        const next = marketing[kind] === true;
        if (current[kind] !== next && !(current[kind] === undefined && !next)) items.push({ kind, granted: next });
      }
    }
    return items;
  };

  const persist = async (): Promise<boolean> => {
    const items = changes();
    if (items.length === 0) return false;
    await recordConsents({ tenantId, personId, items, lang, vars, source });
    await queryClient.invalidateQueries({ queryKey: queryKeys.personConsents(personId) });
    await queryClient.invalidateQueries({ queryKey: queryKeys.person(personId) });
    return true;
  };

  // The latest persist, for a parent form's one Save.
  const persistRef = useRef(persist);
  persistRef.current = persist;
  useEffect(() => {
    if (!register) return;
    register(personId, () => persistRef.current());
    return () => register(personId, null);
  }, [register, personId]);

  const save = async () => {
    if (changes().length === 0) {
      setMessage(t('legal.consents.no_changes'));
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      await persist();
      setMessage(t('legal.consents.saved'));
    } catch (err) {
      setMessage(friendlyError(err, t));
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) return <p role="status">{t('common.loading')}</p>;

  return (
    <section className="space-y-4 p-4 bg-gray-50 rounded border" aria-label={title ?? t('legal.consents.title')}>
      <h3 className="font-semibold">{title ?? t('legal.consents.title')}</h3>
      <ConsentCheckboxes
        legend={photographer ? t('legal.consents.portfolio_legend') : t('legal.consents.photo_legend')}
        kinds={photoKinds}
        value={photo}
        onChange={setPhoto}
        lang={lang}
        vars={vars}
      />
      {!isMinor && (
        <ConsentCheckboxes
          legend={t('legal.consents.marketing_legend')}
          kinds={MARKETING_KINDS}
          value={marketing}
          onChange={setMarketing}
          lang={lang}
          vars={vars}
        />
      )}
      {source === 'admin' && <p className="text-xs text-muted-foreground">{t('legal.consents.admin_note')}</p>}
      {!register && message && (
        <p className="text-sm" role="status">
          {message}
        </p>
      )}
      {!register && (
        <Button type="button" variant="secondary" disabled={saving} onClick={() => void save()}>
          {t('legal.consents.save')}
        </Button>
      )}
    </section>
  );
}
