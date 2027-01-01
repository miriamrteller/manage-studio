import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useForm, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { useWorkModes } from '@/hooks/useWorkModes';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useTenant } from '@/hooks/useTenant';
import { Select } from '@/components/ui/select';
import { FormInput } from '@/components/ui/form';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useClasses } from '@/features/classes/hooks/useClasses';
import { useLevels } from '@/features/levels/hooks/useLevels';
import { choosableOfferings, useOfferingChoices } from '@/features/auto-emails/autoEmailService';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { blastAudiencesFor, workModesKey } from '@shared/index';
import { BLAST_MAX_RECIPIENTS } from '../lib/notificationBlastConstants';
import {
  notificationBlastPreviewSchema,
  notificationBlastSchema,
  type BlastRecipientPreview,
  type NotificationBlastFormValues,
} from '../lib/notificationBlastSchema';
import { useNotificationBlast } from '../hooks/useNotificationBlast';
import { useBlastAudienceCount } from '../hooks/useBlastAudienceCount';
import { RecipientPreviewTable } from './RecipientPreviewTable';
import { AccountBlastPicker, formatAccountLabel } from './AccountBlastPicker';
import type { BlastAccountSearchResult } from '../lib/notificationBlastSchema';
import { normalizeRecipientEmail } from '../lib/recipientHumanSearch';
import type { AccountExclusion } from '../lib/accountExclusion';
import { friendlyError } from '@/lib/userError';
import { NewWorkPausedNote, useNewWorkPaused } from '@/components/billing/planPause';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Pure: an id from the link (`?offering=` / `?account=`), only if it looks like one. */
export function presetId(value: string | null | undefined): string | null {
  const v = (value ?? '').trim();
  return UUID_RE.test(v) ? v : null;
}

/** Pure: the class to preset, only if it is one of the classes the form lists. */
export function presetOfferingId(
  value: string | null | undefined,
  classes: ReadonlyArray<{ id: string }>,
): string | null {
  const id = presetId(value);
  return id && classes.some((c) => c.id === id) ? id : null;
}

/** Pure: the greeting and sign-off a new message starts with (empty without a studio name). */
export function blastBodyTemplate(studioName: string | null | undefined, greeting: string): string {
  const name = (studioName ?? '').trim();
  return name ? `${greeting}\n\n\n\n— ${name}` : '';
}

/** Pure: whether the body says something beyond the greeting and sign-off we started it with. */
export function blastBodyHasMessage(body: string, template: string): boolean {
  const norm = (v: string) => v.replace(/\s+/g, ' ').trim();
  return norm(body) !== '' && (!template || norm(body) !== norm(template));
}

interface NotificationBlastFormProps {
  onSentSuccess?: () => void;
}

