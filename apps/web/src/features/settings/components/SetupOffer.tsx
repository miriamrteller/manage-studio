import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { answerSetupOffer, fetchMySetupOffer, type MySetupOffer } from '@/services/platformPlan';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { SETUP_FEE_AGOROT, setupOfferChargeAgorot } from '@shared/platformPlan';
import { useFormat } from './PlatformPlanSection';

/**
 * The set-up offer page (/admin/settings/setup-offer), reached only from the offer email (owner, 23 Dec
 * 2026). "Accept" in the email opens it and records the answer; it shows the price, what's
 * included and the end date, and charges the saved card only when Pay is pressed. "No thanks"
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

  const answer = useMutation({
    mutationFn: async (input: { answer: 'accept' | 'decline' | 'pay'; managedAlone?: boolean }) => {
      const { body } = await answerSetupOffer(input.answer, input.managedAlone);
      if (body?.ok === true) return;
      if (body?.code === 'declined') throw new Error(t('settings.setup_offer.card_declined'));
      if (body?.code === 'unclear') throw new Error(t('settings.setup_offer.unclear'));
      if (body?.code === 'closed') throw new Error(t('settings.setup_offer.closed'));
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
  return (
    <section className="mx-auto max-w-xl space-y-3 p-6" aria-labelledby="setup-offer-title">
      <h1 id="setup-offer-title" className="text-xl font-semibold">{t('settings.setup_offer.title')}</h1>
      {offer.isLoading ? null : !o ? (
        <p className="text-sm">{t('settings.setup_offer.none')}</p>
      ) : o.kind === 'refund' ? (
        <p className="text-sm">{t('settings.setup_offer.refund', { price, full, amount: f.money(o.refund_agorot ?? 0) })}</p>
      ) : o.status === 'paid' ? (
        <p className="text-sm" role="status">{t('settings.setup_offer.paid')}</p>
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
          <p className="text-sm">{t('settings.setup_offer.intro', { price, full })}</p>
          <p className="text-sm">{t('settings.setup_offer.package')}</p>
          {o.expires_at && <p className="text-sm text-muted-foreground">{t('settings.setup_offer.until', { date: f.moment(o.expires_at) })}</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={answer.isPending || o.charge_status === 'pending'}
              isLoading={answer.isPending && answer.variables?.answer === 'pay'}
              onClick={() => answer.mutate({ answer: 'pay' })}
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
        </div>
      )}
      {note && <p className="text-sm text-destructive" role="alert">{note}</p>}
    </section>
  );
}
