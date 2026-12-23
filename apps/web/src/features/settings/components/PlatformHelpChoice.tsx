import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { buyHelpPartsLater } from '@/services/platformPlan';
import { useWorkModes } from '@/hooks/useWorkModes';
import { functionInvokeErrorMessage } from '@/lib/parseFunctionInvokeError';
import { friendlyError } from '@/lib/userError';
import { formatCurrency } from '@shared/format';
import {
  HELP_PARTS,
  HELP_TOTAL_CAP_AGOROT,
  helpPartsChargeAgorot,
  setupChargeAgorot,
  helpPartsSuggestFullSetup,
  parseHelpParts,
  PLATFORM_HELP_PART_AGOROT,
  SETUP_FEE_AGOROT,
  type HelpPart,
} from '@shared/platformPlan';
import type { WorkModes } from '@/features/settings/lib/workModes';

/**
 * Help getting started (owner, 23 Dec 2026): no help, the full set-up, or help with one part (a
 * 30-minute video session per part). Chosen with the plan payment, and also later from Your
 * OpalSwift plan (owner: every option at sign-up is also available later).
 */
export type HelpChoiceValue = { kind: 'none' | 'full' | 'part'; parts: HelpPart[] };

/** The text key of the "what you offer" part: it follows How do clients work with you. */
export function offerPartKey(modes: WorkModes): 'offer' | 'offer_classes' | 'offer_projects' | 'offer_appointments' {
  const picked = [modes.classes, modes.projects, modes.appointments].filter(Boolean).length;
  if (picked !== 1) return 'offer';
  if (modes.classes) return 'offer_classes';
  if (modes.projects) return 'offer_projects';
  return 'offer_appointments';
}

/** Each part's name and what we do in it, in the admin's language. */
export function useHelpPartText() {
  const { t } = useTranslation();
  const offerKey = offerPartKey(useWorkModes());
  const key = (part: HelpPart) => (part === 'offer' ? offerKey : part);
  return {
    name: (part: HelpPart) => t(`settings.platform_plan.part.${key(part)}`),
    hint: (part: HelpPart) => t(`settings.platform_plan.part.${key(part)}_hint`),
  };
}

function useMoney() {
  const { i18n } = useTranslation();
  return (agorot: number) => formatCurrency(agorot, 'ILS', i18n.language);
}

