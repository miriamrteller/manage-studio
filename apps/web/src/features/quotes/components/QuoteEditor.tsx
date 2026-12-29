import { useImperativeHandle, useMemo, useState, type FormEvent, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { computeQuoteTotals } from '@shared/index';
import { quoteDraftSchema, type QuoteDraft } from '../lib/quoteSchemas';
import { useQuoteMutations, useQuotePackages } from '../hooks/useQuotes';
import { QuoteLinesEditor } from './QuoteLinesEditor';
import { QuoteTermsFields } from './QuoteTermsFields';
import { QuoteTotalsSummary } from './QuoteTotalsSummary';
import { friendlyError } from '@/lib/userError';
import { EditEmailSection } from '@/features/email-texts/EditEmailSection';
import { useReleasedEditableEmail } from '@/features/email-texts/useEditableEmail';

/** What was changed in the form and not saved yet, for the panel that sends the quote. */
export interface UnsavedQuote {
  /** False when it can't be saved as it is (the form then says what is wrong). */
  ready: () => boolean;
  /** Saves it. Nothing to save is fine; throws the reason when it can't be saved. */
  save: () => Promise<void>;
}

interface QuoteEditorProps {
  unsaved?: Ref<UnsavedQuote>;
  initial: QuoteDraft;
  currency: string;
  /** False once a quote is accepted/declined/expired: shown read-only. */
  editable: boolean;
  onSaved: (id: string, options: { email: boolean }) => void;
  /** Show "Save and email quote" as the main button (emails are on for quotes). */
  canEmail?: boolean;
  /** Set while the page emails the quote after saving. */
  emailing?: boolean;
}

export function QuoteEditor({ initial, currency, editable, onSaved, canEmail = false, emailing = false, unsaved }: QuoteEditorProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<QuoteDraft>(initial);
  const [validationError, setValidationError] = useState<string | null>(null);
  const { data: packages = [] } = useQuotePackages();
  const { save } = useQuoteMutations();
  // The studio's own words in the quote email (owner, 17 Dec 2026).
  const words = useReleasedEditableEmail(canEmail && editable ? 'quote' : null);

  // Preview only; the database recomputes and stores the authoritative totals.
  const totals = useMemo(
    () =>
      computeQuoteTotals(
        draft.lines.map((l) => (!Number.isFinite(l.unit_price_minor) ? { ...l, unit_price_minor: 0 } : l)),
        draft.deposit_percent,
      ),
    [draft.lines, draft.deposit_percent],
  );

  const check = () => {
    const parsed = quoteDraftSchema.safeParse(draft);
    setValidationError(parsed.success ? null : t('pages.quotes.errors.invalid'));
    return parsed.success ? parsed.data : null;
  };
  // Sending the quote from the panel above saves what was changed here first, so the client gets
  // what the screen shows and nothing typed is dropped.
  const [stored, setStored] = useState(() => JSON.stringify(initial));
  const changed = editable && JSON.stringify(draft) !== stored;
  // Price boxes hold their own text, so the lines start again when kept ones are put back.
  const [linesKey, setLinesKey] = useState(0);
  const kept = useKeptTyping({
    key: editable ? `quote:${initial.id ?? `new:${initial.lead_id ?? initial.engagement_id}`}` : null,
    values: draft,
    restore: (v) => {
      setDraft(v);
      setLinesKey((n) => n + 1);
    },
  });
  useImperativeHandle(unsaved, () => ({
    ready: () => !changed || check() !== null,
    save: async () => {
      if (!(await words.save())) throw new Error(t('email_texts.save_error'));
      if (!changed) return;
      const data = check();
      if (!data) throw new Error(t('pages.quotes.errors.invalid'));
      await save.mutateAsync(data);
      setStored(JSON.stringify(draft));
      kept.done();
    },
  }));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    // Which button sent the form: "Save and email quote" or "Save quote".
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
    const email = canEmail && submitter?.dataset.email === 'yes';
    const data = check();
    if (!data) return;
    // The email's words first, with either button: a new quote leaves this page once it is saved.
    // If they can't be saved, everything stays on the screen and it says so.
    if (!(await words.save())) return;
    save.mutate(data, {
      onSuccess: (id) => {
        setStored(JSON.stringify(draft));
        kept.done();
        onSaved(id, { email });
      },
    });
  };

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-6" aria-label={t('pages.quotes.editor_title')}>
      <KeptTyping kept={kept} />
      <fieldset disabled={!editable || save.isPending} className="space-y-6">
        <section className="card p-4">
          <QuoteTermsFields value={draft} onChange={(patch) => setDraft({ ...draft, ...patch })} />
        </section>
        <section className="card p-4">
          <QuoteLinesEditor
            key={linesKey}
            lines={draft.lines}
            onChange={(lines) => setDraft({ ...draft, lines })}
            packages={packages}
            currency={currency}
          />
        </section>
      </fieldset>
      <section className="card p-4 max-w-md ms-auto">
        <QuoteTotalsSummary totals={totals} currency={currency} depositPercent={draft.deposit_percent} />
      </section>
      {(validationError || save.error) && (
        <div className="alert-error" role="alert">
          {validationError ?? (save.error ? friendlyError(save.error, t) : null)}
        </div>
      )}
      {editable && canEmail && <EditEmailSection ed={words} disabled={save.isPending || emailing} hint={t('email_texts.hint_quote')} />}
      {editable && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="submit" data-email="no" variant={canEmail ? 'outline' : 'primary'} disabled={save.isPending || emailing}>
            {t('pages.quotes.save')}
          </Button>
          {canEmail && (
            <Button type="submit" data-email="yes" variant="primary" isLoading={save.isPending || emailing}>
              {t('pages.quotes.save_and_email')}
            </Button>
          )}
        </div>
      )}
    </form>
  );
}
