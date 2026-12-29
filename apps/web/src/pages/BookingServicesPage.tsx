import { useState, type ReactNode } from 'react';
import { formatDuration } from '@/lib/formatDuration';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { FEATURES } from '@shared/index';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useTenant } from '@/hooks/useTenant';
import { useHasFeature } from '@/hooks/useHasFeature';
import { useEntityLabels } from '@/hooks/useEntityLabels';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Select } from '@/components/ui/select';
import {
  PRICE_DISPLAYS,
  ServicesService,
  safePriceDisplay,
  type AppointmentService,
  type PriceDisplay,
} from '@/features/scheduling/servicesService';
import {
  EMPTY_PACKAGE_BOOKING,
  PackageBookingFields,
  packageBookingToForm,
  packageTextsFromForm,
  type PackageBookingForm,
} from '@/features/scheduling/components/PackageBookingFields';
import { BookingSettingsService, DEFAULT_BOOKING_SETTINGS } from '@/features/scheduling/bookingSettingsService';
import { videoLinkToSave } from '@shared/bookingTexts';
import { formatPackagePrice } from '@/lib/formatPackagePrice';
import { useWorkModes } from '@/hooks/useWorkModes';
import { usePhotoShopEnabled } from '@/features/jobs/hooks/usePhotoShop';
import { friendlyError } from '@/lib/userError';
import { majorToMinor, minorToMajor } from '@shared/money';
import { currencyOf } from '@shared/currency';
import { DEFAULT_CURRENCY } from '@shared/currency';
import { packageBookingMode } from '@shared/packageBooking';
import { USUAL_DEPOSIT_PERCENT } from '@shared/jobPayments';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';

import { queryKeys } from '@/lib/queryKeys';
/** A new package from Ask OpalSwift: every field optional and still editable. */
export interface PackagePrefill {
  name?: string;
  /** Price in major units, e.g. "1200". */
  price?: string;
  durationHours?: string;
}

function packageFormFromPrefill(prefill: PackagePrefill, currency: string): ServiceFormState {
  const price = Number(prefill.price);
  const hours = Number(prefill.durationHours);
  return {
    ...EMPTY_FORM,
    currency,
    name: prefill.name ?? '',
    ...(Number.isFinite(price) && price >= 0 ? { price_major: price } : {}),
    ...(Number.isFinite(hours) && hours > 0 ? { duration_mins: Math.round(hours * 60) } : {}),
  };
}

interface ServiceFormState {
  id: string | null;
  name: string;
  duration_mins: number;
  price_major: number;
  currency: string;
  location: string;
  is_public: boolean;
  photos_included: number;
  online_booking: boolean;
  price_display: PriceDisplay;
  deposit_percent: number;
  /** How clients book this package (projects studios). */
  booking_mode: 'book' | 'quote';
  /** Booked at a time: pay the deposit when booking (true) or the full price (false). */
  pay_deposit: boolean;
  /** Video link, question, names per language, letting an unpaid time go. */
  booking: PackageBookingForm;
}

const EMPTY_FORM: ServiceFormState = {
  id: null,
  name: '',
  duration_mins: 60,
  price_major: 0,
  currency: DEFAULT_CURRENCY,
  location: '',
  is_public: true,
  photos_included: 0,
  online_booking: true,
  price_display: 'show',
  deposit_percent: USUAL_DEPOSIT_PERCENT,
  booking_mode: 'quote',
  pay_deposit: false,
  booking: EMPTY_PACKAGE_BOOKING,
};