export function NotificationBlastForm({ onSentSuccess }: NotificationBlastFormProps = {}) {
  const { t } = useTranslation();
  // The first pause step (31 Dec 2026): no new work, said kindly, while the studio isn't paying.
  const newWorkPaused = useNewWorkPaused();
  // Who a message can go to follows how the studio works (packages/shared/src/notifications.ts):
  // levels and classes with Classes, one package or service with Appointments or Projects.
  // No "one family" here (owner, 2 Dec 2026): one family, or any clients, are emailed from
  // their own page or by ticking them in Clients. This screen is for groups.
  const modes = useWorkModes();
  const byOffering = useIsReleased()('notifications_every_business');
  // Everyone, past and imported clients too (owner yes, 31 Dec 2026), each with how many it reaches.
  const everyoneOn = useIsReleased()('message_everyone');
  const scopeOptions = blastAudiencesFor(modes, { byOffering, everyone: everyoneOn });
  const modesKey = workModesKey(modes);
  const { explainAccountExclusion, previewRecipients, isPreviewing, sendBlast, isSending } = useNotificationBlast();
  const { levels, isLoading: levelsLoading } = useLevels({ page: 1 });
  const { classes, isLoading: classesLoading } = useClasses({ page: 1, publicOnly: false });
  const offeringChoices = useOfferingChoices();
  const packages = choosableOfferings(offeringChoices.data ?? []).filter((o) => !o.isClass);
  const tenant = useTenant();
  const [searchParams] = useSearchParams();
  // The message starts with a greeting and the studio's sign-off (editable).
  const bodyTemplate = blastBodyTemplate(tenant?.name, t('pages.notifications.body_greeting'));

  const [previewRows, setPreviewRows] = useState<BlastRecipientPreview[] | null>(null);
  const [selectedRecipientEmails, setSelectedRecipientEmails] = useState<Set<string>>(new Set());
  const [previewValidated, setPreviewValidated] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  // Why a hand-picked account will not get this email (opted out, no email, ...).
  const [accountExclusion, setAccountExclusion] = useState<AccountExclusion | null>(null);
  const [sendSuccess, setSendSuccess] = useState<string | null>(null);
  const [selectedAccountLabel, setSelectedAccountLabel] = useState<string | null>(null);

  const form = useForm<NotificationBlastFormValues>({
    // The id fields are preprocessed ('' -> undefined), so zod 4 types their raw
    // input as unknown; the form holds the parsed shape, as it did on zod 3.
    resolver: zodResolver(notificationBlastSchema) as unknown as Resolver<NotificationBlastFormValues>,
    defaultValues: {
      scope: 'all',
      purpose: 'service',
      subject: '',
      body: '',
    },
    mode: 'onBlur',
  });

  form.watch(['subject', 'body', 'scope', 'categoryId', 'offeringId', 'accountId']);
  const scope = form.watch('scope');
  const countPurpose = form.watch('purpose') === 'marketing' ? 'marketing' : 'service';
  const audienceCount = {
    all: useBlastAudienceCount('all', countPurpose, everyoneOn),
    everyone: useBlastAudienceCount('everyone', countPurpose, everyoneOn),
  };
  const composeValid =
    notificationBlastSchema.safeParse(form.getValues()).success &&
    blastBodyHasMessage(form.getValues('body') ?? '', bodyTemplate);
  const previewCount = previewRows?.length ?? 0;
  const selectedCount = previewRows
    ? previewRows.filter((row) =>
        selectedRecipientEmails.has(normalizeRecipientEmail(row.recipient_email)),
      ).length
    : 0;
  const overLimit = previewCount > BLAST_MAX_RECIPIENTS;
  const canSend =
    composeValid &&
    previewValidated &&
    previewRows !== null &&
    selectedCount > 0 &&
    !overLimit;

  // Start an empty, untouched message with the greeting and sign-off.
  useEffect(() => {
    if (!bodyTemplate) return;
    if ((form.getValues('body') ?? '') !== '' || form.getFieldState('body').isDirty) return;
    form.setValue('body', bodyTemplate);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- form is stable
  }, [bodyTemplate]);

  // "Email this class" links: ?offering=<id> (ids only), applied once and only for a class
  // the form lists. (?account= is gone: a family is emailed from its own page.)
  const presetApplied = useRef(false);
  const [started, setStarted] = useState(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const offeringParam = searchParams.get('offering');
  const scopeParam = searchParams.get('scope');
  useEffect(() => {
    if (presetApplied.current) return;
    const canClass = (scopeOptions as readonly string[]).includes('class');
    if (offeringParam && canClass) {
      if (classesLoading) return;
      presetApplied.current = true;
      const id = presetOfferingId(offeringParam, classes);
      if (id) {
        form.setValue('scope', 'class');
        form.setValue('offeringId', id);
      }
      return;
    }
    if (scopeParam === 'leads') {
      // From the Leads page: "Email everyone on this list".
      presetApplied.current = true;
      form.setValue('scope', 'leads');
      form.setValue('purpose', 'service');
      return;
    }
    presetApplied.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- form and scopeOptions are stable per render
  }, [offeringParam, scopeParam, classesLoading, classes]);

  // Runs after the effect above: the form has what the link chose.
  useEffect(() => {
    if (presetApplied.current) setStarted(true);
  }, [offeringParam, scopeParam, classesLoading, classes]);

  const typed = form.watch();
  // The greeting and sign-off the message starts with are not typing.
  const typedBody = typed.body === bodyTemplate ? '' : (typed.body ?? '');
  const kept = useKeptTyping({
    key: 'group-email',
    values: {
      scope: typed.scope,
      purpose: typed.purpose,
      categoryId: typed.categoryId ?? '',
      offeringId: typed.offeringId ?? '',
      subject: typed.subject ?? '',
      body: typedBody,
    },
    restore: (v) =>
      form.reset(
        {
          ...form.getValues(),
          ...v,
          categoryId: v.categoryId || undefined,
          offeringId: v.offeringId || undefined,
          body: v.body || bodyTemplate,
        },
        { keepDefaultValues: true },
      ),
    ready: started,
  });

  const resetPreview = () => {
    setPreviewRows(null);
    setSelectedRecipientEmails(new Set());
    setPreviewValidated(false);
    setPreviewError(null);
    setAccountExclusion(null);
    setSendSuccess(null);
  };

  // Each load gets a number, so an older answer never replaces a newer list.
  const previewSeq = useRef(0);
  const handlePreview = async ({ silent = false }: { silent?: boolean } = {}) => {
    const values = form.getValues();
    const parsed = notificationBlastPreviewSchema.safeParse(values);
    // Loading by itself (audit C12): wait quietly until the recipients are chosen.
    if (silent && !parsed.success) return;
    setActionError(null);
    setPreviewError(null);
    if (!silent) setSendSuccess(null);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (
          field === 'scope' ||
          field === 'categoryId' ||
          field === 'offeringId' ||
          field === 'accountId'
        ) {
          form.setError(field, { message: issue.message });
        }
      }
      setPreviewError(t('pages.notifications.preview_validation_error'));
      return;
    }

    const seq = ++previewSeq.current;
    try {
      const rows = await previewRecipients({ ...parsed.data, purpose: values.purpose });
      if (seq !== previewSeq.current || !mounted.current) return;
      setPreviewRows(rows);
      // Someone unticked stays unticked when the list loads again (another purpose, more people).
      const before = new Set((previewRows ?? []).map((row) => normalizeRecipientEmail(row.recipient_email)));
      setSelectedRecipientEmails(
        (picked) =>
          new Set(
            rows
              .map((row) => normalizeRecipientEmail(row.recipient_email))
              .filter((email) => picked.has(email) || !before.has(email)),
          ),
      );
      setPreviewValidated(true);
      setAccountExclusion(null);
      if (parsed.data.scope === 'account' && parsed.data.accountId) {
        setAccountExclusion(await explainAccountExclusion(parsed.data.accountId, form.getValues('purpose') ?? 'service'));
      }
    } catch (error) {
      if (seq !== previewSeq.current) return;
      setPreviewError(friendlyError(error, t, 'pages.notifications.error_generic'));
    }
  };

  // The list loads as soon as the recipients are chosen, everyone ticked; untick to skip (audit C12).
  const [watchScope, watchCategory, watchOffering, watchAccount, watchPurpose] = form.watch([
    'scope',
    'categoryId',
    'offeringId',
    'accountId',
    'purpose',
  ]);
  useEffect(() => {
    void handlePreview({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the recipients change
  }, [watchScope, watchCategory, watchOffering, watchAccount, watchPurpose]);

  const handleSend = async () => {
    setActionError(null);
    setSendSuccess(null);

    const valid = await form.trigger();
    if (!valid || !blastBodyHasMessage(form.getValues('body') ?? '', bodyTemplate)) {
      setConfirmOpen(false);
      return;
    }

    try {
      const values = form.getValues();
      const result = await sendBlast({
        values,
        selectedRecipientEmails: Array.from(selectedRecipientEmails),
      });
      kept.done();
      setConfirmOpen(false);
      resetPreview();

      const successMessage =
        result.failed > 0
          ? `${t('pages.notifications.send_success', { sent: result.sent, total: result.total })} — ${t('pages.notifications.send_partial', { failed: result.failed })}`
          : t('pages.notifications.send_success', { sent: result.sent, total: result.total });

      setSendSuccess(
        result.copySent ? `${successMessage}. ${t('pages.notifications.send_copy_sent')}` : successMessage,
      );
      onSentSuccess?.();
    } catch (error) {
      setActionError(friendlyError(error, t, 'pages.notifications.error_generic'));
      setConfirmOpen(false);
    }
  };

  const handleOpenConfirm = async () => {
    const valid = await form.trigger();
    if (!valid || !blastBodyHasMessage(form.getValues('body') ?? '', bodyTemplate)) {
      return;
    }
    setConfirmOpen(true);
  };

  if (newWorkPaused) return <NewWorkPausedNote className="max-w-2xl" />;

  return (
    <div className="space-y-4">
      <div className="card p-4 space-y-6 max-w-2xl">
        {actionError && (
          <div className="alert-error" role="alert">
            {actionError}
          </div>
        )}

        {sendSuccess && (
          <div className="alert-success" role="status">
            {sendSuccess}
          </div>
        )}

        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
          }}
        >
          <KeptTyping kept={kept} />
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('pages.notifications.recipient_scope')}</legend>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-4">
              {scopeOptions.map((value) => (
                <label key={value} className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    value={value}
                    {...form.register('scope', {
                      onChange: () => {
                        setSelectedAccountLabel(null);
                        form.setValue('accountId', undefined);
                        resetPreview();
                      },
                    })}
                  />
                  {(() => {
                    const label = t(
                      value === 'leads' && !modes.classes
                        ? 'pages.notifications.scope_leads_general'
                        : value === 'all' && modes.classes
                          ? 'pages.notifications.scope_all_classes'
                          : `pages.notifications.scope_${value}`,
                    );
                    const count = value === 'all' || value === 'everyone' ? audienceCount[value] : undefined;
                    return count === undefined ? label : t('pages.notifications.scope_with_count', { label, count });
                  })()}
                </label>
              ))}
            </div>
          </fieldset>

          {(scope === 'all' || scope === 'everyone') && (audienceCount[scope] ?? 0) > BLAST_MAX_RECIPIENTS && (
            <p role="status" className="text-sm text-amber-800">
              {t('pages.notifications.scope_over_limit', { count: audienceCount[scope], max: BLAST_MAX_RECIPIENTS })}
            </p>
          )}

          {scope === 'level' && (
            <div className="space-y-1">
              <label htmlFor="blast-level" className="text-sm font-medium">
                {t('pages.notifications.level_label')}
              </label>
              <Select
                id="blast-level"
                {...form.register('categoryId', { onChange: () => resetPreview() })}
                disabled={levelsLoading}
              >
                <option value="">{t('common.select')}</option>
                {levels.map((level) => (
                  <option key={level.id} value={level.id}>
                    {level.name}
                  </option>
                ))}
              </Select>
              {form.formState.errors.categoryId && (
                <p className="text-sm text-destructive">{form.formState.errors.categoryId.message}</p>
              )}
            </div>
          )}

          {scope === 'class' && (
            <div className="space-y-1">
              <label htmlFor="blast-class" className="text-sm font-medium">
                {t('pages.notifications.class_label')}
              </label>
              <Select
                id="blast-class"
                {...form.register('offeringId', { onChange: () => resetPreview() })}
                disabled={classesLoading}
              >
                <option value="">{t('common.select')}</option>
                {classes.map((offering) => (
                  <option key={offering.id} value={offering.id}>
                    {offering.name}
                  </option>
                ))}
              </Select>
              {form.formState.errors.offeringId && (
                <p className="text-sm text-destructive">{form.formState.errors.offeringId.message}</p>
              )}
            </div>
          )}

          {scope === 'offering' && (
            <div className="space-y-1">
              <label htmlFor="blast-offering" className="text-sm font-medium">
                {t('pages.notifications.offering_label')}
              </label>
              <Select
                id="blast-offering"
                {...form.register('offeringId', { onChange: () => resetPreview() })}
                disabled={offeringChoices.isLoading}
              >
                <option value="">{t('common.select')}</option>
                {packages.map((offering) => (
                  <option key={offering.id} value={offering.id}>
                    {offering.name}
                  </option>
                ))}
              </Select>
              {form.formState.errors.offeringId && (
                <p className="text-sm text-destructive">{form.formState.errors.offeringId.message}</p>
              )}
            </div>
          )}

          {scope === 'account' && (
            <AccountBlastPicker
              accountId={form.watch('accountId')}
              selectedLabel={selectedAccountLabel}
              onSelect={(account: BlastAccountSearchResult) => {
                form.setValue('accountId', account.account_id, { shouldValidate: true });
                setSelectedAccountLabel(formatAccountLabel(account));
                resetPreview();
              }}
              onClear={() => {
                form.setValue('accountId', undefined, { shouldValidate: true });
                setSelectedAccountLabel(null);
                resetPreview();
              }}
            />
          )}
          {scope === 'account' && form.formState.errors.accountId && (
            <p className="text-sm text-destructive">{form.formState.errors.accountId.message}</p>
          )}

          {scope === 'leads' && (
            <p className="text-sm text-muted-foreground">
              {t(modes.classes ? 'pages.notifications.scope_leads_hint' : 'pages.notifications.scope_leads_hint_general')}
            </p>
          )}

          <fieldset className="space-y-2 rounded-md border p-3">
            <legend className="text-sm font-medium px-1">{t('legal.blast.purpose_legend')}</legend>
            <label className="flex items-start gap-2 text-sm">
              <input type="radio" value="service" className="mt-1" {...form.register('purpose')} />
              <span>
                <span className="font-medium">{t('legal.blast.service')}</span>
                <span className="block text-xs text-muted-foreground">{t(`legal.blast.service_hint_${modesKey}`)}</span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="radio" value="marketing" className="mt-1" {...form.register('purpose')} />
              <span>
                <span className="font-medium">{t('legal.blast.marketing')}</span>
                <span className="block text-xs text-muted-foreground">{t('legal.blast.marketing_hint')}</span>
              </span>
            </label>
          </fieldset>

          <FormInput
            htmlFor="blast-subject"
            label={t('pages.notifications.subject_label')}
            error={form.formState.errors.subject?.message}
            maxLength={200}
            required
            {...form.register('subject')}
          />

          <div className="space-y-1">
            <label htmlFor="blast-body" className="text-sm font-medium">
              {t('pages.notifications.body_label')}
            </label>
            <textarea
              id="blast-body"
              className="form-input w-full min-h-[160px]"
              maxLength={5000}
              aria-describedby={bodyTemplate ? 'blast-body-hint' : undefined}
              {...form.register('body')}
            />
            {bodyTemplate && (
              <p id="blast-body-hint" className="text-xs text-muted-foreground">
                {t('pages.notifications.body_template_hint')}
              </p>
            )}
            {form.formState.errors.body && (
              <p className="text-sm text-destructive">{form.formState.errors.body.message}</p>
            )}
          </div>

        </form>

        <section className="space-y-4 border-t border-gray-200 pt-6" aria-labelledby="blast-review-heading">
          <div className="space-y-1">
            <h2 id="blast-review-heading" className="text-base font-semibold">
              {t('pages.notifications.preview_section_title')}
            </h2>
            <p className="text-sm text-muted-foreground">{t('pages.notifications.preview_section_hint')}</p>
          </div>

          {previewRows === null ? (
            <p className="rounded-md border border-dashed border-gray-300 bg-gray-50 px-4 py-6 text-sm text-muted-foreground">
              {t('pages.notifications.preview_empty_state')}
            </p>
          ) : (
            <div className="space-y-2">
              {overLimit && (
                <p className="text-sm text-destructive" role="alert">
                  {t('pages.notifications.preview_over_limit', { max: BLAST_MAX_RECIPIENTS })}
                </p>
              )}
              {accountExclusion && previewRows.length > 0 && (
                <p className="text-sm text-amber-800" role="status">
                  {t(`pages.notifications.exclusion_${accountExclusion}`)}
                </p>
              )}
              <RecipientPreviewTable
                emptyMessage={accountExclusion ? t(`pages.notifications.exclusion_${accountExclusion}`) : undefined}
                recipients={previewRows}
                selectedEmails={selectedRecipientEmails}
                onSelectedEmailsChange={setSelectedRecipientEmails}
              />
            </div>
          )}

          {previewError && (
            <p className="text-sm text-destructive" role="alert">
              {previewError}
            </p>
          )}

          <Button
            type="button"
            variant="outline"
            onClick={() => void handlePreview()}
            isLoading={isPreviewing}
            disabled={isPreviewing || isSending}
          >
            {t('pages.notifications.preview_button_update')}
          </Button>

          <div className="space-y-2 border-t border-gray-100 pt-4">
            <Button
              type="button"
              variant="primary"
              disabled={!canSend || isSending || isPreviewing}
              onClick={handleOpenConfirm}
            >
              {t('pages.notifications.send_button')}
            </Button>
            {!canSend && !isSending && !isPreviewing && (
              <p className="text-sm text-muted-foreground" role="status">
                {previewRows === null
                  ? t('pages.notifications.send_disabled_no_preview')
                  : !composeValid
                    ? t('pages.notifications.send_disabled_compose_incomplete')
                    : previewCount === 0
                    ? t('pages.notifications.send_disabled_no_recipients')
                    : selectedCount === 0
                      ? t('pages.notifications.send_disabled_none_selected')
                      : overLimit
                        ? t('pages.notifications.send_disabled_over_limit', { max: BLAST_MAX_RECIPIENTS })
                        : null}
              </p>
            )}
          </div>
        </section>
      </div>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('pages.notifications.send_button')}</DialogTitle>
            <DialogDescription>
              {t('pages.notifications.confirm_send', { count: selectedCount })}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmOpen(false)} disabled={isSending}>
              {t('pages.notifications.confirm_cancel')}
            </Button>
            <Button type="button" variant="primary" onClick={handleSend} isLoading={isSending}>
              {t('pages.notifications.send_button')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
