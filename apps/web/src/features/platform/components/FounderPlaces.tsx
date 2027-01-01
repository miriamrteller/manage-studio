import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { PhoneList } from '@/components/shared/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  addFounderPlace,
  fetchBookableSetupCall,
  endFounderPlace,
  fetchFounderOffer,
  fetchFounderPlaces,
  founderPlaceLink,
  inviteFounders,
  placeRefusal,
  saveFounderFreeUntil,
  saveFounderOffer,
  setFounderPlaceFreeUntil,
  type FounderOffer,
  type FounderPlace,
} from '@/features/platform/services/founderService';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { fetchFounderStep } from '@/features/platform/services/founderPriceService';
import { formatCurrency, formatDate, formatCalendarDay, localeFor } from '@shared/format';
import { tenantOrigin } from '@/lib/tenantUrl';
import { buildFounderInvitation, founderCallLink } from '@shared/founderInvitation';
import { majorToMinor, minorToMajor } from '@shared/money';
import { addDaysToDay, FOUNDER_CODE_DAYS, FOUNDER_CODE_PREFIX, FOUNDER_EMAIL_PARAM, founderYearAgorot, PLATFORM_HQ_SUBDOMAIN } from '@shared/platformPlan';
import { STUDIO_TIME_ZONE, studioDate } from '@shared/studioTime';

/**
 * Platform → Billing, "Founder places" (owner, 28 and 29 Dec 2026): the founder price and how many
 * places there are, and one code for each email the owner types. "Send invitations" emails only
 * people who agreed to OpalSwift's emails; for anyone else the owner copies the link. A studio never
 * sees any of this but its own price.
 */
export function FounderPlaces() {
  const { t } = useTranslation();
  const offer = useQuery({ queryKey: queryKeys.platformFounderOffer(), queryFn: fetchFounderOffer });
  return (
    <section className="space-y-4" aria-labelledby="founder-places-title">
      <h2 id="founder-places-title" className="text-lg font-semibold">{t('platform_billing.founder_title')}</h2>
      {offer.isError && <p role="alert" className="text-sm text-destructive">{t('platform_billing.founder_load_failed')}</p>}
      {offer.isSuccess && (
        <>
          <Offer key={JSON.stringify(offer.data)} offer={offer.data} />
          {offer.data && <Invite offer={offer.data} />}
          {offer.data && <Places />}
        </>
      )}
    </section>
  );
}

function useRefresh() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: queryKeys.platformFounderOffer() }),
      qc.invalidateQueries({ queryKey: queryKeys.platformFounderPlaces() }),
    ]);
}

function useMoney() {
  const { i18n } = useTranslation();
  return (agorot: number) => formatCurrency(agorot, 'ILS', i18n.language);
}

/** A refused place in its own words; anything else in the usual ones. */
function usePlaceError() {
  const { t } = useTranslation();
  return (error: unknown) => {
    const refusal = placeRefusal(error);
    return refusal ? t(`platform_billing.${refusal}`) : friendlyError(error, t);
  };
}

