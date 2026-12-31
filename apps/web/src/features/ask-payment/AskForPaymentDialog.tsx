import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { WhatsAppButton } from '@/components/ui/whatsapp-button';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { PersonSearchCombobox } from '@/components/shared/PersonSearchCombobox';
import { EditEmailSection } from '@/features/email-texts/EditEmailSection';
import { useReleasedEditableEmail } from '@/features/email-texts/useEditableEmail';
import { OWED_QUERY_KEY } from '@/features/finance-admin/hooks/useOwed';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useTenant } from '@/hooks/useTenant';
import { friendlyError } from '@/lib/userError';
import { queryKeys } from '@/lib/queryKeys';
import { formatCurrency } from '@shared/format';
import { currencyOf } from '@shared/currency';
import { amountInputFromMinor, parseAmountInput } from '@shared/money';
import { aboutEngagement, suggestedAmountMinor, type AskChoice } from './askChoices';
import { askForPayment, type AskResult } from './askPaymentService';
import { useAskChoices } from './useAskChoices';

/**
 * "Ask for a payment" (owner, 23 Dec 2026: fewest steps possible to payment, for every way of
 * working). One sheet: what for (their open items and projects first, each with its amount), the
 * amount, then "Send pay link". The client gets an email with their own secure pay link: no
 * sign-in, nothing to fill in. WhatsApp and Copy link are there afterwards too.
 */
