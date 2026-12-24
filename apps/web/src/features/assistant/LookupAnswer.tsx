import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { formatCurrency, formatDate, localeFor } from '@shared/format';
import { currencyOf } from '@shared/currency';
import { owedTotalMinor } from '@shared/owed';
import { PERSON_LOOKUPS, type PersonRef, type StudioLookup } from '@shared/studioLookups';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { useFinanceSummary } from '@/features/finance-admin/hooks/useFinanceSummary';
import { useOwed } from '@/features/finance-admin/hooks/useOwed';
import { personPagePath } from '@/features/people/lib/personPagePath';
import { AskForPaymentDialog } from '@/features/ask-payment/AskForPaymentDialog';
import { incomeRange, useLastPayment, usePeopleBasics } from './askAboutStudio';

/** How many owing clients the answer names before "and N more". */
const OWES_SHOWN = 5;

/**
 * "Ask OpalSwift about your studio": the answer to a lookup, written by the app from the
 * studio's own records, with the admin's own sign-in, using the same hooks as the pages it
 * links to (Owed to you, Finance, the client's page). Nothing here changes or sends anything:
 * "Ask for a payment" only opens the dialog with the client chosen; the admin presses Send.
 */
export function LookupAnswer({
  lookup,
  refs,
  onLeave,
}: {
  lookup: StudioLookup;
  refs: readonly PersonRef[];
  onLeave: () => void;
}) {
  const { t } = useTranslation();
  const ref = lookup.person ? refs.find((r) => r.n === lookup.person) ?? null : null;
  const [picked, setPicked] = useState<string | null>(ref && ref.ids.length === 1 ? ref.ids[0] : null);

  let body;
  if (PERSON_LOOKUPS.has(lookup.kind)) {
    if (!ref || ref.ids.length === 0) body = <p dir="auto">{t('assistant.studio.who')}</p>;
    else if (!picked) body = <WhichPerson personRef={ref} onPick={setPicked} />;
    else if (lookup.kind === 'contact') body = <Contact personId={picked} onLeave={onLeave} />;
    else body = <PersonMoney personId={picked} onLeave={onLeave} />;
  } else if (lookup.kind === 'who_owes') body = <WhoOwes onLeave={onLeave} />;
  else body = <Income lookup={lookup} onLeave={onLeave} />;

  return <div className="space-y-2 rounded-lg bg-gray-50 p-2 text-sm">{body}</div>;
}

function Loading({ failed }: { failed: boolean }) {
  const { t } = useTranslation();
  return failed ? (
    <p role="alert" className="text-red-700">{t('assistant.studio.failed')}</p>
  ) : (
    <p className="text-gray-600">{t('assistant.studio.loading')}</p>
  );
}

function FromRecords() {
  const { t } = useTranslation();
  return <p className="text-xs text-gray-600">{t('assistant.studio.from_records')}</p>;
}

/** Two or more clients match the name: ask politely which one (owner rule, 24 Dec 2026). */
function WhichPerson({ personRef, onPick }: { personRef: PersonRef; onPick: (id: string) => void }) {
  const { t } = useTranslation();
  const people = usePeopleBasics(personRef.ids);
  if (!people.data) return <Loading failed={people.isError} />;
  return (
    <div className="space-y-2">
      <p dir="auto">{t('assistant.studio.which', { count: people.data.length, typed: personRef.typed })}</p>
      <div className="flex flex-col gap-1">
        {people.data.map((p) => (
          <Button key={p.id} type="button" size="sm" variant="outline" className="justify-start" onClick={() => onPick(p.id)}>
            <span dir="auto">
              {p.name}
              {(p.email || p.phone) && <span className="text-gray-600"> · {p.email ?? p.phone}</span>}
            </span>
          </Button>
        ))}
      </div>
    </div>
  );
}

