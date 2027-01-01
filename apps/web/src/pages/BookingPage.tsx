import { useEffect, useMemo, useRef, useState } from 'react';
import { localeFor } from '@shared/format';
import { formatDuration } from '@/lib/formatDuration';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTenant } from '@/hooks/useTenant';
import { useWorkModes } from '@/hooks/useWorkModes';
import { useEntityLabels } from '@/hooks/useEntityLabels';
import { languageOf } from '@shared/i18n/languages';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useFillWhenEmpty, useSignedInPrefill } from '@/hooks/useSignedInPrefill';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { BookingCalendar } from '@/features/scheduling/components/BookingCalendar';
import { NoTimesLeft } from '@/features/scheduling/components/NoTimesLeft';
import { SlotPicker } from '@/features/scheduling/components/SlotPicker';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { enquirePath } from '@/lib/enquirePath';
import { packageBookingMode } from '@shared/packageBooking';
import { BookingService, type AvailableSlot, type BookableOffering } from '@/features/scheduling/bookingService';
import { useIsNarrowViewport } from '@/features/scheduling/hooks/useIsNarrowViewport';
import { cn } from '@/lib/utils';
import { formatPackagePrice } from '@/lib/formatPackagePrice';
import { PrivacyNotice } from '@/components/PrivacyNotice';
import { EmailPurposeHint } from '@/components/EmailPurposeHint';
import { ShootRequestForm } from '@/features/scheduling/components/ShootRequestForm';
import { friendlyError } from '@/lib/userError';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';
import { currencyOf } from '@shared/currency';
import { bookingQuestionIn, packageLineIn, packageNameIn } from '@shared/bookingTexts';
import { readBookingPrefill } from '@shared/bookingLink';
import { BookingCancelRule } from '@/features/scheduling/components/BookingCancelRule';