export function AskForPaymentDialog({
  person: startPerson,
  engagementId,
  onClose,
}: {
  /** The client, when started from their own page; otherwise the studio picks one first. */
  person: { id: string; name: string } | null;
  /** The project it is started from: that one is picked first. */
  engagementId?: string;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const id = useId();
  const currency = currencyOf(tenant?.currency);
  const [person, setPerson] = useState(startPerson);
  const { choices, offerings, phone, isLoading } = useAskChoices(person?.id ?? null);
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const picked: AskChoice | null = choices.find((c) => c.key === pickedKey) ?? choices.find((c) => aboutEngagement(c, engagementId)) ?? choices[0] ?? null;
  const [words, setWords] = useState('');
  const [amountText, setAmountText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AskResult | null>(null);
  const [copied, setCopied] = useState(false);

  const isOther = picked?.kind === 'other';
  const isOwed = picked?.kind === 'owed';
  // The studio's own words in the email (owner, 17 Dec 2026: every email editable on send).
  const emailWords = useReleasedEditableEmail(
    isOwed && picked.item.kind === 'class_place' ? 'enrolment_link' : 'payment_link',
  );
  // The amount starts from the choice (or from what the studio sells, by name) and stays editable.
  const startAmount = isOther ? suggestedAmountMinor(words, offerings) : (picked?.amountMinor ?? null);
  // An amount typed for something that isn't in the list any more never moves to something else.
  const typedAmount = picked?.key === pickedKey ? amountText : null;
  const amountShown = typedAmount ?? amountInputFromMinor(startAmount);
  const amountMinor = isOwed ? picked.amountMinor : parseAmountInput(amountShown);
  const label = isOther ? words.trim() : (picked?.label ?? '');

  const kept = useKeptTyping({
    key: `ask-payment:${startPerson?.id ?? 'new'}${engagementId ? `:${engagementId}` : ''}`,
    values: { person: startPerson ? null : person, pickedKey, words, amountText },
    restore: (v) => {
      if (!startPerson) setPerson(v.person);
      setPickedKey(v.pickedKey);
      setWords(v.words);
      setAmountText(v.amountText);
    },
  });

  const send = useMutation({
    mutationFn: async () => {
      if (!person || !picked) throw new Error(t('ask_payment.pick_client'));
      if (!label) throw new Error(t('ask_payment.what_for_missing'));
      if (amountMinor == null || amountMinor <= 0) throw new Error(t('pages.jobs.payments.form.amountInvalid'));
      if (!(await emailWords.save())) throw new Error(t('email_texts.save_error'));
      return askForPayment({ personId: person.id, choice: picked, label, amountMinor });
    },
    onSuccess: (res) => {
      kept.done();
      setResult(res);
      void queryClient.invalidateQueries({ queryKey: [OWED_QUERY_KEY] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.askPaymentClient() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.recordPaymentOpenItems() });
    },
    onError: (err) => setError(friendlyError(err, t)),
  });

  /**
   * Typing is a choice too: what the client owes can still be loading, and must not take the place
   * of what is being typed once it arrives.
   */
  const keepChoice = () => {
    if (picked && picked.key !== pickedKey) setPickedKey(picked.key);
  };

  const choose = (key: string) => {
    setPickedKey(key);
    setAmountText(null);
    setError(null);
  };

  const copy = async () => {
    if (!result?.payUrl) return;
    try {
      await navigator.clipboard.writeText(result.payUrl);
      setCopied(true);
    } catch {
      setError(t('owed.link_copy_failed'));
    }
  };

  const title = person ? t('ask_payment.title', { name: person.name }) : t('ask_payment.button');

  if (result) {
    const waText = t('ask_payment.whatsapp', { studio: tenant?.name ?? '', what: label, url: result.payUrl ?? '' });
    return (
      <Modal isOpen title={title} onClose={onClose} size="md">
        <div className="space-y-3" aria-live="polite">
          <p className="font-semibold">
            {result.emailFailed ? t('ask_payment.made_not_emailed') : t('ask_payment.sent')}
          </p>
          <p className="text-sm text-muted-foreground">
            {result.sentTo ? t('ask_payment.sent_to', { email: result.sentTo }) : null}{' '}
            {t('ask_payment.after_hint')}
          </p>
          {result.payUrl && (
            <div className="flex flex-wrap gap-2">
              {phone && <WhatsAppButton phoneNumber={phone} message={waText} variant="compact" />}
              <Button size="sm" variant="outline" onClick={() => void copy()}>
                {copied ? t('owed.link_copied') : t('owed.copy_link')}
              </Button>
            </div>
          )}
          {error && <p role="alert" className="text-sm text-error">{error}</p>}
          <Button variant="secondary" fullWidth onClick={onClose}>
            {t('common.done')}
          </Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal isOpen title={title} onClose={onClose} size="md">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          send.mutate();
        }}
      >
        <KeptTyping kept={kept} />
        {!person && (
          <PersonSearchCombobox
            label={t('ask_payment.who')}
            onSelect={(p) => {
              setPerson({ id: p.id, name: p.name });
              setPickedKey(null);
              setAmountText(null);
            }}
          />
        )}

        {person && (
          <>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{t('ask_payment.what_for')}</legend>
              {isLoading && <p className="text-sm text-muted-foreground">{t('common.loading')}</p>}
              <div role="radiogroup" aria-label={t('ask_payment.what_for')} className="space-y-2">
                {choices.map((c) => {
                  const on = picked?.key === c.key;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => choose(c.key)}
                      className={`flex w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-start text-sm ${
                        on ? 'border-primary bg-primary/5 font-medium' : 'border-border'
                      }`}
                    >
                      <span>
                        {c.kind === 'other'
                          ? t('ask_payment.something_else')
                          : c.kind === 'project'
                            ? t('ask_payment.rest_of_project', { name: c.label })
                            : c.label}
                      </span>
                      {c.amountMinor != null && (
                        <bdi className="shrink-0">{formatCurrency(c.amountMinor, currency, i18n.language)}</bdi>
                      )}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            {isOther && (
              <div>
                <Label htmlFor={`${id}-words`}>{t('ask_payment.words')}</Label>
                <Input
                  id={`${id}-words`}
                  value={words}
                  list={`${id}-sells`}
                  placeholder={t('ask_payment.words_placeholder')}
                  onChange={(e) => {
                    setWords(e.target.value);
                    keepChoice();
                  }}
                />
                <datalist id={`${id}-sells`}>
                  {offerings.map((o) => (
                    <option key={o.key} value={o.name} />
                  ))}
                </datalist>
              </div>
            )}

            <div>
              <Label htmlFor={`${id}-amount`}>{t('ask_payment.amount', { currency })}</Label>
              <Input
                id={`${id}-amount`}
                inputMode="decimal"
                dir="ltr"
                value={isOwed ? amountInputFromMinor(picked.amountMinor) : amountShown}
                readOnly={isOwed}
                onChange={(e) => {
                  setAmountText(e.target.value);
                  keepChoice();
                }}
              />
              {isOwed && <p className="mt-1 text-xs text-muted-foreground">{t('ask_payment.owed_amount_hint')}</p>}
            </div>

            <details className="rounded-md bg-muted/40 px-3 py-2 text-sm">
              <summary className="cursor-pointer">{t('ask_payment.filled_in')}</summary>
              <p className="mt-1 text-muted-foreground">{t('ask_payment.filled_in_body')}</p>
            </details>

            <EditEmailSection ed={emailWords} disabled={send.isPending} hint={t('email_texts.hint_payment_link')} />
          </>
        )}

        {error && <p role="alert" className="text-sm text-error">{error}</p>}

        <Button type="submit" variant="primary" fullWidth disabled={!person || isLoading || send.isPending} isLoading={send.isPending || isLoading}>
          {t('ask_payment.send')}
        </Button>
      </form>
    </Modal>
  );
}
