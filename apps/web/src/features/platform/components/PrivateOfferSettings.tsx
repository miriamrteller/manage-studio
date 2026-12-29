import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import {
  addPrivateCode,
  fetchPrivateCodes,
  fetchPrivateOfferStatus,
  privateOfferLink,
  savePrivateOffer,
  setPrivateCodeActive,
  type PrivateCode,
  type PrivateOfferStatus,
} from '@/features/platform/services/privateOfferService';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { majorToMinor, minorToMajor } from '@shared/money';

/**
 * Platform → Billing, "Private offer codes" (owner, 28 Dec 2026): the private prices, how many
 * studios may have them and until when, and one code with its own sign-up link for each group.
 * Nothing here is ever shown to studios except the two prices, and only with a code.
 */
export function PrivateOfferSettings() {
  const { t } = useTranslation();
  const offer = useQuery({ queryKey: queryKeys.platformPrivateOffer(), queryFn: fetchPrivateOfferStatus });
  return (
    <section className="space-y-4 max-w-2xl" aria-labelledby="private-offer-title">
      <h2 id="private-offer-title" className="text-lg font-semibold">{t('platform_billing.offer_title')}</h2>
      <p className="text-sm text-muted-foreground">{t('platform_billing.offer_hint')}</p>
      {offer.isError && <p role="alert" className="text-sm text-destructive">{t('platform_billing.offer_load_failed')}</p>}
      {offer.isSuccess && <OfferForm key={JSON.stringify(offer.data)} offer={offer.data} />}
      {offer.data && <Codes />}
    </section>
  );
}

function OfferForm({ offer }: { offer: PrivateOfferStatus | null }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [monthly, setMonthly] = useState(offer ? String(minorToMajor(offer.monthly_agorot)) : '');
  const [yearly, setYearly] = useState(offer?.yearly_agorot ? String(minorToMajor(offer.yearly_agorot)) : '');
  const [setup, setSetup] = useState(offer?.setup_agorot ? String(minorToMajor(offer.setup_agorot)) : '');
  const [places, setPlaces] = useState(offer ? String(offer.places) : '');
  const [lastDay, setLastDay] = useState(offer?.last_day ?? '');
  const ready = Number(monthly) > 1 && (yearly === '' || Number(yearly) > 1) && (setup === '' || Number(setup) > 0) && /^\d+$/.test(places) && lastDay !== '';

  const save = useMutation({
    mutationFn: () =>
      savePrivateOffer({
        monthly_agorot: majorToMinor(Number(monthly)),
        yearly_agorot: yearly === '' ? null : majorToMinor(Number(yearly)),
        setup_agorot: setup === '' ? null : majorToMinor(Number(setup)),
        places: Number(places),
        last_day: lastDay,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: queryKeys.platformPrivateOffer() }),
  });
  const field = (id: string, value: string, set: (v: string) => void, type = 'number') => (
    <label className="block text-sm font-medium" htmlFor={`private-offer-${id}`}>
      {t(`platform_billing.offer_${id}`)}
      <input
        id={`private-offer-${id}`}
        type={type}
        dir="ltr"
        min={type === 'number' ? 0 : undefined}
        className="mt-1 w-full border border-border rounded px-3 py-2"
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
  return (
    <form
      className="space-y-3"
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (ready) save.mutate();
      }}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {field('monthly', monthly, setMonthly)}
        {field('yearly', yearly, setYearly)}
        {field('setup', setup, setSetup)}
        {field('places', places, setPlaces)}
        {field('last_day', lastDay, setLastDay, 'date')}
      </div>
      {offer && <p className="text-sm" role="status">{t('platform_billing.offer_taken', { taken: offer.taken, places: offer.places })}</p>}
      {save.isError && <p role="alert" className="text-sm text-destructive">{friendlyError(save.error, t)}</p>}
      <Button type="submit" variant="outline" disabled={!ready || save.isPending} isLoading={save.isPending}>
        {t('platform_billing.offer_save')}
      </Button>
    </form>
  );
}

function Codes() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [label, setLabel] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: queryKeys.platformPrivateCodes() });
  const codes = useQuery({ queryKey: queryKeys.platformPrivateCodes(), queryFn: fetchPrivateCodes });
  const add = useMutation({
    mutationFn: () => addPrivateCode(label),
    onSuccess: async () => {
      setLabel('');
      await refresh();
    },
  });
  const toggle = useMutation({
    mutationFn: (c: PrivateCode) => setPrivateCodeActive(c.id, !c.active),
    onSuccess: refresh,
  });
  const failed = codes.error ?? add.error ?? toggle.error;
  return (
    <div className="space-y-3">
      <form
        className="flex flex-wrap items-end gap-2"
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (label.trim()) add.mutate();
        }}
      >
        <label className="block text-sm font-medium" htmlFor="private-code-label">
          {t('platform_billing.code_group')}
          <input
            id="private-code-label"
            className="mt-1 w-full border border-border rounded px-3 py-2"
            maxLength={80}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </label>
        <Button type="submit" disabled={!label.trim() || add.isPending} isLoading={add.isPending}>{t('platform_billing.code_add')}</Button>
      </form>
      {failed && <p role="alert" className="text-sm text-destructive">{friendlyError(failed, t)}</p>}
      <ul className="space-y-3">
        {(codes.data ?? []).map((c) => (
          <li key={c.id} className="space-y-1 rounded border border-border p-3 text-sm">
            <p className="font-medium">
              {c.label} <bdi dir="ltr" className="font-mono">{c.code}</bdi>
            </p>
            <p dir="ltr" className="break-all text-start text-muted-foreground">{privateOfferLink(c.code)}</p>
            <p>{t('platform_billing.code_counts', { joined: c.joined, paid: c.paid })}</p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void navigator.clipboard.writeText(privateOfferLink(c.code)).then(() => setCopied(c.id))}
              >
                {t(copied === c.id ? 'platform_billing.code_copied' : 'platform_billing.code_copy')}
              </Button>
              <Button type="button" size="sm" variant="outline" disabled={toggle.isPending} onClick={() => toggle.mutate(c)}>
                {t(c.active ? 'platform_billing.code_off' : 'platform_billing.code_on')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
