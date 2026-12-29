import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Banknote, Check, CreditCard, ExternalLink, Eye, FileText, Landmark, Plus, Smartphone, Wallet, type LucideIcon } from 'lucide-react';
import { useTenantLegalProfile } from '@/legal/useLegalDocument';
import { usePhotoShopEnabled, useStudioPhotoShopDefaults } from '@/features/jobs/hooks/usePhotoShop';
import {
  bitPhoneInput,
  PAY_DETAILS_MAX,
  PAYPAL_ME_MAX,
  payPalMeName,
  payPalMeText,
  payPalMeUrl,
  methodAsksForProof,
  type PayDirectWay,
} from '@shared/paymentMethods';
import { OwnPayWaysFields, ownWaysForPreview, ownWaysToSave, type OwnWayDraft } from './OwnPayWaysFields';
import { payWaysLabel } from '@/features/jobs/lib/payDirectLabel';
import { useStudioPayWays } from '@/features/pay-direct/useStudioPayWays';
import { friendlyError } from '@/lib/userError';
import { useTenant } from '@/hooks/useTenant';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { studioHasCardAccount, studioHasNoWayToBePaid } from '@shared/providerPairing';
import { useStudioCardSwitch } from '@/features/pay-direct/useStudioCardSwitch';
import { NO_PAY_WAYS } from '@/features/pay-direct/payDirectService';
import { useSavedUndo } from '@/components/ui/saved-undo';

/** Where "How clients can pay you" sits, for links from Home. */
export const PAY_WAYS_ANCHOR = 'how-clients-pay';
export const PAY_WAYS_SETTINGS_PATH = `/admin/settings/payments#${PAY_WAYS_ANCHOR}`;

/**
 * Settings › Online payments › "How clients can pay you" (owner, 22–23 Nov 2026): one card
 * per way (Bit, PayPal, bank transfer, cash, cheque) with an on/off switch; its details show only
 * while it is on; "What your client sees" follows the switches. For EVERY studio: clients
 * see these ways wherever they pay (classes, bookings, class cards, the shop, /pay links,
 * photos). The "Card in the photo shop" switch shows only when the photo shop is on.
 *
 * "Card (online)" (owner yes, 24 Dec 2026; release card_switch): one switch for the whole
 * studio (tenants.takes_cards), shown when the studio has a card account. The photo shop's own
 * card setting becomes "Also in the photo shop" under it and only shows while it is on, so the
 * two can never disagree. The rule itself is cardPaymentOffered. Card off and no other way on:
 * a polite, closable ask to add Bit or bank details (never blocks the save).
 *
 * PayPal (owner yes, 24 Dec 2026; release paypal): the studio's own PayPal.Me link. Clients
 * open it with the amount filled in, then send a screenshot, as for Bit. Shown once released,
 * or to a studio that already has it on.
 *
 * Your own ways (owner, 29 Dec 2026; release own_pay_ways): up to 5 ways the studio names
 * itself (Zelle, Venmo, Wise …), each with what clients need to pay it and a tick to ask for
 * a payment screenshot (OwnPayWaysFields).
 */
export function PayWaysSetting() {
  const photoShop = usePhotoShopEnabled();
  return photoShop ? <PayWaysWithPhotoShopCard /> : <PayWaysForm />;
}

/** Studios with the photo shop also choose whether photo orders take card. */
function PayWaysWithPhotoShopCard() {
  const { defaults, save } = useStudioPhotoShopDefaults();
  return (
    <PayWaysForm
      photoShopCard={{
        loaded: defaults.data ? defaults.data.card_payments === true : null,
        save: (on: boolean) => save.mutateAsync({ card_payments: on }),
      }}
    />
  );
}