/** The price and the number of places: one line, with a small form behind "Change". */
function Offer({ offer }: { offer: FounderOffer | null }) {
  const { t, i18n } = useTranslation();
  const money = useMoney();
  const refresh = useRefresh();
  const [open, setOpen] = useState(!offer);
  const [monthly, setMonthly] = useState(offer ? String(minorToMajor(offer.monthly_agorot)) : '');
  const [places, setPlaces] = useState(offer ? String(offer.places) : '');
  // A day that has passed no longer applies to new places, so it isn't brought back to block Save.
  const savedFreeUntil = offer?.free_until && offer.free_until > studioDate() ? offer.free_until : '';
  const [freeUntil, setFreeUntil] = useState(savedFreeUntil);
  const kept = useKeptTyping({
    key: 'founder-offer',
    values: { monthly, places, freeUntil },
    restore: (v) => {
      setMonthly(v.monthly);
      setPlaces(v.places);
      setFreeUntil(v.freeUntil ?? '');
      setOpen(true);
    },
  });
  const today = studioDate();
  const freeUntilOk = freeUntil === '' || freeUntil > today;
  const ready = Number(monthly) > 1 && /^\d+$/.test(places) && freeUntilOk;
  const save = useMutation({
    mutationFn: async () => {
      await saveFounderOffer({ monthly_agorot: majorToMinor(Number(monthly)), places: Number(places) });
      if (savedFreeUntil !== freeUntil) await saveFounderFreeUntil(freeUntil || null);
    },
    onSuccess: () => {
      kept.done();
      return refresh();
    },
  });
  const field = (id: 'price' | 'places', value: string, set: (v: string) => void) => (
    <label className="block text-sm font-medium" htmlFor={`founder-${id}`}>
      {t(`platform_billing.founder_${id}`)}
      <input
        id={`founder-${id}`}
        type="number"
        min={0}
        dir="ltr"
        className="mt-1 w-full border border-border rounded px-3 py-2"
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
  return (
    <div className="space-y-3">
      {offer && (
        <p className="text-sm text-muted-foreground">
          {t(offer.free_call ? 'platform_billing.founder_summary_call' : 'platform_billing.founder_summary', {
            places: offer.places,
            used: offer.used,
            price: money(offer.monthly_agorot),
            year: money(founderYearAgorot(offer.monthly_agorot)),
          })}{' '}
          {savedFreeUntil && <>{t('platform_billing.founder_summary_free', { day: formatCalendarDay(savedFreeUntil, localeFor(i18n.language)) })} </>}
          {!open && (
            <button type="button" className="underline" onClick={() => setOpen(true)}>{t('platform_billing.founder_change')}</button>
          )}
        </p>
      )}
      {offer && !offer.free_call && <p className="text-sm">{t('platform_billing.founder_no_call')}</p>}
      {open && (
        <form
          className="max-w-lg space-y-3"
          noValidate
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (ready) save.mutate();
          }}
        >
          <KeptTyping kept={kept} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {field('price', monthly, setMonthly)}
            {field('places', places, setPlaces)}
          </div>
          <p className="text-sm text-muted-foreground">{t('platform_billing.founder_price_hint')}</p>
          <div>
            <label className="block text-sm font-medium" htmlFor="founder-free-until">
              {t('platform_billing.founder_free_until')}
            </label>
            <input
              id="founder-free-until"
              type="date"
              min={addDaysToDay(today, 1)}
              className="mt-1 w-44 border border-border rounded px-3 py-2"
              value={freeUntil}
              aria-describedby="founder-free-until-hint"
              onChange={(e) => setFreeUntil(e.target.value)}
            />
            <p id="founder-free-until-hint" className="text-sm text-muted-foreground">{t('platform_billing.founder_free_until_hint')}</p>
            {!freeUntilOk && <p role="alert" className="text-sm text-destructive">{t('platform_features.free_until.later_day')}</p>}
          </div>
          {save.isError && <p role="alert" className="text-sm text-destructive">{friendlyError(save.error, t)}</p>}
          <Button type="submit" variant="outline" disabled={!ready || save.isPending} isLoading={save.isPending}>
            {t('platform_billing.founder_save')}
          </Button>
        </form>
      )}
    </div>
  );
}

/** The addresses typed, once each, and the first one that isn't an address. */
export function parseEmails(text: string): { emails: string[]; bad: string | null } {
  const parts = text.split(/[\s,;]+/).map((p) => p.trim().toLowerCase()).filter(Boolean);
  return { emails: [...new Set(parts)], bad: parts.find((p) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p)) ?? null };
}

