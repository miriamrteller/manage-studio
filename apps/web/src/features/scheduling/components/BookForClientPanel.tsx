import { useRef, useId, useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { refreshClientLists } from '@/lib/clientLists';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useTenant } from '@/hooks/useTenant';
import { supabase } from '@/lib/supabase';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SlotPicker } from './SlotPicker';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { BookingCalendar } from './BookingCalendar';
import { isSlotGone, refreshOfferedTimes } from '@/features/scheduling/lib/slotGone';
import { BookingService, type AvailableSlot } from '../bookingService';
import { formatAppointmentWhen } from '../lib/formatAppointmentWhen';
import { friendlyError } from '@/lib/userError';
import { NO_CAME_FROM } from '@/features/client-sources/cameFromValue';
import { ClientSourceService } from '@/features/client-sources/clientSourceService';
import { NewClientCameFrom } from '@/features/client-sources/NewClientCameFrom';

import { queryKeys } from '@/lib/queryKeys';
import { PERSON_PHONE_SELECT, personPhoneFromRow, type PersonPhoneRow } from '@/lib/personPhone';
/** The client a booking is started for, from their own page. */
export interface BookFor {
  name: string;
  email: string | null;
  phone: string | null;
}

interface KnownClient {
  name: string;
  email: string | null;
  phone: string | null;
}

/**
 * "Book for a client" in the Diary (13 Nov 2026, fewer steps): pick the client, the service
 * and a free time, and it is booked, the same way a client books online (same slot checks,
 * same pay link, the client gets a login). The new booking then shows in the Diary with
 * "Record a payment"; the pay link can be copied and sent.
 */