function PayWaysForm({
  photoShopCard,
}: {
  photoShopCard?: { loaded: boolean | null; save: (on: boolean) => Promise<void> };
}) {
  const { t } = useTranslation();
  const id = useId();
  const tenant = useTenant();
  const isReleased = useIsReleased();
  const cardSwitchShown = isReleased('card_switch') && studioHasCardAccount(tenant?.payment_provider);
  const studioCards = useStudioCardSwitch();
  const { ways: stored, save: saveWays } = useStudioPayWays();
  const [card, setCard] = useState(false);
  const [takesCards, setTakesCards] = useState(true);
  const [askClosed, setAskClosed] = useState(false);
  const bitRef = useRef<HTMLDivElement>(null);
  const bankRef = useRef<HTMLDivElement>(null);
  const [bit, setBit] = useState(false);
  const [bitPhone, setBitPhone] = useState('');
  const [paypalOn, setPaypalOn] = useState(false);
  const [paypal, setPaypal] = useState('');
  const [bankOn, setBankOn] = useState(false);
  const [bank, setBank] = useState('');
  const [cashOn, setCashOn] = useState(false);
  const [cash, setCash] = useState('');
  const [chequeOn, setChequeOn] = useState(false);
  const [cheque, setCheque] = useState('');
  const [ownOn, setOwnOn] = useState(false);
  const [ownWays, setOwnWays] = useState<OwnWayDraft[]>([]);
  // Prefill: an empty Bit number starts from the business phone (Settings › Legal documents).
  const { data: legal } = useTenantLegalProfile();
  const businessPhone = bitPhoneInput((legal?.profile?.phone ?? '').trim()).trim();
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [cardLoaded, setCardLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const savedUndo = useSavedUndo();

  useEffect(() => {
    if (stored.data && !loaded) {
      setBit(stored.data.accepts_bit === true);
      setBitPhone(stored.data.bit_phone ?? '');
      setPaypalOn(stored.data.accepts_paypal === true);
      setPaypal(stored.data.paypal_me ? payPalMeText(stored.data.paypal_me) : '');
      setBankOn(stored.data.accepts_bank === true);
      setBank(stored.data.bank_details ?? '');
      setCashOn(stored.data.accepts_cash === true);
      setCash(stored.data.cash_instructions ?? '');
      setChequeOn(stored.data.accepts_cheque === true);
      setCheque(stored.data.cheque_instructions ?? '');
      setOwnOn(stored.data.accepts_own === true);
      setOwnWays((stored.data.own_ways ?? []).map((w) => ({ id: w.id, name: w.name, details: w.details ?? '', proof: w.proof })));
      setLoaded(true);
    }
  }, [stored.data, loaded]);

  useEffect(() => {
    if (!dirty) setTakesCards(studioCards.on);
  }, [studioCards.on, dirty]);

  useEffect(() => {
    if (photoShopCard && photoShopCard.loaded !== null && !cardLoaded) {
      setCard(photoShopCard.loaded);
      setCardLoaded(true);
    }
  }, [photoShopCard, cardLoaded]);

  const kept = useKeptTyping({
    key: 'pay-ways',
    // Never the bank details; and the switches save on their own (toggleSwitch).
    values: { bitPhone, paypal, cash, cheque, ownWays },
    restore: (v) => {
      setBitPhone(v.bitPhone);
      setPaypal(v.paypal);
      setCash(v.cash);
      setCheque(v.cheque);
      if (Array.isArray(v.ownWays)) setOwnWays(v.ownWays);
    },
    ready: loaded,
  });

  const onSave = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await saveWays.mutateAsync({
        accepts_bit: bit,
        bit_phone: shownBitPhone.trim() || null,
        accepts_paypal: paypalOn,
        paypal_me: paypalName,
        accepts_bank: bankOn,
        bank_details: bank.trim().slice(0, PAY_DETAILS_MAX) || null,
        accepts_cash: cashOn,
        cash_instructions: cash.trim().slice(0, PAY_DETAILS_MAX) || null,
        accepts_cheque: chequeOn,
        cheque_instructions: cheque.trim().slice(0, PAY_DETAILS_MAX) || null,
        accepts_own: ownOn,
        own_ways: ownWaysToSave(ownWays),
      });
      if (photoShopCard) await photoShopCard.save(card);
      if (cardSwitchShown && takesCards !== studioCards.on) await studioCards.save(takesCards);
      kept.done();
      setSaved(true);
      setDirty(false);
    } catch (e) {
      setSaveError(friendlyError(e, t));
    } finally {
      setSaving(false);
    }
  };

  const shownBitPhone = bitPhone || (bit ? businessPhone : '');
  const paypalName = payPalMeName(paypal);
  const paypalShown = isReleased('paypal') || stored.data?.accepts_paypal === true;
  // The studio's own ways (Zelle, Venmo …; owner, 29 Dec 2026), once released or already on.
  const ownShown = isReleased('own_pay_ways') || stored.data?.accepts_own === true;

  /**
   * Each on/off switch saves the moment it is tapped (owner, 27 Dec 2026: a switch must never
   * wait for a Save button that can be missed). Only the switch is saved, with the details as
   * they were last saved (an empty Bit number takes the prefilled business phone). Details being
   * typed still wait for Save. Undo puts the switch back.
   */
  const latest = useRef(stored.data);
  latest.current = stored.data;
  const saveSwitch = async (kind: SwitchKind, on: boolean) => {
    if (kind === 'studio_card') return studioCards.save(on);
    if (kind === 'photo_card') return photoShopCard?.save(on);
    // Read when it is saved, so Undo keeps details saved in the meantime.
    const base = latest.current ?? NO_PAY_WAYS;
    const values = { ...base, [`accepts_${kind}`]: on };
    if (kind === 'bit' && on && !base.bit_phone && shownBitPhoneFor(true)) values.bit_phone = shownBitPhoneFor(true);
    if (kind === 'paypal' && on && !base.paypal_me && paypalName) values.paypal_me = paypalName;
    if (kind === 'own' && on && (base.own_ways ?? []).length === 0) values.own_ways = ownWaysToSave(ownWays);
    await saveWays.mutateAsync(values);
  };
  const shownBitPhoneFor = (on: boolean) => (bitPhone || (on ? businessPhone : '')).trim() || null;
  const setterOf = (kind: SwitchKind) =>
    ({ studio_card: setTakesCards, photo_card: setCard, bit: setBit, paypal: setPaypalOn, bank: setBankOn, cash: setCashOn, cheque: setChequeOn, own: setOwnOn })[kind];
  const toggleSwitch = (kind: SwitchKind) => async (on: boolean) => {
    const set = setterOf(kind);
    set(on);
    setSaveError(null);
    try {
      await saveSwitch(kind, on);
      savedUndo.show(async () => {
        set(!on);
        await saveSwitch(kind, !on);
      });
    } catch (e) {
      set(!on);
      setSaveError(friendlyError(e, t));
    }
  };

  const touch = <T,>(setter: (v: T) => void) => (v: T) => { setSaved(false); setDirty(true); setter(v); };
  // What clients will see: the same rule as the server (Bit needs its phone, bank its details).
  const previewWays: PayDirectWay[] = [
    ...(bit && shownBitPhone.trim() ? [{ method: 'bit' as const, details: shownBitPhone.trim() }] : []),
    ...(paypalShown && paypalOn && paypalName ? [{ method: 'paypal' as const, details: paypalName }] : []),
    ...(bankOn && bank.trim() ? [{ method: 'bank' as const, details: bank.trim() }] : []),
    ...(cashOn ? [{ method: 'cash' as const, details: cash.trim() || null }] : []),
    ...(chequeOn ? [{ method: 'cheque' as const, details: cheque.trim() || null }] : []),
    ...(ownShown && ownOn ? ownWaysForPreview(ownWays) : []),
  ];
  // The studio switch (when shown) as the admin has it now, and the photo shop line under it.
  const studioCardOn = cardSwitchShown ? takesCards : true;
  const photoCardOn = Boolean(photoShopCard) && studioCardOn && card;
  const noWay =
    cardSwitchShown &&
    studioHasNoWayToBePaid({ paymentProvider: tenant?.payment_provider, takesCards }, previewWays.length);
  /** "Add Bit" / "Add bank transfer": switch it on and take the admin to its details. */
  const addWay = (way: 'bit' | 'bank') => {
    void toggleSwitch(way)(true);
    window.setTimeout(() => (way === 'bit' ? bitRef : bankRef).current?.querySelector<HTMLElement>('input, textarea')?.focus(), 0);
  };

  return (
    <section id={PAY_WAYS_ANCHOR} className="max-w-2xl space-y-4" aria-labelledby={`${id}-title`}>
      <KeptTyping kept={kept} />
      <div className="space-y-1">
        <h2 id={`${id}-title`} className="text-lg font-semibold text-foreground">{t('settings.photo_shop.pay_direct_title')}</h2>
        <p className="text-sm text-muted-foreground">{t('settings.photo_shop.pay_direct_intro')}</p>
      </div>
      <div className="space-y-3">
        {cardSwitchShown ? (
          <PayWay id={`${id}-studio-card`} icon={CreditCard} label={t('settings.card_switch.label')}
            hint={t('settings.card_switch.hint')} on={takesCards} onToggle={toggleSwitch('studio_card')}>
            {photoShopCard && (
              <div className="flex items-start gap-3 border-t border-dashed pt-3">
                <div className="min-w-0 flex-1">
                  <label htmlFor={`${id}-card`} className="block cursor-pointer font-medium text-foreground">
                    {t('settings.card_switch.photo_shop')}
                  </label>
                  <p id={`${id}-card-hint`} className="text-sm text-muted-foreground">{t('settings.card_switch.photo_shop_hint')}</p>
                </div>
                <Switch id={`${id}-card`} checked={card} onCheckedChange={toggleSwitch('photo_card')} aria-describedby={`${id}-card-hint`} />
              </div>
            )}
          </PayWay>
        ) : (
          photoShopCard && (
            <PayWay id={`${id}-card`} icon={CreditCard} label={t('settings.photo_shop.way_card')}
              hint={t('settings.photo_shop.card_payments_hint')} on={card} onToggle={toggleSwitch('photo_card')} />
          )
        )}
        {noWay && !askClosed && (
          <div role="note" className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-4 text-sm">
            <p>{t('settings.card_switch.ask')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" size="sm" onClick={() => addWay('bit')}>{t('settings.card_switch.add_bit')}</Button>
              <Button variant="outline" size="sm" onClick={() => addWay('bank')}>{t('settings.card_switch.add_bank')}</Button>
              <Button variant="ghost" size="sm" onClick={() => setAskClosed(true)}>{t('settings.card_switch.not_now')}</Button>
            </div>
          </div>
        )}
        <div ref={bitRef}><PayWay id={`${id}-bit`} icon={Smartphone} label={t('settings.photo_shop.accepts_bit')}
          hint={t('settings.photo_shop.bit_hint')} on={bit} onToggle={toggleSwitch('bit')}>
          <label htmlFor={`${id}-bit-phone`} className="block text-sm font-medium">{t('settings.photo_shop.bit_phone')}</label>
          <Input id={`${id}-bit-phone`} type="tel" dir="ltr" autoComplete="tel" inputMode="tel" className="max-w-xs"
            placeholder={t('settings.photo_shop.bit_phone_placeholder')} aria-describedby={`${id}-bit-note`}
            value={shownBitPhone} onChange={(e) => touch(setBitPhone)(bitPhoneInput(e.target.value))} />
          <p id={`${id}-bit-note`} className="text-xs text-muted-foreground">
            {!shownBitPhone.trim()
              ? t('settings.photo_shop.bit_phone_missing')
              : !bitPhone && businessPhone
                ? t('settings.photo_shop.bit_phone_prefilled')
                : ''}
          </p>
        </PayWay></div>
        {paypalShown && (
          <PayWay id={`${id}-paypal`} icon={Wallet} label={t('settings.photo_shop.accepts_paypal')}
            hint={t('settings.photo_shop.paypal_hint')} on={paypalOn} onToggle={toggleSwitch('paypal')}>
            <label htmlFor={`${id}-paypal-me`} className="block text-sm font-medium">{t('settings.photo_shop.paypal_me')}</label>
            <Input id={`${id}-paypal-me`} type="url" dir="ltr" inputMode="url" autoComplete="off" className="max-w-sm"
              maxLength={PAYPAL_ME_MAX + 40} placeholder={t('settings.photo_shop.paypal_placeholder')}
              aria-describedby={`${id}-paypal-note`} aria-invalid={paypal.trim() !== '' && !paypalName}
              value={paypal} onChange={(e) => touch(setPaypal)(e.target.value)} />
            <p id={`${id}-paypal-note`} className="text-xs text-muted-foreground">
              {!paypal.trim()
                ? t('settings.photo_shop.paypal_missing')
                : !paypalName
                  ? t('settings.photo_shop.paypal_invalid')
                  : t('settings.photo_shop.paypal_note')}
            </p>
            {paypalName && (
              <a href={payPalMeUrl(paypalName)} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-2 hover:underline">
                {t('settings.photo_shop.paypal_test')}
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
          </PayWay>
        )}
        <div ref={bankRef}><PayWay id={`${id}-bank`} icon={Landmark} label={t('settings.photo_shop.accepts_bank')}
          hint={t('settings.photo_shop.bank_hint')} on={bankOn} onToggle={toggleSwitch('bank')}>
          <label htmlFor={`${id}-bank-details`} className="block text-sm font-medium">{t('settings.photo_shop.bank_details')}</label>
          <Textarea id={`${id}-bank-details`} rows={4} maxLength={PAY_DETAILS_MAX}
            placeholder={t('settings.photo_shop.bank_details_placeholder')} aria-describedby={`${id}-bank-note`}
            value={bank} onChange={(e) => touch(setBank)(e.target.value)} />
          <p id={`${id}-bank-note`} className="text-xs text-muted-foreground">
            {bank.trim() ? '' : t('settings.photo_shop.bank_details_missing')}
          </p>
        </PayWay></div>
        <PayWay id={`${id}-cash`} icon={Banknote} label={t('settings.photo_shop.accepts_cash')}
          hint={t('settings.photo_shop.cash_hint')} on={cashOn} onToggle={toggleSwitch('cash')}>
          <label htmlFor={`${id}-cash-text`} className="block text-sm font-medium">{t('settings.photo_shop.cash_instructions')}</label>
          <Input id={`${id}-cash-text`} maxLength={PAY_DETAILS_MAX} placeholder={t('settings.photo_shop.cash_placeholder')}
            value={cash} onChange={(e) => touch(setCash)(e.target.value)} />
        </PayWay>
        <PayWay id={`${id}-cheque`} icon={FileText} label={t('settings.photo_shop.accepts_cheque')}
          hint={t('settings.photo_shop.cheque_hint')} on={chequeOn} onToggle={toggleSwitch('cheque')}>
          <label htmlFor={`${id}-cheque-text`} className="block text-sm font-medium">{t('settings.photo_shop.cheque_instructions')}</label>
          <Input id={`${id}-cheque-text`} maxLength={PAY_DETAILS_MAX} placeholder={t('settings.photo_shop.cheque_placeholder')}
            value={cheque} onChange={(e) => touch(setCheque)(e.target.value)} />
        </PayWay>
        {ownShown && (
          <PayWay id={`${id}-own`} icon={Plus} label={t('settings.photo_shop.own_ways')}
            hint={t('settings.photo_shop.own_ways_hint')} on={ownOn}
            onToggle={(on) => {
              // Switched on with none yet: one empty way to fill in straight away.
              if (on && ownWays.length === 0) setOwnWays([{ id: 'w1', name: '', details: '', proof: true }]);
              void toggleSwitch('own')(on);
            }}>
            <OwnPayWaysFields ways={ownWays} onChange={touch(setOwnWays)} />
          </PayWay>
        )}
      </div>
      <ClientPreview
        card={cardSwitchShown ? studioCardOn : photoCardOn}
        ways={previewWays}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          isLoading={saving}
          disabled={stored.isLoading}
          onClick={() => void onSave()}
        >
          {t('common.save')}
        </Button>
        <span aria-live="polite" className="text-sm">
          {saved ? (
            <span className="inline-flex items-center gap-1 font-medium text-green-800">
              <Check className="h-4 w-4" aria-hidden="true" />
              {t('settings.photo_shop.pay_saved')}
            </span>
          ) : dirty ? (
            <span className="text-muted-foreground">{t('settings.photo_shop.unsaved')}</span>
          ) : ''}
        </span>
      </div>
      {savedUndo.node}
      {saveError && <p role="alert" className="text-sm text-error">{saveError}</p>}
    </section>
  );
}

type SwitchKind = 'studio_card' | 'photo_card' | 'bit' | 'paypal' | 'bank' | 'cash' | 'cheque' | 'own';

/** One way to pay: a card with its icon, name, what it means, an on/off switch, and its details while on. */
function PayWay({
  id,
  icon: Icon,
  label,
  hint,
  on,
  onToggle,
  children,
}: {
  id: string;
  icon: LucideIcon;
  label: string;
  hint: string;
  on: boolean;
  onToggle: (on: boolean) => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className={`rounded-lg border p-4 transition-colors ${on ? 'border-primary bg-primary/5' : 'border-gray-200 bg-white'}`}>
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${on ? 'bg-primary text-white' : 'bg-gray-100 text-gray-600'}`}>
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className="block cursor-pointer text-base font-semibold text-foreground">{label}</label>
          <p id={`${id}-hint`} className="text-sm text-muted-foreground">{hint}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span aria-hidden="true" className={`text-sm font-medium ${on ? 'text-foreground' : 'text-muted-foreground'}`}>
            {on ? t('settings.photo_shop.on') : t('settings.photo_shop.off')}
          </span>
          <Switch id={id} checked={on} onCheckedChange={onToggle} aria-describedby={`${id}-hint`} />
        </div>
      </div>
      {on && children && <div className="mt-3 space-y-1 sm:ps-[3.25rem]">{children}</div>}
    </div>
  );
}

/** "What your client sees": the ways that are on, worded as on the client's payment page. */
function ClientPreview({ card, ways }: { card: boolean; ways: PayDirectWay[] }) {
  const { t } = useTranslation();
  const headingId = useId();
  const P = 'pages.client_portal.photo_shop';
  const proof = ways.some((w) => methodAsksForProof(w.method, ways));
  return (
    <section aria-labelledby={headingId} className="rounded-lg border border-dashed border-gray-300 bg-gray-50 p-4">
      <h3 id={headingId} className="mb-2 flex items-center gap-2 text-sm font-semibold text-foreground">
        <Eye className="h-4 w-4" aria-hidden="true" />
        {t('settings.photo_shop.preview_title')}
      </h3>
      <div className="space-y-2 rounded-md border border-gray-200 bg-white p-3 text-sm text-gray-800">
        <p className="font-medium">{t(`${P}.payment_choose`)}</p>
        {!card && ways.length === 0 ? (
          <p>{t(`${P}.pay_cash`)}</p>
        ) : (
          <ul className="space-y-2">
            {card && <li className="font-medium">{t(`${P}.pay_card`)}</li>}
            {ways.map((w) => (
              <li key={w.method}>
                <p className="font-medium">{payWaysLabel(t, [w.method], ways)}</p>
                {w.method === 'bit' && w.details && <p dir="auto">{t(`${P}.bit_to`, { phone: w.details })}</p>}
                {w.method === 'paypal' && w.details && <p dir="ltr" className="text-start">{payPalMeText(w.details)}</p>}
                {w.method !== 'bit' && w.method !== 'paypal' && w.details && <p className="whitespace-pre-line" dir="auto">{w.details}</p>}
              </li>
            ))}
          </ul>
        )}
        {proof && <p className="text-xs text-gray-600">{t('settings.photo_shop.preview_proof')}</p>}
      </div>
    </section>
  );
}