function Invite({ offer }: { offer: FounderOffer }) {
  const { t } = useTranslation();
  const refresh = useRefresh();
  const placeError = usePlaceError();
  // HQ's email about a new studio links here with its address (?founder_email=), filled in for the owner.
  const [text, setText] = useState(() => new URLSearchParams(window.location.search).get(FOUNDER_EMAIL_PARAM)?.trim() ?? '');
  const [lastDay, setLastDay] = useState(() => addDaysToDay(studioDate(), FOUNDER_CODE_DAYS));
  const [preview, setPreview] = useState(false);
  const { emails, bad } = parseEmails(text);
  const kept = useKeptTyping({
    key: 'founder-invite',
    values: { text, lastDay },
    restore: (v) => {
      setText(v.text);
      setLastDay(v.lastDay);
    },
  });

  // Every address gets its place first, so what is shown after a refusal is what was made.
  const go = useMutation({
    mutationFn: async (how: 'send' | 'copy') => {
      const ids: string[] = [];
      try {
        for (const email of emails) ids.push(await addFounderPlace(email, lastDay));
        if (how === 'copy') {
          const made = (await fetchFounderPlaces()).filter((p) => ids.includes(p.id));
          await navigator.clipboard.writeText(
            made.length === 1 ? founderPlaceLink(made[0].code) : made.map((p) => `${p.email}: ${founderPlaceLink(p.code)}`).join('\n'),
          );
          return t('platform_billing.founder_links_copied', { count: made.length });
        }
        const results = Object.values(await inviteFounders(ids));
        const count = (r: string) => results.filter((x) => x === r).length;
        return [
          count('sent') > 0 && t('platform_billing.founder_sent', { count: count('sent') }),
          count('no_consent') > 0 && t('platform_billing.founder_no_consent', { count: count('no_consent') }),
          count('failed') > 0 && t('platform_billing.founder_failed', { count: count('failed') }),
        ].filter(Boolean).join(' ');
      } finally {
        await refresh();
      }
    },
    onSuccess: () => {
      kept.done();
      setText('');
    },
  });
  const ready = emails.length > 0 && !bad && lastDay !== '' && !go.isPending;

  return (
    <form
      className="space-y-3"
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (ready) go.mutate('send');
      }}
    >
      <KeptTyping kept={kept} />
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <label className="block text-sm font-medium" htmlFor="founder-emails">
          {t('platform_billing.founder_emails')}
          <textarea
            id="founder-emails"
            dir="ltr"
            rows={3}
            autoComplete="off"
            className="mt-1 w-full border border-border rounded px-3 py-2"
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-describedby={bad ? 'founder-emails-bad' : undefined}
          />
          {bad && text.trim().length > 3 && /\s$/.test(text) && (
            <span id="founder-emails-bad" className="block text-sm font-normal text-destructive">{t('platform_billing.founder_bad_email', { email: bad })}</span>
          )}
        </label>
        <div className="space-y-3">
          <label className="block text-sm font-medium" htmlFor="founder-last-day">
            {t('platform_billing.founder_last_day')}
            <input
              id="founder-last-day"
              type="date"
              min={studioDate()}
              className="mt-1 w-full border border-border rounded px-3 py-2"
              value={lastDay}
              onChange={(e) => setLastDay(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={!ready} isLoading={go.isPending && go.variables === 'send'}>{t('platform_billing.founder_send')}</Button>
            <Button type="button" variant="outline" onClick={() => setPreview(true)}>{t('platform_billing.founder_see')}</Button>
            <Button type="button" variant="outline" disabled={!ready} isLoading={go.isPending && go.variables === 'copy'} onClick={() => go.mutate('copy')}>
              {t('platform_billing.founder_copy_instead')}
            </Button>
          </div>
        </div>
      </div>
      {go.isSuccess && <p role="status" className="text-sm">{go.data}</p>}
      {go.isError && <p role="alert" className="text-sm text-destructive">{placeError(go.error)}</p>}
      <p className="rounded bg-muted p-3 text-sm">{t('platform_billing.founder_consent_note')}</p>
      {preview && <InvitationPreview offer={offer} lastDay={lastDay || studioDate()} onClose={() => setPreview(false)} />}
    </form>
  );
}

/** Stands in for the founder's own address in "See the email first". */
const PREVIEW_EMAIL = 'you@example.com';