export function BookForClientPanel({ onBooked, startFor = null }: { onBooked: () => void; startFor?: BookFor | null }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const subdomain = tenant?.subdomain ?? '';
  const listId = useId();
  // Pick a day, pick a time (phase 1), the same as clients see.
  const isReleased = useIsReleased();
  const dayPicker = isReleased('easy_booking');
  // Book and email the pay link in one press, the way classes work (owner, 23 Dec 2026).
  const sendLink = isReleased('ask_for_payment');
  const [open, setOpen] = useState(startFor !== null);
  const [offeringId, setOfferingId] = useState<string | null>(null);
  const [slot, setSlot] = useState<AvailableSlot | null>(null);
  const [name, setName] = useState(startFor?.name ?? '');
  const [email, setEmail] = useState(startFor?.email ?? '');
  const [phone, setPhone] = useState(startFor?.phone ?? '');
  const [cameFrom, setCameFrom] = useState(NO_CAME_FROM);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [booked, setBooked] = useState<{
    when: string;
    payUrl: string;
    emailedTo: string | null;
    /** The booking stands, but where they came from didn't save: pressing "Try again" saves it. */
    cameFromFor: string | null;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const { data: offerings = [] } = useQuery({
    queryKey: queryKeys.bookableOfferings(subdomain),
    queryFn: () => BookingService.listBookableOfferings(subdomain),
    enabled: open && !!subdomain,
  });
  // The only (or first) service is picked already.
  const chosenOffering = offeringId ?? offerings[0]?.id ?? null;

  const { data: clients = [] } = useQuery({
    queryKey: queryKeys.bookForClientPeople(tenant?.id),
    queryFn: async (): Promise<KnownClient[]> => {
      const { data, error: err } = await supabase
        .from('people')
        .select(`name, email, ${PERSON_PHONE_SELECT}`)
        .eq('tenant_id', tenant!.id)
        .not('email', 'is', null)
        .order('name');
      if (err) throw err;
      return ((data ?? []) as unknown as Array<PersonPhoneRow & { name: string; email: string | null }>).map((p) => ({
        name: p.name,
        email: p.email,
        phone: personPhoneFromRow(p),
      }));
    },
    enabled: open && !!tenant?.id,
  });
  const byName = useMemo(() => new Map(clients.map((c) => [c.name.trim().toLowerCase(), c])), [clients]);

  const filledIn = useRef<{ email: string | null; phone: string | null }>({ email: null, phone: null });
  // A known client's email and phone fill in by themselves (still editable).
  const onNameChange = (value: string) => {
    setName(value);
    const known = byName.get(value.trim().toLowerCase());
    if (known) {
      // Over an empty box, or what an earlier name filled in; never over what was typed.
      const last = filledIn.current;
      if (known.email) setEmail((now) => (!now.trim() || now === last.email ? known.email! : now));
      if (known.phone) setPhone((now) => (!now.trim() || now === last.phone ? known.phone! : now));
      filledIn.current = { email: known.email, phone: known.phone };
    }
  };

  // The time isn't kept: by then someone else may have booked it.
  const kept = useKeptTyping({
    // Started from a client's page: what was half typed for someone else stays with them.
    key: open && !booked ? (startFor ? `book-for-client:${startFor.email ?? startFor.name}` : 'book-for-client') : null,
    values: { offeringId, name, email, phone, cameFrom, filledIn: filledIn.current },
    restore: (v) => {
      setOfferingId(v.offeringId);
      setName(v.name);
      setEmail(v.email);
      setPhone(v.phone);
      setCameFrom(v.cameFrom ?? NO_CAME_FROM);
      filledIn.current = v.filledIn;
    },
  });

  const reset = () => {
    setSlot(null);
    setName('');
    setEmail('');
    setPhone('');
    setCameFrom(NO_CAME_FROM);
    filledIn.current = { email: null, phone: null };
    setError(null);
    setBooked(null);
    setCopied(false);
  };

  /** Whether where they came from is saved (or there was nothing to save). */
  async function saveCameFrom(engagementId: string): Promise<boolean> {
    try {
      const columns = await ClientSourceService.columnsForNewClient(tenant!.id, cameFrom);
      if (columns) await ClientSourceService.fillForBooking(engagementId, columns);
      return true;
    } catch {
      return false;
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!chosenOffering || !slot || !subdomain) return;
    setSubmitting(true);
    setError(null);
    try {
      const hold = await BookingService.createHold({
        subdomain,
        offeringId: chosenOffering,
        startsAt: slot.starts_at,
        endsAt: slot.ends_at,
        clientName: name.trim(),
        clientEmail: email.trim(),
        clientPhone: phone.trim() || null,
      });
      const prepared = await BookingService.prepareCheckout({
        subdomain,
        holdId: hold.hold_id,
        clientName: name.trim(),
        clientEmail: email.trim(),
        clientPhone: phone.trim() || null,
      });
      const cameFromSaved = await saveCameFrom(prepared.engagement_id);
      let emailedTo: string | null = null;
      if (sendLink) {
        // The booking stands even when the email can't go: the link is there to copy.
        emailedTo = await BookingService.emailPayLink(prepared.engagement_id).catch(() => null);
      }
      kept.done();
      setBooked({
        when: formatAppointmentWhen(slot.starts_at, i18n.language),
        payUrl: `${window.location.origin}${prepared.redirect_path}`,
        emailedTo,
        cameFromFor: cameFromSaved ? null : prepared.engagement_id,
      });
      void refreshClientLists(queryClient);
      onBooked();
    } catch (e) {
      setError(friendlyError(e, t));
      // The time is no longer offered: show the times again; what was typed stays.
      if (isSlotGone(e)) {
        setSlot(null);
        refreshOfferedTimes(queryClient);
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (!open) {
    return (
      <Button type="button" variant="primary" onClick={() => setOpen(true)}>
        {t('scheduling.diary.book_for_client')}
      </Button>
    );
  }

  if (booked) {
    return (
      <div className="card space-y-3 border border-green-200 bg-green-50 p-4" role="status">
        <p className="font-medium text-green-900">
          {t('scheduling.diary.booked_for_client', { name: name.trim(), when: booked.when })}
        </p>
        <p className="text-sm text-green-900">
          {booked.emailedTo
            ? t('scheduling.diary.pay_link_emailed', { email: booked.emailedTo })
            : t('scheduling.diary.booked_pay_hint')}
        </p>
        {booked.cameFromFor && (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-700">
            <span>{t('client_sources.booked_not_saved')}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                void saveCameFrom(booked.cameFromFor!).then((saved) => {
                  if (saved) setBooked((b) => b && { ...b, cameFromFor: null });
                });
              }}
            >
              {t('common.try_again')}
            </Button>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void navigator.clipboard?.writeText(booked.payUrl).then(() => setCopied(true));
            }}
          >
            {copied ? t('scheduling.diary.pay_link_copied') : t('scheduling.diary.copy_pay_link')}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={reset}>
            {t('scheduling.diary.book_another')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              reset();
              setOpen(false);
            }}
          >
            {t('common.close')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="card space-y-4 p-4" aria-labelledby="book-for-client-heading">
      <KeptTyping kept={kept} />
      <h2 id="book-for-client-heading" className="text-lg font-semibold">
        {t('scheduling.diary.book_for_client')}
      </h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <label htmlFor="bfc-name" className="text-sm font-medium">
            {t('scheduling.book.name')}
          </label>
          <Input
            id="bfc-name"
            list={listId}
            required
            autoComplete="off"
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
          />
          <datalist id={listId}>
            {clients.map((c) => (
              <option key={`${c.name}-${c.email}`} value={c.name} />
            ))}
          </datalist>
        </div>
        <div className="space-y-1">
          <label htmlFor="bfc-email" className="text-sm font-medium">
            {t('scheduling.book.email')}
          </label>
          <Input id="bfc-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="space-y-1">
          <label htmlFor="bfc-phone" className="text-sm font-medium">
            {t('scheduling.book.phone')}
          </label>
          <Input id="bfc-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </div>
      </div>
      <NewClientCameFrom email={email} value={cameFrom} onChange={setCameFrom} sideBySide />

      {offerings.length > 1 && (
        <div className="space-y-1">
          <label htmlFor="bfc-service" className="text-sm font-medium">
            {t('scheduling.appointments.service')}
          </label>
          <select
            id="bfc-service"
            className="block w-full rounded-md border border-gray-300 px-3 py-2 sm:w-auto"
            value={chosenOffering ?? ''}
            onChange={(e) => {
              setOfferingId(e.target.value);
              setSlot(null);
            }}
          >
            {offerings.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {chosenOffering && subdomain && dayPicker && (
        <SlotPicker subdomain={subdomain} offeringId={chosenOffering} selectedSlot={slot} onSelectSlot={setSlot} />
      )}
      {chosenOffering && subdomain && !dayPicker && (
        <BookingCalendar subdomain={subdomain} offeringId={chosenOffering} selectedSlot={slot} onSelectSlot={setSlot} />
      )}

      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={!slot || submitting}>
          {slot
            ? t(sendLink ? 'scheduling.diary.book_and_send_at' : 'scheduling.diary.book_at', {
                when: formatAppointmentWhen(slot.starts_at, i18n.language),
              })
            : t('scheduling.diary.pick_a_time')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            reset();
            setOpen(false);
          }}
        >
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}
