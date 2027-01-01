import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { Button } from '@/components/ui/button';
import { answerSetupOffer, fetchMySetupOffer, type MySetupOffer } from '@/services/platformPlan';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import {
  HELP_PARTS,
  PLATFORM_HELP_PART_AGOROT,
  SETUP_FEE_AGOROT,
  setupOfferChargeAgorot,
  type SetupOfferChoice,
} from '@shared/platformPlan';
import { useFormat } from './PlatformPlanSection';
import { useHelpPartText } from './PlatformHelpChoice';

/**
 * The set-up offer page (/admin/settings/setup-offer), reached only from the offer email (owner, 23 Dec
 * 2026). "Accept" in the email opens it and records the answer; it shows the price, the two
 * choices (the full set-up, or help with one part the studio doesn't have yet), what each
 * includes and the end date, and charges the saved card only when Pay is pressed. "No thanks"
 * declines in one press, then asks the optional "Did you manage on your own?".
 */
function answerFromLink(): 'accept' | 'decline' | null {
  try {
    const v = new URLSearchParams(window.location.search).get('answer');
    return v === 'accept' || v === 'decline' ? v : null;
  } catch {
    return null;
  }
}

function isOpen(o: MySetupOffer): boolean {
  return o.kind === 'offer' && (o.status === 'open' || o.status === 'accepted')
    && (!o.expires_at || Date.parse(o.expires_at) > Date.now());
}

export function SetupOffer() {
  const { t } = useTranslation();
  const f = useFormat();
  const tenant = useTenant();
  const qc = useQueryClient();
  const key = queryKeys.mySetupOffer(tenant?.id);
  const offer = useQuery({ queryKey: key, queryFn: fetchMySetupOffer });
  const [note, setNote] = useState<string | null>(null);
  const [answered, setAnswered] = useState(false);
  const fromLink = useRef(answerFromLink());
  const [choice, setChoice] = useState<SetupOfferChoice>('full');
  const parts = useHelpPartText();
  const groupId = useId();

  const answer = useMutation({
    mutationFn: async (input: { answer: 'accept' | 'decline' | 'pay'; managedAlone?: boolean; choice?: SetupOfferChoice }) => {
      const { body } = await answerSetupOffer(input.answer, { managedAlone: input.managedAlone, choice: input.choice });
      if (body?.ok === true) return;
      if (body?.code === 'declined') throw new Error(t('settings.setup_offer.card_declined'));
      if (body?.code === 'unclear') throw new Error(t('settings.setup_offer.unclear'));
      if (body?.code === 'closed') throw new Error(t('settings.setup_offer.closed'));
      if (body?.code === 'bad_choice') throw new Error(t('settings.setup_offer.bad_choice'));
      throw new Error(t('settings.setup_offer.failed'));
    },
    onSuccess: () => {
      setNote(null);
      return qc.invalidateQueries({ queryKey: key });
    },
    onError: (err: Error) => setNote(err.message),
  });

  // The email's button is the answer: record it once, when the offer is still open.
  const { mutate } = answer;
  useEffect(() => {
    const a = fromLink.current;
    if (!a || !offer.data || !isOpen(offer.data)) return;
    fromLink.current = null;
    mutate({ answer: a });
  }, [offer.data, mutate]);

  const o = offer.data;
  const price = f.money(o?.price_agorot ?? 0);
  const full = f.money(SETUP_FEE_AGOROT);
  const part = f.money(PLATFORM_HELP_PART_AGOROT);
  const owned = o?.help_parts ?? [];
  const options: Array<{ value: SetupOfferChoice; label: string; hint: string }> = [
    { value: 'full', label: t('settings.setup_offer.full_option'), hint: t('settings.setup_offer.package') },
    ...HELP_PARTS.filter((p) => !owned.includes(p)).map((p) => ({
      value: p,
      label: t('settings.setup_offer.part_option', { name: parts.name(p) }),
      hint: `${parts.hint(p)} ${t('settings.setup_offer.part_session')}`,
    })),
  ];
  return (
    <section className="mx-auto max-w-xl space-y-3 p-6" aria-labelledby="setup-offer-title">
      <h1 id="setup-offer-title" className="text-xl font-semibold">{t('settings.setup_offer.title')}</h1>
      {offer.isLoading ? null : !o ? (
        <p className="text-sm">{t('settings.setup_offer.none')}</p>
      ) : o.kind === 'refund' ? (
        <p className="text-sm">
          {o.chosen_part
            ? t('settings.setup_offer.refund_part', { price, part, amount: f.money(o.refund_agorot ?? 0) })
            : t('settings.setup_offer.refund', { price, full, amount: f.money(o.refund_agorot ?? 0) })}
        </p>
      ) : o.status === 'paid' ? (
        <p className="text-sm" role="status">{t(o.chosen_part ? 'settings.setup_offer.paid_part' : 'settings.setup_offer.paid')}</p>
      ) : o.status === 'declined' ? (
        <div className="space-y-2">
          <p className="text-sm" role="status">{t('settings.setup_offer.declined')}</p>
          {answered ? (
            <p className="text-sm text-muted-foreground" role="status">{t('settings.setup_offer.answer_thanks')}</p>
          ) : (
            <fieldset className="space-y-2">
              <legend className="text-sm">{t('settings.setup_offer.managed_question')}</legend>
              <div className="flex gap-2">
                {[true, false].map((v) => (
                  <Button
                    key={String(v)}
                    type="button"
                    variant="outline"
                    disabled={answer.isPending}
                    onClick={() => answer.mutate({ answer: 'decline', managedAlone: v }, { onSuccess: () => setAnswered(true) })}
                  >
                    {v ? t('settings.setup_offer.yes') : t('settings.setup_offer.no')}
                  </Button>
                ))}
              </div>
            </fieldset>
          )}
        </div>
      ) : !isOpen(o) ? (
        <p className="text-sm">{t('settings.setup_offer.closed')}</p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm">{t('settings.setup_offer.intro', { price })}</p>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('settings.setup_offer.choice_legend')}</legend>
            {options.map((opt) => {
              const inputId = `${groupId}-${opt.value}`;
              return (
                <div key={opt.value} className="flex items-start gap-2 text-sm min-w-0">
                  <input
                    id={inputId}
                    type="radio"
                    name={groupId}
                    className="mt-1 shrink-0"
                    checked={choice === opt.value}
                    onChange={() => setChoice(opt.value)}
                  />
                  <label htmlFor={inputId} className="min-w-0 break-words">
                    <span className="font-medium">{opt.label}</span>
                    <span className="block text-muted-foreground">{opt.hint}</span>
                  </label>
                </div>
              );
            })}
          </fieldset>
          {o.expires_at && <p className="text-sm text-muted-foreground">{t('settings.setup_offer.until', { date: f.moment(o.expires_at) })}</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={answer.isPending || o.charge_status === 'pending'}
              isLoading={answer.isPending && answer.variables?.answer === 'pay'}
              onClick={() => answer.mutate({ answer: 'pay', choice })}
            >
              {t('settings.setup_offer.pay', { price: f.money(setupOfferChargeAgorot()), last4: o.card_last4 ?? '' })}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={answer.isPending || o.charge_status === 'pending'}
              onClick={() => answer.mutate({ answer: 'decline' })}
            >
              {t('settings.setup_offer.decline')}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">{t('settings.setup_offer.pace', { price })}</p>
        </div>
      )}
      {note && <p className="text-sm text-destructive" role="alert">{note}</p>}
    </section>
  );
}