/** "See the email first": the very email that is sent, with an example code. */
function InvitationPreview({ offer, lastDay, onClose }: { offer: FounderOffer; lastDay: string; onClose: () => void }) {
  const { t } = useTranslation();
  const code = `${FOUNDER_CODE_PREFIX}-7K2M9Q`;
  // A new place is given with the soft step saved on Founders (founder_place_keeps_step).
  const step = useQuery({ queryKey: queryKeys.platformFounderStep(), queryFn: fetchFounderStep });
  const call = useQuery({ queryKey: queryKeys.platformSetupCallBookable(), queryFn: fetchBookableSetupCall });
  const email = buildFounderInvitation({
    code,
    monthlyAgorot: offer.monthly_agorot,
    step: step.data ?? null,
    freeCall: offer.free_call,
    callUrl: founderCallLink(tenantOrigin(PLATFORM_HQ_SUBDOMAIN), call.data, {
      email: PREVIEW_EMAIL,
      code,
    }),
    callMinutes: call.data?.duration_mins ?? null,
    lastDay,
    freeUntil: offer.free_until && offer.free_until > studioDate() ? offer.free_until : null,
    signUpUrl: founderPlaceLink(code),
    senderDetails: 'OpalSwift',
    unsubscribeUrl: '#',
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('platform_billing.founder_preview')}</DialogTitle>
        </DialogHeader>
        <p className="text-sm">{t('platform_billing.founder_preview_subject', { subject: email.subject })}</p>
        <iframe title={t('platform_billing.founder_preview')} sandbox="" srcDoc={email.html} className="mt-2 h-[60vh] w-full rounded border bg-white" />
      </DialogContent>
    </Dialog>
  );
}