export default function BookingServicesPage() {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const { hasAnyFeature, isLoading: gateLoading } = useHasFeature();
  // The same check as the Packages tab (navigationConfig): Projects or Appointments.
  const canManage = hasAnyFeature([FEATURES.billing.quotes, FEATURES.scheduling.adminBooking]);
  const { labels } = useEntityLabels();
  const itemWord = i18n.language === 'en' ? labels.offering.singular.toLowerCase() : labels.offering.singular;
  const photoShop = usePhotoShopEnabled();
  // Deposits belong to quotes (Projects). The online switch only matters for instant booking,
  // which the Book page uses when the studio takes Appointments and not Projects (shoot requests).
  const { projects, appointments } = useWorkModes();
  const instantBooking = appointments && !projects;
  // Projects studios choose per package: pick a time, or ask for a quote (owner, 22 Dec 2026).
  const isReleased = useIsReleased();
  const chooseMode = projects && appointments && isReleased('package_booking_mode');
  // Packages booked at a time can take a deposit when booking (owner, 22 Dec 2026, step 3).
  const depositAtBooking = isReleased('booking_deposit');
  // Video link, a question, names per language, unpaid times let go (owner, 29 Dec 2026).
  const bookingMore = isReleased('booking_more');
  const { data: bookingSettings } = useQuery({
    queryKey: queryKeys.bookingSettings(tenant?.id),
    queryFn: () => BookingSettingsService.getSettings(tenant as never),
    enabled: !!tenant?.id && canManage && bookingMore,
  });

  const [form, setForm] = useState<ServiceFormState | null>(null);
  // Ask OpalSwift's "Fill it in for me" lands here with a new package filled in; the admin saves it.
  const location = useLocation();
  const newPackage = (location.state as { newPackage?: PackagePrefill } | null)?.newPackage ?? null;
  const [prefillKey, setPrefillKey] = useState<string | null>(null);
  /** The open form was filled in by Ask OpalSwift: kept apart from a package added by hand. */
  const [filledIn, setFilledIn] = useState(false);
  if (newPackage && prefillKey !== location.key) {
    setPrefillKey(location.key);
    setFilledIn(true);
    setForm(packageFormFromPrefill(newPackage, tenant?.currency || EMPTY_FORM.currency));
  }
  // Kept per package, so opening another one, or leaving, never drops this one.
  const kept = useKeptTyping({
    key: form ? `package:${form.id ?? (filledIn ? `filled:${prefillKey}` : 'new')}` : null,
    values: form,
    restore: setForm,
  });
  const [saving, setSaving] = useState(false);
  const [linkInvalid, setLinkInvalid] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; msg: string } | null>(null);

  const servicesQuery = useQuery({
    queryKey: queryKeys.appointmentServices(tenant?.id),
    queryFn: async () => {
      if (!tenant?.id) return [];
      return ServicesService.list(tenant as never);
    },
    enabled: !!tenant?.id && canManage,
  });

  function startAdd() {
    setStatus(null);
    setLinkInvalid(false);
    setFilledIn(false);
    setForm({ ...EMPTY_FORM, currency: tenant?.currency || EMPTY_FORM.currency });
  }

  function startEdit(svc: AppointmentService) {
    setStatus(null);
    if (form?.id === svc.id) return;
    setLinkInvalid(false);
    setForm({
      id: svc.id,
      name: svc.name,
      duration_mins: svc.duration_mins || 60,
      price_major: minorToMajor(svc.price_minor),
      currency: svc.currency,
      location: svc.location ?? '',
      is_public: svc.is_public,
      photos_included: svc.photos_included,
      online_booking: svc.online_booking,
      price_display: svc.price_display,
      deposit_percent: svc.deposit_percent ?? USUAL_DEPOSIT_PERCENT,
      // Starts on what the package does today (owner, 22 Dec 2026).
      booking_mode: packageBookingMode(svc, projects) === 'quote' ? 'quote' : 'book',
      pay_deposit: svc.booking_deposit,
      booking: packageBookingToForm(svc),
    });
  }

  function patchForm(patch: Partial<ServiceFormState>) {
    setForm((prev) => (prev ? { ...prev, ...patch } : prev));
  }

  /** The package is booked at a time online, so it can take a deposit when booking. */
  function choosesPayment(f: ServiceFormState): boolean {
    if (!depositAtBooking) return false;
    if (chooseMode) return f.booking_mode === 'book';
    return instantBooking && f.online_booking;
  }

  /** The package is booked at a time online: the video link, the question and unpaid times. */
  function bookedAtATime(f: ServiceFormState): boolean {
    if (!bookingMore) return false;
    if (chooseMode) return f.booking_mode === 'book';
    return instantBooking && f.online_booking;
  }

  async function handleSave() {
    if (!tenant?.id || !form) return;
    const atATime = bookedAtATime(form);
    const videoLink = videoLinkToSave(form.booking.video_link);
    if (atATime && form.booking.video_link.trim() && !videoLink) {
      setLinkInvalid(true);
      return;
    }
    setSaving(true);
    setStatus(null);
    const showsPay = choosesPayment(form);
    const showsDeposit = projects || (showsPay && form.pay_deposit);
    try {
      const input = {
        name: form.name.trim(),
        duration_mins: form.duration_mins,
        price_minor: majorToMinor(form.price_major),
        currency: form.currency,
        location: form.location.trim() || null,
        is_public: form.is_public,
        price_display: form.price_display,
        ...(instantBooking ? { online_booking: form.online_booking } : {}),
        ...(chooseMode
          ? form.booking_mode === 'quote'
            ? { quote_request: true }
            : { quote_request: false, online_booking: true }
          : {}),
        ...(showsPay ? { booking_deposit: form.pay_deposit } : {}),
        ...(showsDeposit
          ? { deposit_percent: Math.min(100, Math.max(0, Math.round(form.deposit_percent || 0))) }
          : {}),
        ...(atATime
          ? {
              video_link: videoLink,
              booking_texts: packageTextsFromForm(form.booking),
              release_unpaid: form.booking.release_unpaid,
            }
          : {}),
        ...(photoShop ? { photos_included: Math.max(0, Math.floor(form.photos_included || 0)) } : {}),
      };
      if (form.id) {
        await ServicesService.update(tenant as never, form.id, input);
      } else {
        await ServicesService.create(tenant as never, input);
      }
      kept.done();
      setForm(null);
      setStatus({ kind: 'ok', msg: t('scheduling.services.saved') });
      await servicesQuery.refetch();
    } catch (e) {
      setStatus({ kind: 'error', msg: friendlyError(e, t) });
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(id: string) {
    if (!tenant?.id) return;
    if (!window.confirm(t('scheduling.services.remove_confirm'))) return;
    try {
      await ServicesService.remove(tenant as never, id);
      setStatus({ kind: 'ok', msg: t('scheduling.services.removed') });
      await servicesQuery.refetch();
    } catch (e) {
      setStatus({ kind: 'error', msg: friendlyError(e, t) });
    }
  }

  if (!gateLoading && !canManage) {
    // Reached only by an old link: the Packages tab is hidden for this studio.
    return (
      <div className="max-w-3xl space-y-2 p-2">
        <h1 className="text-3xl font-bold">{labels.offering.plural}</h1>
        <p className="text-gray-600">{t('scheduling.diary.not_used')}</p>
      </div>
    );
  }

  const services = servicesQuery.data ?? [];

  return (
    <div className="max-w-3xl space-y-6 p-2">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold">{labels.offering.plural}</h1>
          <p className="text-gray-600">{t('scheduling.services.packages_on_book_page')}</p>
        </div>
        {!form && (
          <Button variant="primary" data-tour="packages-add" onClick={startAdd}>
            {t('scheduling.services.add_named', { item: itemWord })}
          </Button>
        )}
      </header>

      {status && (
        <div
          className={`rounded-md border p-3 text-sm ${
            status.kind === 'ok'
              ? 'border-green-200 bg-green-50 text-green-700'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
          role={status.kind === 'error' ? 'alert' : 'status'}
        >
          {status.msg}
        </div>
      )}

      <section className="space-y-3">
        {services.length === 0 && !servicesQuery.isLoading && (
          <p className="text-gray-500">{t('scheduling.services.none_named', { item: itemWord })}</p>
        )}
        {services.map((svc) => (
          <div
            key={svc.id}
            className="card flex items-center justify-between gap-3 border border-gray-200 p-4"
          >
            <div className="min-w-0">
              <p className="truncate font-medium">{svc.name}</p>
              <p className="text-sm text-gray-500">
                {[
                  formatDuration(svc.duration_mins, i18n.language),
                  formatPackagePrice(t, svc.price_minor, svc.price_display, currencyOf(svc.currency), i18n.language),
                  projects && svc.deposit_percent !== null
                    ? t('scheduling.services.deposit_list', { percent: svc.deposit_percent })
                    : null,
                  instantBooking && (!svc.online_booking || svc.price_display === 'on_request')
                    ? t('scheduling.services.enquiry_only')
                    : null,
                  chooseMode ? t(`scheduling.services.mode_${packageBookingMode(svc, projects)}_short`) : null,
                  depositAtBooking && svc.booking_deposit && packageBookingMode(svc, projects) === 'book'
                    ? t('scheduling.services.pay_deposit_short', { percent: svc.deposit_percent ?? USUAL_DEPOSIT_PERCENT })
                    : null,
                  svc.video_link ? t('scheduling.services.video_short') : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button variant="outline" size="sm" onClick={() => startEdit(svc)}>
                {t('common.edit')}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => handleRemove(svc.id)}>
                {t('scheduling.services.remove')}
              </Button>
            </div>
          </div>
        ))}
      </section>

      {form ? (
        <section className="card space-y-4 border border-gray-200 p-4">
          <KeptTyping kept={kept} />
          <h2 className="text-lg font-semibold">
            {form.id ? t('scheduling.services.edit_named', { item: itemWord }) : t('scheduling.services.add_named', { item: itemWord })}
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label={t('scheduling.services.name')}>
              <Input value={form.name} onChange={(e) => patchForm({ name: e.target.value })} />
            </Field>
            <Field label={t('scheduling.services.price')}>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={form.price_major}
                onChange={(e) => patchForm({ price_major: Number(e.target.value) })}
              />
            </Field>
            {(projects || (choosesPayment(form) && form.pay_deposit)) && (
              <Field label={t('scheduling.services.deposit_percent')} hint={t('scheduling.services.deposit_percent_hint')}>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  inputMode="numeric"
                  value={form.deposit_percent}
                  onChange={(e) => patchForm({ deposit_percent: Number(e.target.value) })}
                />
              </Field>
            )}
            <Field label={t('scheduling.services.duration')}>
              <Input
                type="number"
                min={5}
                value={form.duration_mins}
                onChange={(e) => patchForm({ duration_mins: Number(e.target.value) })}
              />
            </Field>
            <Field label={t('scheduling.services.price_display')}>
              <Select
                value={form.price_display}
                onChange={(e) => patchForm({ price_display: safePriceDisplay(e.target.value) })}
              >
                {PRICE_DISPLAYS.map((d) => (
                  <option key={d} value={d}>
                    {t(`scheduling.price_display.${d}`)}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {chooseMode && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{t('scheduling.services.how_clients_book')}</legend>
              {(['book', 'quote'] as const).map((mode) => (
                <label key={mode} className="flex items-start gap-2 rounded-md border border-gray-200 p-3">
                  <input
                    type="radio"
                    name="booking_mode"
                    className="mt-1"
                    checked={form.booking_mode === mode}
                    onChange={() => patchForm({ booking_mode: mode })}
                  />
                  <span className="text-sm font-medium">
                    {t(`scheduling.services.mode_${mode}`)}
                    <small className="block text-sm font-normal text-gray-500">{t(`scheduling.services.mode_${mode}_hint`)}</small>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          {instantBooking && (
            <div className="space-y-1">
              <label className="flex items-center gap-2">
                <Checkbox
                  checked={form.online_booking}
                  onCheckedChange={(c) => patchForm({ online_booking: Boolean(c) })}
                />
                <span className="text-sm font-medium">{t('scheduling.services.online_booking')}</span>
              </label>
              <p className="text-sm text-gray-500">{t('scheduling.services.online_booking_hint')}</p>
            </div>
          )}
          {choosesPayment(form) && (
            <fieldset className="space-y-2" data-testid="booking-pay">
              <legend className="text-sm font-medium">{t('scheduling.services.pay_when_booking')}</legend>
              {([false, true] as const).map((deposit) => (
                <label key={String(deposit)} className="flex items-start gap-2 rounded-md border border-gray-200 p-3">
                  <input
                    type="radio"
                    name="pay_deposit"
                    className="mt-1"
                    checked={form.pay_deposit === deposit}
                    onChange={() => patchForm({ pay_deposit: deposit })}
                  />
                  <span className="text-sm font-medium">
                    {t(deposit ? 'scheduling.services.pay_deposit' : 'scheduling.services.pay_full')}
                    <small className="block text-sm font-normal text-gray-500">
                      {t(deposit ? 'scheduling.services.pay_deposit_hint' : 'scheduling.services.pay_full_hint')}
                    </small>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          {bookedAtATime(form) && (
            <PackageBookingFields
              form={form.booking}
              linkInvalid={linkInvalid}
              holdMinutes={(bookingSettings ?? DEFAULT_BOOKING_SETTINGS).hold_expiry_mins}
              onChange={(patch) => {
                if ('video_link' in patch) setLinkInvalid(false);
                setForm((prev) => (prev ? { ...prev, booking: { ...prev.booking, ...patch } } : prev));
              }}
            />
          )}
          <details className="rounded-md border border-gray-200 p-3">
            <summary className="cursor-pointer text-sm font-medium">{t('studio_setup.filled_for_you')}</summary>
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label={t('scheduling.services.location')}>
                <Input
                  value={form.location}
                  onChange={(e) => patchForm({ location: e.target.value })}
                />
              </Field>
              {photoShop && (
                <Field label={t('scheduling.services.photos_included')}>
                  <Input
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={form.photos_included}
                    onChange={(e) => patchForm({ photos_included: Number(e.target.value) })}
                  />
                </Field>
              )}
            </div>
            <label className="mt-3 flex items-center gap-2">
              <Checkbox
                checked={form.is_public}
                onCheckedChange={(c) => patchForm({ is_public: Boolean(c) })}
              />
              <span className="text-sm font-medium">{t('scheduling.services.is_public')}</span>
            </label>
          </details>
          <div className="flex gap-2">
            <Button
              variant="primary"
              isLoading={saving}
              disabled={!form.name.trim() || form.duration_mins <= 0}
              onClick={handleSave}
            >
              {t('scheduling.services.save')}
            </Button>
            <Button variant="ghost" onClick={() => setForm(null)}>
              {t('scheduling.services.cancel')}
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium text-gray-700">{label}</span>
      {children}
      {hint && <span className="block text-xs text-gray-500">{hint}</span>}
    </label>
  );
}