import { queryKeys } from '@/lib/queryKeys';
function formatWhen(slot: AvailableSlot, language: string): string {
  const start = new Date(slot.starts_at);
  const date = start.toLocaleDateString(localeFor(language), {
    timeZone: STUDIO_TIME_ZONE,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const time = start.toLocaleTimeString(localeFor(language), {
    timeZone: STUDIO_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return `${date} · ${time}`;
}

export default function BookingPage() {
  const { t, i18n } = useTranslation();
  const { offeringId: offeringParam } = useParams<{ offeringId?: string }>();
  const tenant = useTenant();
  // Projects ticked: clients send a request and get a quote (owner: the feature set decides, not the business type).
  const { projects: takesRequests, classes: teachesClasses } = useWorkModes();
  const { classLabels } = useEntityLabels();
  const navigate = useNavigate();
  const isNarrow = useIsNarrowViewport();
  // Pick a day, pick a time (Diary and bookings plan, phase 1). Until it reaches this studio,
  // the month calendar stays.
  const isReleased = useIsReleased();
  const dayPicker = isReleased('easy_booking');
  // The question and details beside the times on a computer (owner, 29 Dec 2026, drawing 3).
  const sideBySide = dayPicker && !isNarrow && isReleased('booking_more');
  const subdomain = tenant?.subdomain ?? '';
  const detailsRef = useRef<HTMLElement>(null);

  const [selectedOffering, setSelectedOffering] = useState<string | null>(null);
  // The picked time belongs to the package it was picked for: choosing another package
  // shows no time. Worked out here, never cleared from an effect, because an effect runs
  // after the screen is drawn and could wipe a time picked in between.
  const [picked, setPicked] = useState<{ offeringId: string | null; slot: AvailableSlot } | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  // A link made for one person (a founder place, "Let them book again free") carries their name,
  // email and code after the #, which never reaches a server.
  // It goes first: the code works only with that email.
  const [prefill] = useState(() => readBookingPrefill(window.location.hash));
  useFillWhenEmpty(prefill.name, setName);
  useFillWhenEmpty(prefill.email, setEmail);
  // Signed in: start from what OpalSwift already knows (only empty fields; still editable).
  const known = useSignedInPrefill();
  useFillWhenEmpty(known.name, setName);
  useFillWhenEmpty(known.email, setEmail);
  useFillWhenEmpty(known.phone, setPhone);
  // The answer belongs to the package it was picked for.
  const [answer, setAnswer] = useState<{ offeringId: string; index: number } | null>(null);
  // The package is in the address, and the picked time may be gone by then: only the details are
  // kept. What a link or a signed-in client's own details filled in is not typing: it is kept as ''.
  const kept = useKeptTyping({
    // Each personal link has its own: what someone typed before never replaces the email its code is for.
    key: prefill.email ? `booking:${prefill.email}` : 'booking',
    values: {
      name: name === (prefill.name || known.name) ? '' : name,
      email: email === (prefill.email || known.email) ? '' : email,
      phone: phone === known.phone ? '' : phone,
    },
    restore: (v) => {
      setName(v.name || prefill.name || known.name);
      setEmail(v.email || prefill.email || known.email);
      setPhone(v.phone || known.phone);
    },
    thisVisitOnly: true,
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invalidDeepLink, setInvalidDeepLink] = useState(false);

  const offeringsQuery = useQuery<BookableOffering[]>({
    queryKey: queryKeys.bookableOfferings(subdomain),
    queryFn: () => BookingService.listBookableOfferings(subdomain),
    enabled: !!subdomain,
  });

  // Each package says how clients book it (owner, 22 Dec 2026): pick a time, ask for a quote, or
  // send an enquiry. One rule, in @shared/packageBooking.
  const reader = languageOf(i18n.language);
  const { offerings, quotable, enquireOnly } = useMemo(() => {
    // Each package under its name in the reader's language.
    const all = (offeringsQuery.data ?? []).map((o) => ({ ...o, name: packageNameIn(o, reader) }));
    const modeOf = (o: BookableOffering) => packageBookingMode(o, takesRequests);
    return {
      offerings: all.filter((o) => modeOf(o) === 'book'),
      quotable: all.filter((o) => modeOf(o) === 'quote'),
      enquireOnly: all.filter((o) => modeOf(o) === 'enquire'),
    };
  }, [offeringsQuery.data, takesRequests, reader]);
  // A link to a package that takes quote requests opens the request form with it chosen.
  const requestFor = offeringParam && quotable.some((o) => o.id === offeringParam) ? offeringParam : null;
  const priceText = (o: BookableOffering) =>
    formatPackagePrice(t, o.price_minor, o.price_display, currencyOf(o.currency), i18n.language);
  const activeOffering = useMemo(
    () => offerings.find((o) => o.id === selectedOffering) ?? null,
    [offerings, selectedOffering],
  );
  const queryClient = useQueryClient();
  const slot = picked && picked.offeringId === selectedOffering ? picked.slot : null;
  const setSlot = (next: AvailableSlot | null) =>
    setPicked(next ? { offeringId: selectedOffering, slot: next } : null);

  // Resolve selection from the URL once offerings load. Invalid / disabled deep
  // links fall back to the first bookable service and clean the URL.
  // A link to a package the studio no longer offers (removed, or hidden): said once, politely,
  // on whichever page the studio's packages lead to (bug 24 Dec 2026: on a studio with no
  // bookable packages it read "This studio doesn't take online bookings" and nothing more).
  const packageGone = Boolean(
    offeringParam &&
      offeringsQuery.isSuccess &&
      ![...offerings, ...quotable, ...enquireOnly].some((o) => o.id === offeringParam),
  );
  const packageGoneNote = packageGone ? (
    <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status">
      {t('scheduling.book.package_gone')}
    </p>
  ) : null;

  useEffect(() => {
    // A link to a package that can't be booked online goes to the enquiry form with it filled in.
    if (offeringParam && enquireOnly.some((o) => o.id === offeringParam)) {
      navigate(enquirePath(offeringParam), { replace: true });
      return;
    }
    if (requestFor) return;
    if (offerings.length === 0) return;

    if (offeringParam && offerings.some((o) => o.id === offeringParam)) {
      setSelectedOffering(offeringParam);
      setInvalidDeepLink(false);
      return;
    }

    if (offeringParam) {
      setInvalidDeepLink(true);
      navigate('/book', { replace: true });
    } else {
      setInvalidDeepLink(false);
    }

    setSelectedOffering((prev) =>
      prev && offerings.some((o) => o.id === prev) ? prev : offerings[0].id,
    );
  }, [offerings, enquireOnly, requestFor, offeringParam, navigate]);

  function selectOffering(id: string) {
    setSelectedOffering(id);
    setPicked(null);
    setInvalidDeepLink(false);
    navigate(`/book/${id}`, { replace: true });
  }

  const question = activeOffering ? bookingQuestionIn(activeOffering.booking_texts, reader) : null;
  const answerIndex = question && answer?.offeringId === selectedOffering ? answer.index : null;

  // After picking a slot on a phone, bring the details form into view.
  useEffect(() => {
    if (!slot || !isNarrow || !detailsRef.current) return;
    detailsRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [slot, isNarrow]);

  async function handleSubmit() {
    if (!activeOffering || !slot || !subdomain) return;
    setSubmitting(true);
    setError(null);
    try {
      const hold = await BookingService.createHold({
        subdomain,
        offeringId: activeOffering.id,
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
        answerIndex,
      });
      kept.done();
      navigate(prefill.code ? `${prepared.redirect_path}&code=${encodeURIComponent(prefill.code)}` : prepared.redirect_path);
    } catch (e) {
      setError(friendlyError(e, t));
      setSubmitting(false);
      // The time went (taken, or past the notice while they typed): show today's times again, and
      // keep everything they typed.
      if (/slot no longer available/i.test(String((e as { message?: unknown })?.message ?? ''))) {
        setSlot(null);
        void queryClient.invalidateQueries({ queryKey: queryKeys.availableSlots() });
        void queryClient.invalidateQueries({ queryKey: queryKeys.nextAvailableSlot() });
      }
    }
  }

  if (offeringsQuery.isSuccess && offerings.length === 0 && quotable.length === 0) {
    return (
      <div className="mx-auto max-w-xl space-y-2 p-6">
        <h1 className="text-3xl font-bold">{t('scheduling.book.title')}</h1>
        {packageGoneNote}
        {takesRequests ? (
          <>
            <p className="text-gray-600">{t('scheduling.book.photographer_note')}</p>
            <p>
              <Link className="underline" to="/inquire">{t('scheduling.book.photographer_enquire')}</Link>
            </p>
          </>
        ) : enquireOnly.length > 0 ? (
          <EnquireList offerings={enquireOnly} priceText={priceText} />
        ) : (
          <>
            <p className="text-gray-600">{t('scheduling.book.not_enabled')}</p>
            {/* Never a dead end: class studios point to their classes, everyone to the enquiry form. */}
            <p className="flex flex-wrap gap-x-4 gap-y-1">
              {teachesClasses && (
                <Link className="underline" to="/classes">
                  {t('pages.home.cta_classes', {
                    items: classLabels.plural.toLocaleLowerCase(languageOf(i18n.language)),
                  })}
                </Link>
              )}
              <Link className="underline" to="/inquire">{t('pages.home.cta_enquiry')}</Link>
            </p>
          </>
        )}
      </div>
    );
  }

  // Projects: the client sends a request (package + day) and the studio confirms
  // it with a quote. No slots, no booking rules, nothing charged now.
  // When nothing can be booked straight away, or the link is to one of them, that is the whole page.
  if (quotable.length > 0 && subdomain && (offerings.length === 0 || requestFor)) {
    return (
      <>
        {packageGoneNote && <div className="mx-auto max-w-xl px-6 pt-6">{packageGoneNote}</div>}
        <ShootRequestForm
          subdomain={subdomain}
          studioName={tenant?.name ?? null}
          offerings={quotable}
          initialOfferingId={requestFor}
        />
      </>
    );
  }

  // With a code in the link there may be nothing to pay.
  const continueLabel = t(prefill.code ? 'scheduling.book.continue_free' : 'scheduling.book.continue');
  const detailsValid = name.trim().length > 0 && email.trim().includes('@');
  const about = activeOffering ? packageLineIn(activeOffering.booking_texts, 'about', reader) : '';

  const detailsFields = (
    <div className="space-y-3">
      <KeptTyping kept={kept} />
      <h2 className="text-base font-semibold sm:text-lg">{t('scheduling.book.your_details')}</h2>
      <label className="block space-y-1">
        <span className="text-sm font-medium text-gray-700">{t('scheduling.book.name')}</span>
        <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
      </label>
      <label className="block space-y-1">
        <span className="text-sm font-medium text-gray-700">{t('scheduling.book.email')}</span>
        <Input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          inputMode="email"
        />
      </label>
      <EmailPurposeHint purpose="booking" className="-mt-2" />
      <label className="block space-y-1">
        <span className="text-sm font-medium text-gray-700">{t('scheduling.book.phone')}</span>
        <Input
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          autoComplete="tel"
          inputMode="tel"
        />
      </label>
    </div>
  );
  const finish = slot && (
    <>
      <p className="text-sm text-gray-600">
        {t('scheduling.book.selected_slot', { when: formatWhen(slot, i18n.language) })}
      </p>
      <p className="text-sm text-gray-500">
        {activeOffering?.release_unpaid && activeOffering.hold_expiry_mins
          ? t('scheduling.book.hold_minutes', { count: activeOffering.hold_expiry_mins })
          : t('scheduling.book.hold_note')}
      </p>
      {activeOffering && (activeOffering.price_minor ?? 0) > 0 && (
        <BookingCancelRule
          refunds={activeOffering.refund_on_client_cancel === true}
          lateCancelHours={activeOffering.late_cancel_hours}
        />
      )}
      <PrivacyNotice purpose="booking" />
      <Button
        variant="primary"
        className={cn('w-full', !sideBySide && 'sm:w-auto')}
        isLoading={submitting}
        disabled={!detailsValid}
        onClick={handleSubmit}
      >
        {continueLabel}
      </Button>
    </>
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:space-y-8 sm:p-6">
      <header>
        {/* One service: the page is about it, so its name is the heading. */}
        <h1 className="text-2xl font-bold sm:text-3xl" dir="auto">{offerings.length === 1 ? offerings[0].name : t('scheduling.book.title')}</h1>
      </header>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700" role="alert">
          {error}
        </div>
      )}

      {invalidDeepLink && (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status">
          {t('scheduling.book.invalid_service')}
        </div>
      )}

      {/* Services (capped + scroll) above calendar — pick service, then see its slots */}
      <section className="space-y-4 sm:space-y-5">
        {/* One service: nothing to choose, so its length and price are a line, then the times. */}
        {offerings.length === 1 ? (
          <p className="text-sm text-gray-700" data-testid="single-service">
            {[
              offerings[0].duration_mins ? t('scheduling.book.duration_mins', { count: offerings[0].duration_mins }) : null,
              priceText(offerings[0]),
              offerings[0].has_video_link ? t('scheduling.book.video_call') : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold sm:text-lg">{t('scheduling.book.choose_service')}</h2>
            {offerings.length > 0 && (
              <p className="text-sm text-gray-500">
                {t('scheduling.book.service_count', { count: offerings.length })}
              </p>
            )}
          </div>
          <ul
            className={cn(
              'grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3',
              // The new page shows every service; the old one kept them in a small scroll box.
              !dayPicker &&
                'max-h-[9.5rem] overflow-y-auto overscroll-contain rounded-md border border-gray-200 bg-[var(--color-bg-primary,#fff)] p-2 sm:max-h-[11rem]',
            )}
            style={dayPicker ? undefined : { scrollbarWidth: 'thin' }}
            aria-label={t('scheduling.book.choose_service')}
          >
            {offerings.map((o) => {
              const selected = selectedOffering === o.id;
              return (
                <li key={o.id}>
                  <button
                    type="button"
                    onClick={() => selectOffering(o.id)}
                    className={cn(
                      'min-h-11 w-full rounded-md border px-3 py-2.5 text-start transition',
                      selected
                        ? 'border-[var(--color-primary)] bg-[var(--color-surface-secondary)] ring-1 ring-[var(--color-primary-ink)]'
                        : 'border-gray-200 bg-white hover:border-gray-300',
                    )}
                  >
                    <div className="font-medium leading-snug">{o.name}</div>
                    <div className="text-xs text-gray-500 sm:text-sm">
                      {[
                        o.duration_mins ? formatDuration(o.duration_mins, i18n.language) : null,
                        priceText(o),
                        o.has_video_link ? t('scheduling.book.video_call') : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        )}

        {about && <p className="text-sm text-gray-600" dir="auto">{about}</p>}

        {activeOffering?.booking_closed && activeOffering.bookable_until ? (
          <NoTimesLeft offeringId={activeOffering.id} lastDay={activeOffering.bookable_until} reason="closed" />
        ) : selectedOffering && subdomain && dayPicker ? (
          <div className={cn('border-t border-gray-200 pt-4 sm:pt-5', sideBySide ? 'grid grid-cols-2 gap-x-10' : 'space-y-5')}>
            {(question || sideBySide) && (
              <div className="space-y-6">
                {question && (
                  <fieldset className="max-w-2xl space-y-2" data-testid="booking-question">
                    <legend className="mb-2 text-base font-semibold" dir="auto">{question.question}</legend>
                    {question.answers.map((text, index) => (
                      <label
                        key={index}
                        className={cn(
                          'flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border bg-white px-3 py-2.5 text-sm',
                          answerIndex === index ? 'border-[var(--color-primary)] ring-1 ring-[var(--color-primary-ink)]' : 'border-gray-200',
                        )}
                      >
                        <input
                          type="radio"
                          name="booking-answer"
                          checked={answerIndex === index}
                          onChange={() => setAnswer({ offeringId: selectedOffering, index })}
                        />
                        <span dir="auto">{text}</span>
                      </label>
                    ))}
                  </fieldset>
                )}
                {sideBySide && detailsFields}
              </div>
            )}
            <div className="space-y-6">
              <SlotPicker
                subdomain={subdomain}
                offeringId={selectedOffering}
                selectedSlot={slot}
                onSelectSlot={setSlot}
                firstDay={activeOffering?.bookable_from}
                lastDay={activeOffering?.bookable_until}
              />
              {sideBySide && slot && <div className="space-y-3">{finish}</div>}
            </div>
          </div>
        ) : selectedOffering && subdomain ? (
          <div className="space-y-2 border-t border-gray-200 pt-4 sm:pt-5">
            <h2 className="text-base font-semibold sm:text-lg">{t('scheduling.book.choose_slot')}</h2>
            <p className="text-sm text-gray-500">{t('scheduling.book.choose_slot_hint')}</p>
            {activeOffering && (
              <p className="text-sm text-gray-600">
                {t('scheduling.book.availability_for', { service: activeOffering.name })}
              </p>
            )}
            <BookingCalendar
              subdomain={subdomain}
              offeringId={selectedOffering}
              selectedSlot={slot}
              onSelectSlot={setSlot}
            />
          </div>
        ) : (
          offeringsQuery.isLoading && (
            <p className="text-sm text-gray-500">{t('common.loading')}</p>
          )
        )}
      </section>

      {quotable.length > 0 && (
        <section className="border-t border-gray-200 pt-4 sm:pt-5">
          <EnquireList
            offerings={quotable}
            priceText={priceText}
            title={t('scheduling.book.quote_title')}
            hint={t('scheduling.book.quote_hint')}
            linkLabel={t('scheduling.book.ask_quote')}
            linkTo={(id) => `/book/${id}`}
            testId="quote-packages"
          />
        </section>
      )}
      {enquireOnly.length > 0 && (
        <section className="border-t border-gray-200 pt-4 sm:pt-5">
          <EnquireList offerings={enquireOnly} priceText={priceText} />
        </section>
      )}

      {slot && !sideBySide && (
        <section ref={detailsRef} className="mx-auto max-w-xl scroll-mt-4 space-y-3">
          {detailsFields}
          {finish}
        </section>
      )}

      {/* Phone: what was picked stays in view at the bottom, with one button to carry on. */}
      {dayPicker && isNarrow && slot && activeOffering && (
        <>
          <div className="h-20" aria-hidden />
          <div
            className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3 border-t border-gray-200 bg-white px-4 py-3"
            data-testid="booking-bar"
          >
            <div className="min-w-0 text-sm">
              <div className="truncate font-semibold">{activeOffering.name}</div>
              <div className="truncate text-gray-600">{formatWhen(slot, i18n.language)}</div>
            </div>
            <Button
              variant="primary"
              className="shrink-0"
              isLoading={submitting}
              onClick={() => {
                if (detailsValid) void handleSubmit();
                else detailsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            >
              {detailsValid ? continueLabel : t('scheduling.book.your_details')}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

/** Packages that can't be booked online: each with an Enquire link that fills the package in. */
function EnquireList({
  offerings,
  priceText,
  title,
  hint,
  linkLabel,
  linkTo = enquirePath,
  testId = 'enquire-packages',
}: {
  offerings: BookableOffering[];
  priceText: (o: BookableOffering) => string | null;
  title?: string;
  hint?: string;
  linkLabel?: string;
  linkTo?: (id: string) => string;
  testId?: string;
}) {
  const { t, i18n } = useTranslation();
  return (
    <div className="space-y-2" data-testid={testId}>
      <h2 className="text-base font-semibold sm:text-lg">{title ?? t('scheduling.book.enquire_title')}</h2>
      <p className="text-sm text-gray-500">{hint ?? t('scheduling.book.enquire_hint')}</p>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {offerings.map((o) => (
          <li key={o.id} className="rounded-md border border-gray-200 bg-white px-3 py-2.5">
            <div className="font-medium leading-snug" dir="auto">{o.name}</div>
            <div className="text-xs text-gray-500 sm:text-sm">
              {[o.duration_mins ? formatDuration(o.duration_mins, i18n.language) : null, priceText(o)]
                .filter(Boolean)
                .join(' · ')}
            </div>
            <Link className="mt-1 inline-block text-sm font-medium underline" to={linkTo(o.id)}>
              {linkLabel ?? t('scheduling.book.enquire')}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