function PartTicks({ parts, available, onChange }: { parts: HelpPart[]; available: readonly HelpPart[]; onChange: (p: HelpPart[]) => void }) {
  const text = useHelpPartText();
  const id = useId();
  return (
    <ul className="space-y-2">
      {available.map((part) => {
        const inputId = `${id}-${part}`;
        return (
          <li key={part} className="flex items-start gap-2 text-sm min-w-0">
            <input
              id={inputId}
              type="checkbox"
              className="mt-1 shrink-0"
              checked={parts.includes(part)}
              onChange={(e) => onChange(parseHelpParts(e.target.checked ? [...parts, part] : parts.filter((p) => p !== part)))}
            />
            <label htmlFor={inputId} className="min-w-0 break-words">
              <span className="font-medium">{text.name(part)}</span>
              <span className="block text-muted-foreground">{text.hint(part)}</span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

/** The choice with the plan payment: no help, full set-up, or one or more parts. */
export function HelpChoice({ value, onChange }: { value: HelpChoiceValue; onChange: (v: HelpChoiceValue) => void }) {
  const { t } = useTranslation();
  const money = useMoney();
  const name = useId();
  const options: Array<{ kind: HelpChoiceValue['kind']; label: string }> = [
    { kind: 'none', label: t('settings.platform_plan.help_none') },
    { kind: 'full', label: t('settings.platform_plan.setup_option', { price: money(SETUP_FEE_AGOROT) }) },
    { kind: 'part', label: t('settings.platform_plan.help_parts', { price: money(PLATFORM_HELP_PART_AGOROT) }) },
  ];
  return (
    <fieldset className="space-y-2 min-w-0">
      <legend className="text-sm font-medium">{t('settings.platform_plan.help_title')}</legend>
      {options.map((o) => (
        <div key={o.kind} className="space-y-2 min-w-0">
          <label className="flex items-start gap-2 text-sm min-w-0">
            <input
              type="radio"
              name={name}
              className="mt-1 shrink-0"
              checked={value.kind === o.kind}
              onChange={() => onChange({ ...value, kind: o.kind })}
            />
            <span className="min-w-0 break-words">{o.label}</span>
          </label>
          {o.kind === 'part' && value.kind === 'part' && (
            <div className="ms-6 space-y-2">
              {/* [[LAWYER: confirm]] "Not refunded after the session" (AWAITING-LAWYER-REVIEW row 67). */}
              <p className="text-sm text-muted-foreground">{t('settings.platform_plan.help_parts_hint')}</p>
              <p className="text-sm text-muted-foreground">{t('settings.platform_plan.help_cap', { price: money(HELP_TOTAL_CAP_AGOROT) })}</p>
              <PartTicks parts={value.parts} available={HELP_PARTS} onChange={(parts) => onChange({ kind: 'part', parts })} />
              {value.parts.length === 0 && <p className="text-sm text-muted-foreground">{t('settings.platform_plan.help_pick_hint')}</p>}
              {helpPartsSuggestFullSetup(value.parts) && (
                <p className="text-sm" role="status">{t('settings.platform_plan.help_suggest_full', { price: money(SETUP_FEE_AGOROT) })}</p>
              )}
            </div>
          )}
        </div>
      ))}
    </fieldset>
  );
}

/** Help parts bought later on the saved card: the parts not yet paid for. */
export function HelpPartsLater({ owned, paidForHelpAgorot, last4, onPaid }: {
  owned: HelpPart[];
  /** What the studio already paid for help (my_studio_subscription.help_paid_agorot). */
  paidForHelpAgorot: number;
  last4: string;
  onPaid: () => void;
}) {
  const { t } = useTranslation();
  const money = useMoney();
  const text = useHelpPartText();
  const available = HELP_PARTS.filter((p) => !owned.includes(p));
  const [parts, setParts] = useState<HelpPart[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const buy = useMutation({
    mutationFn: async () => {
      const { body, error: invokeError } = await buyHelpPartsLater(parts);
      if (body?.ok === true) return;
      if (body?.code === 'unclear') {
        setNote(t('settings.platform_plan.help_unclear'));
        return;
      }
      if (body?.code === 'declined') throw new Error(t('settings.platform_plan.help_declined'));
      if (body?.code === 'not_set_up') throw new Error(t('settings.platform_plan.not_set_up'));
      throw new Error(functionInvokeErrorMessage(invokeError, body, t('settings.platform_plan.start_failed')));
    },
    onSuccess: () => {
      setParts([]);
      onPaid();
    },
    onError: (err: Error) => setError(friendlyError(err, t)),
  });

  return (
    <div className="space-y-2 border-t border-gray-200 pt-3 min-w-0">
      {owned.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {t('settings.platform_plan.help_owned', { parts: owned.map(text.name).join(', ') })}
        </p>
      )}
      {available.length > 0 && (
        <>
          <p className="text-sm font-medium">{t('settings.platform_plan.help_later_title', { price: money(PLATFORM_HELP_PART_AGOROT) })}</p>
          {/* [[LAWYER: confirm]] "Not refunded after the session" (AWAITING-LAWYER-REVIEW row 67). */}
          <p className="text-sm text-muted-foreground">{t('settings.platform_plan.help_parts_hint')}</p>
          <p className="text-sm text-muted-foreground">{t('settings.platform_plan.help_cap', { price: money(HELP_TOTAL_CAP_AGOROT) })}</p>
          <PartTicks parts={parts} available={available} onChange={setParts} />
          {helpPartsSuggestFullSetup([...owned, ...parts]) && (
            <p className="text-sm" role="status">
              {t('settings.platform_plan.help_suggest_full_rest', { amount: money(setupChargeAgorot({ paidForHelpAgorot })) })}
            </p>
          )}
          {note && <p className="text-sm" role="status">{note}</p>}
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          {parts.length > 0 && (
            <Button
              type="button"
              variant="outline"
              className="h-auto whitespace-normal text-start"
              disabled={buy.isPending || note !== null}
              isLoading={buy.isPending}
              onClick={() => {
                setError(null);
                buy.mutate();
              }}
            >
              {t('settings.platform_plan.help_add', { amount: money(helpPartsChargeAgorot(parts, { paidForHelpAgorot })), last4 })}
            </Button>
          )}
        </>
      )}
    </div>
  );
}
