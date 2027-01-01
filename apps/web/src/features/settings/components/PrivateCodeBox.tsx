import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { friendlyError } from '@/lib/userError';
import { claimPrivateOffer, fetchPrivateOfferByCode } from '@/services/platformPlan';
import { forgetPrivateCode, rememberedPrivateCode, rememberPrivateCode } from '@/features/self-serve/privateOfferCode';
import { formatCurrency } from '@shared/format';
import { founderShownStep, founderYearAgorot, parsePrivateCode, PLAN_PRICE_AGOROT, PRIVATE_OFFER_PARAM } from '@shared/platformPlan';

/**
 * "I have a code" on the plan page: one line until it is pressed. A founder link opened by a studio
 * already on its trial lands here with ?offer=CODE (founder-link-trial-studio, 1 Jan 2027): the box
 * opens with the code filled in and shows that code's whole price before it is used.
 */
export function PrivateCodeBox() {
  const { t } = useTranslation();
  const tenant = useTenant();
  const qc = useQueryClient();
  // The link's code, kept in this browser so signing in on the way here doesn't lose it.
  const [linked] = useState(() => {
    rememberPrivateCode(window.location.search);
    return rememberedPrivateCode();
  });
  const [open, setOpen] = useState(linked !== null);
  const [typed, setTyped] = useState(linked ?? '');
  const [error, setError] = useState<string | null>(null);

  const claim = useMutation({
    mutationFn: async () => {
      const code = parsePrivateCode(typed);
      const answer = code ? await claimPrivateOffer(code) : 'unknown_code';
      if (answer !== 'ok') throw new Error(t(`settings.platform_plan.code_${answer}`));
    },
    onSuccess: () => {
      forgetPrivateCode();
      dropCodeFromAddress();
      return qc.invalidateQueries({ queryKey: queryKeys.myPrivateOffer(tenant?.id) });
    },
    onError: (err: Error) => setError(friendlyError(err, t)),
  });

  if (!open) {
    return (
      <button type="button" className="text-sm underline" onClick={() => setOpen(true)}>
        {t('settings.platform_plan.have_code')}
      </button>
    );
  }
  return (
    <form
      className="space-y-2"
      noValidate
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        setError(null);
        claim.mutate();
      }}
    >
      {linked && parsePrivateCode(typed) === linked && <CodePrice code={linked} />}
      <label className="block text-sm font-medium" htmlFor="private-code">{t('settings.platform_plan.code_label')}</label>
      <div className="flex flex-wrap gap-2">
        <input
          id="private-code"
          dir="ltr"
          autoComplete="off"
          className="form-input"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          aria-describedby={error ? 'private-code-error' : undefined}
        />
        <Button type="submit" variant="outline" disabled={!typed.trim() || claim.isPending} isLoading={claim.isPending}>
          {t('settings.platform_plan.code_use')}
        </Button>
      </div>
      {error && <p id="private-code-error" className="text-sm text-destructive" role="alert">{error}</p>}
    </form>
  );
}

/** What the linked code costs, in full, before it is used; or that it has ended. */
function CodePrice({ code }: { code: string }) {
  const { t, i18n } = useTranslation();
  const money = (agorot: number) => formatCurrency(agorot, 'ILS', i18n.language);
  const offer = useQuery({ queryKey: queryKeys.privateOfferByCode(code), queryFn: () => fetchPrivateOfferByCode(code) });
  if (offer.isLoading || offer.isError) return null;
  if (!offer.data) return <p className="text-sm" role="status">{t('settings.platform_plan.code_ended')}</p>;
  const step = founderShownStep(offer.data);
  return (
    <p className="rounded-lg bg-green-50 p-3 text-sm text-green-900">
      {t('settings.platform_plan.code_price', {
        price: money(offer.data.monthly_agorot),
        step: money(step.agorot ?? PLAN_PRICE_AGOROT.month),
        stepMonths: t('self_serve.months', { count: Number(step.months) || 0 }),
        normal: money(PLAN_PRICE_AGOROT.month),
        year: money(founderYearAgorot(offer.data.monthly_agorot)),
        yearNormal: money(PLAN_PRICE_AGOROT.year),
      })}
      {offer.data.free_call && <> {t('settings.platform_plan.code_free_call')}</>}
    </p>
  );
}

/** The code is used: take it out of the address, so a reload doesn't offer it again. */
function dropCodeFromAddress(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(PRIVATE_OFFER_PARAM)) return;
  url.searchParams.delete(PRIVATE_OFFER_PARAM);
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}