function PersonMoney({ personId, onLeave }: { personId: string; onLeave: () => void }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const [asking, setAsking] = useState(false);
  const people = usePeopleBasics([personId]);
  const owed = useOwed({ personId });
  const last = useLastPayment(personId);
  const person = people.data?.[0];
  if (!person || owed.isLoading || last.isLoading) return <Loading failed={people.isError || !!owed.error || last.isError} />;
  const money = (minor: number, currency?: string) => formatCurrency(minor, currency ?? currencyOf(tenant?.currency), i18n.language);
  const day = (iso: string) => formatDate(iso, localeFor(i18n.language));
  const client = owed.clients[0];
  const lastPayment = last.data;

  return (
    <div className="space-y-2">
      <p dir="auto">
        {client && client.totalMinor > 0
          ? t('assistant.studio.money_owes', { name: person.name, amount: money(client.totalMinor, client.currency) })
          : lastPayment
            ? t('assistant.studio.money_paid', {
                name: person.name,
                amount: money(lastPayment.amountMinor, lastPayment.currency),
                date: day(lastPayment.paidAt),
              })
            : t('assistant.studio.money_none', { name: person.name })}
      </p>
      {client && client.items.length > 0 && (
        <ul className="space-y-1">
          {client.items.map((item) => (
            <li key={item.key} className="flex justify-between gap-2 rounded border bg-white px-2 py-1" dir="auto">
              <span>
                {item.name} · {money(item.amountMinor, item.currency)}
              </span>
              <span className="text-xs text-gray-600">{t('assistant.studio.asked_on', { date: day(item.since) })}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Link to={personPagePath(person.id)} onClick={onLeave} className="text-primary underline underline-offset-2">
          {t('assistant.studio.open_person', { name: person.name })}
        </Link>
        {client && client.totalMinor > 0 && (
          <Button type="button" size="sm" variant="primary" onClick={() => setAsking(true)}>
            {t('ask_payment.button')}
          </Button>
        )}
      </div>
      <FromRecords />
      {asking && <AskForPaymentDialog person={{ id: person.id, name: person.name }} onClose={() => setAsking(false)} />}
    </div>
  );
}

function WhoOwes({ onLeave }: { onLeave: () => void }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const owed = useOwed();
  if (owed.isLoading || owed.error) return <Loading failed={!!owed.error} />;
  const clients = owed.clients.filter((c) => c.totalMinor > 0);
  const money = (minor: number, currency?: string) => formatCurrency(minor, currency ?? currencyOf(tenant?.currency), i18n.language);
  // The same total as Owed to you (all in the studio's currency).
  const total = owedTotalMinor(clients);
  return (
    <div className="space-y-2">
      <p dir="auto">
        {clients.length === 0
          ? t('assistant.studio.owes_none')
          : t('assistant.studio.owes', { count: clients.length, amount: money(total) })}
      </p>
      {clients.length > 0 && (
        <ul className="space-y-1">
          {clients.slice(0, OWES_SHOWN).map((c) => (
            <li key={c.personId} className="flex justify-between gap-2 rounded border bg-white px-2 py-1" dir="auto">
              <Link to={personPagePath(c.personId)} onClick={onLeave} className="text-primary underline underline-offset-2">
                {c.personName}
              </Link>
              <span>{money(c.totalMinor, c.currency)}</span>
            </li>
          ))}
          {clients.length > OWES_SHOWN && (
            <li className="text-xs text-gray-600">{t('assistant.studio.owes_more', { count: clients.length - OWES_SHOWN })}</li>
          )}
        </ul>
      )}
      <Link to="/admin/finance/owed" onClick={onLeave} className="text-primary underline underline-offset-2">
        {t('assistant.studio.open_owed')}
      </Link>
      <FromRecords />
    </div>
  );
}

function Income({ lookup, onLeave }: { lookup: StudioLookup; onLeave: () => void }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const range = incomeRange(lookup.period);
  const { summary, isLoading, error } = useFinanceSummary(range);
  if (isLoading || !summary) return <Loading failed={!!error} />;
  const period = t(`assistant.studio.period_${lookup.period}`);
  const amount = formatCurrency(summary.net_revenue_minor, currencyOf(tenant?.currency), i18n.language);
  return (
    <div className="space-y-2">
      <p dir="auto">
        {summary.payment_count === 0
          ? t('assistant.studio.income_zero', { period })
          : t('assistant.studio.income', { count: summary.payment_count, amount, period })}
      </p>
      <Link to="/admin/finance" onClick={onLeave} className="text-primary underline underline-offset-2">
        {t('assistant.studio.open_finance')}
      </Link>
      <FromRecords />
    </div>
  );
}

function Contact({ personId, onLeave }: { personId: string; onLeave: () => void }) {
  const { t } = useTranslation();
  const people = usePeopleBasics([personId]);
  const person = people.data?.[0];
  if (!person) return <Loading failed={people.isError} />;
  return (
    <div className="space-y-1">
      <p className="font-medium" dir="auto">{person.name}</p>
      {person.email && <p dir="auto">{t('assistant.studio.contact_email', { value: person.email })}</p>}
      {person.phone && <p dir="ltr" className="text-start">{t('assistant.studio.contact_phone', { value: person.phone })}</p>}
      {!person.email && !person.phone && <p dir="auto">{t('assistant.studio.contact_none', { name: person.name })}</p>}
      <Link to={personPagePath(person.id)} onClick={onLeave} className="text-primary underline underline-offset-2">
        {t('assistant.studio.open_person', { name: person.name })}
      </Link>
      <FromRecords />
    </div>
  );
}