function Places() {
  const { t } = useTranslation();
  const places = useQuery({ queryKey: queryKeys.platformFounderPlaces(), queryFn: fetchFounderPlaces });
  if (places.isError) return <p role="alert" className="text-sm text-destructive">{t('platform_billing.founder_load_failed')}</p>;
  if (!places.data?.length) return null;
  return (
    <PhoneList className="overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead>
          <tr className="border-b border-border">
            {(['email', 'code', 'invitation', 'studio', 'free_until', 'call', 'actions'] as const).map((c) => (
              <th key={c} scope="col" className="py-2 pe-4 text-start">
                {c === 'actions' ? <span className="sr-only">{t('platform_billing.founder_col_actions')}</span> : t(`platform_billing.founder_col_${c}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {places.data.map((p) => <PlaceRow key={p.id} place={p} />)}
        </tbody>
      </table>
    </PhoneList>
  );
}

function PlaceRow({ place: p }: { place: FounderPlace }) {
  const { t, i18n } = useTranslation();
  const locale = localeFor(i18n.language);
  const refresh = useRefresh();
  const placeError = usePlaceError();
  const [note, setNote] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const again = useMutation({
    mutationFn: async () => (await inviteFounders([p.id]))[p.id],
    onSuccess: async (result) => {
      setNote(t(`platform_billing.founder_row_${result ?? 'failed'}`));
      await refresh();
    },
  });
  const end = useMutation({ mutationFn: () => endFounderPlace(p.id), onSuccess: refresh });
  const copy = () => void navigator.clipboard.writeText(founderPlaceLink(p.code)).then(() => setNote(t('platform_billing.founder_copied')));
  const waiting = p.running && p.studio === 'none';
  const error = again.error ?? end.error;

  return (
    <tr className="border-b border-border">
      <td className="py-2 pe-4"><bdi dir="ltr" className="[overflow-wrap:anywhere]">{p.email}</bdi></td>
      <td className="py-2 pe-4"><bdi dir="ltr" className="whitespace-nowrap font-mono">{p.code}</bdi></td>
      <td className="py-2 pe-4">
        {!p.running ? (
          <Badge variant="secondary">{t('platform_billing.founder_ended')}</Badge>
        ) : (
          <>
            <Badge variant={p.invited_at ? 'success' : 'secondary'}>{t(p.invited_at ? 'platform_billing.founder_invited' : 'platform_billing.founder_not_invited')}</Badge>
            {waiting && <span className="block text-xs text-muted-foreground">{t('platform_billing.founder_until', { day: formatCalendarDay(p.last_day, locale) })}</span>}
          </>
        )}
      </td>
      <td className="py-2 pe-4">
        {!p.running ? (
          <Badge variant="secondary">{t('platform_billing.founder_free_again')}</Badge>
        ) : p.studio === 'none' ? '–' : (
          <>
            <Badge variant="success">{t(`platform_billing.founder_studio_${p.studio}`)}</Badge>
            {p.studio_name && <span className="block text-xs text-muted-foreground">{p.studio_name}</span>}
          </>
        )}
      </td>
      <td className="py-2 pe-4">{p.running ? <FreeUntilCell place={p} /> : '–'}</td>
      <td className="py-2 pe-4">
        {p.call === 'booked' && p.call_at ? (
          <Badge>{formatDate(p.call_at, locale, { weekday: 'short', day: 'numeric', month: 'short', year: undefined, hour: '2-digit', minute: '2-digit', timeZone: STUDIO_TIME_ZONE })}</Badge>
        ) : p.call === 'done' ? (
          <Badge variant="success">{t('platform_billing.founder_call_done')}</Badge>
        ) : p.call === 'missed' ? (
          <Badge variant="destructive">{t('platform_billing.founder_call_missed')}</Badge>
        ) : p.running && p.free_call ? (
          <Badge variant="secondary">{t('platform_billing.founder_call_none')}</Badge>
        ) : '–'}
      </td>
      <td className="py-2 pe-4">
        {!waiting ? null : ending ? (
          <div className="space-y-2">
            <p>{t('platform_billing.founder_end_sure')}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" disabled={end.isPending} isLoading={end.isPending} onClick={() => end.mutate()}>{t('platform_billing.founder_end')}</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setEnding(false)}>{t('platform_billing.founder_keep')}</Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <button type="button" className="underline" disabled={again.isPending} onClick={() => again.mutate()}>
              {t(p.invited_at ? 'platform_billing.founder_send_again' : 'platform_billing.founder_send_one')}
            </button>
            <button type="button" className="underline" onClick={copy}>{t('platform_billing.founder_copy')}</button>
            <button type="button" className="underline" onClick={() => setEnding(true)}>{t('platform_billing.founder_end')}</button>
          </div>
        )}
        {note && <p role="status" className="text-xs">{note}</p>}
        {error && <p role="alert" className="text-xs text-destructive">{placeError(error)}</p>}
      </td>
    </tr>
  );
}

/**
 * One place's free-until day, with Change and Clear (owner, 1 Jan 2027). For a studio that already
 * used the code, a later day moves its trial end; an earlier day or Clear never takes time back.
 */
function FreeUntilCell({ place: p }: { place: FounderPlace }) {
  const { t, i18n } = useTranslation();
  const refresh = useRefresh();
  const [editing, setEditing] = useState(false);
  const [day, setDay] = useState(p.free_until ?? '');
  const today = studioDate();
  const save = useMutation({
    mutationFn: (value: string | null) => setFounderPlaceFreeUntil(p.id, value),
    onSuccess: async () => {
      setEditing(false);
      await refresh();
    },
  });
  const id = `founder-free-until-${p.id}`;
  // A used place shows the day its studio is really free until, which Clear never shortens.
  const shown = p.studio === 'none' ? p.free_until : p.studio_free_until;
  if (editing) {
    return (
      <form
        className="space-y-1"
        noValidate
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          if (day > today) save.mutate(day);
        }}
      >
        <label className="sr-only" htmlFor={id}>{t('platform_billing.founder_col_free_until')}</label>
        <input id={id} type="date" min={addDaysToDay(today, 1)} className="w-40 border border-border rounded px-2 py-1" value={day} onChange={(e) => setDay(e.target.value)} />
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={!(day > today) || save.isPending} isLoading={save.isPending}>{t('common.save')}</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setEditing(false)}>{t('common.cancel')}</Button>
        </div>
        {save.isError && <p role="alert" className="text-xs text-destructive">{t('platform_features.free_until.save_failed')}</p>}
      </form>
    );
  }
  return (
    <div>
      <span>{shown ? formatCalendarDay(shown, localeFor(i18n.language)) : '–'}</span>
      <span className="block space-x-2 text-xs rtl:space-x-reverse">
        <button type="button" className="underline" onClick={() => setEditing(true)}>{t('platform_billing.founder_change')}</button>
        {p.free_until && (
          <button type="button" className="underline" disabled={save.isPending} onClick={() => save.mutate(null)}>{t('platform_billing.founder_free_until_clear')}</button>
        )}
      </span>
      {p.studio !== 'none' && (p.free_until || shown) && <span className="block text-xs text-muted-foreground">{t('platform_billing.founder_free_until_later')}</span>}
      {save.isError && <p role="alert" className="text-xs text-destructive">{t('platform_features.free_until.save_failed')}</p>}
    </div>
  );
}
