import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { receiptBox, receiptNotSentIsKnown, receiptWord, type ReceiptBox } from '@shared/paymentReceipt';
import { isImportedPayment } from '@shared/importedReceipts';
import { formatDate, localeFor } from '@shared/format';
import { STUDIO_TIME_ZONE } from '@shared/studioTime';
import { Button } from '@/components/ui/button';
import { SavedEmailField, type EmailFieldState } from '@/components/shared/SavedEmailField';
import { SavedCommentField, type CommentFieldState } from '@/components/shared/SavedCommentField';
import { useReceiptCommentStart } from '@/hooks/useReceiptCommentStart';
import { useOnePress } from '@/hooks/useOnePress';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { quoteWhatsAppUrl } from '@/features/quotes/lib/quoteLinks';
import {
  PaymentReceiptService,
  RECEIPT_BOX_RELEASE,
  ReceiptActionError,
  receiptLinkUrl,
  type ReceiptPayment,
} from './paymentReceiptService';
import { ClientReceiptSettings, emailSaveAnswer } from './clientReceiptSettings';
import { NoReceiptsTick } from './NoReceiptsTick';
import { ClientReceiptDetailsBox } from './ClientReceiptDetailsBox';
import { ReceiptRefused, WhyNoReceipt } from './WhyNoReceipt';
import { StudioCopyLine } from './EmailMeEveryReceipt';
import { shootForComment } from './shootForComment';
import { DontSendTick, useDontSendSaving } from './DontSendTick';
import { SEND_TO, SendChoices, SendChoicesWaiting, type SendTo } from './SendChoices';
import { markedNotToSend, useStudioAddresses } from './receiptEmails';

/** True when this studio has the receipt box (release list: receipt_send_later). */
export function useReceiptBoxOn(): boolean {
  return useIsReleased()(RECEIPT_BOX_RELEASE);
}

/**
 * The receipt box on a payment (owner, 24 Dec 2026). Making and sending are two separate presses
 * (owner, 29 Dec 2026): Make receipt makes it and sends nothing; once made, Open receipt opens it
 * and the send buttons send that same one, as often as needed. A payment never
 * gets a second receipt. The words follow what was issued: receipt, invoice, or document.
 * The three send buttons are always in view (SendChoices), each says when it was last sent. An email typed here saves itself on the
 * client. A payment from the studio's old sheet starts with "Don't send to the client" ticked. A client with "No receipts sent, and no sign-in" is never sent one; the studio can still email it to itself.
 * Same box on the client page, Finance > Payments, projects and Finance > Import.
 */
export function PaymentReceiptBox({
  paymentId,
  onMade,
  onChanged,
  onSaveDetails,
}: {
  paymentId: string;
  /** Its receipt was just made: a list that only holds payments without one can keep it in view. */
  onMade?: () => void;
  onChanged?: () => void;
  /** Gets what saves a client detail still being typed, for a list that makes several at once. */
  onSaveDetails?: (save: (() => Promise<boolean>) | null) => void;
}) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const on = useReceiptBoxOn();
  // The client had no email when the box was opened: its field stays, with its "Saved" mark.
  const [askEmail, setAskEmail] = useState(false);
  const [emailTyped, setEmailTyped] = useState<EmailFieldState | null>(null);
  const [comment, setComment] = useState<CommentFieldState | null>(null);
  const saveDetails = useRef<(() => Promise<boolean>) | null>(null);
  const { startWith } = useReceiptCommentStart();
  const [changeOpen, setChangeOpen] = useState(false);
  const mine = useStudioAddresses();
  const [notice, setNotice] = useState<string | null>(null);

  const query = useQuery({
    queryKey: queryKeys.paymentReceipt(tenant?.id, paymentId),
    queryFn: () => PaymentReceiptService.load(tenant!.id, paymentId),
    enabled: on && !!tenant?.id,
    // While the invoicing service is making it, look again every few seconds.
    refetchInterval: (q) => {
      const p = q.state.data as ReceiptPayment | null | undefined;
      return p && boxOf(p, tenant?.invoicing_provider).state === 'making' ? 4000 : false;
    },
  });

  const [openError, setOpenError] = useState(false);
  /** Open receipt: the window opens with the press (so it isn't blocked), then gets the file's address. */
  const openReceipt = async () => {
    setOpenError(false);
    const win = window.open('', '_blank');
    const url = await PaymentReceiptService.fileUrl(paymentId).catch(() => null);
    if (url && win) win.location.href = url;
    else if (url) window.open(url, '_blank', 'noopener');
    else {
      win?.close();
      setOpenError(true);
    }
  };

  /** The box's words for this payment's document: a receipt, an invoice, or a neutral document. */
  const say = (key: string, values?: Record<string, string>) => {
    const word = query.data ? receiptWord(query.data) : 'receipt';
    const own = `finance.receipt_box.${key}`;
    return t(word === 'receipt' ? own : [`finance.receipt_box.${word}.${key}`, own], values ?? {});
  };

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.paymentReceipt(tenant?.id, paymentId) });
    onChanged?.();
  };

  /** The wording its comment starts with, the same as the server's. */
  const startComment = (p: ReceiptPayment) =>
    startWith(
      {
          ...p,
        offeringName: p.offering?.name ?? p.engagement?.offering?.name,
      requestLabel: p.own_request?.label ?? p.request?.[0]?.label,
      imported: isImportedPayment(p),
      extra: p.sheet_row?.[0]?.extra,
      ...shootForComment(p.engagement),
      },
      p.person,
    );
  /** Send buttons wait while "Don't send to the client" is being saved, here or at the top of the list. */
  const marking = useDontSendSaving();

  type Press =
    | { kind: 'make' }
    | { kind: 'email'; to: SendTo }
    | { kind: 'whatsapp'; win?: Window | null }
    | { kind: 'resolve'; found: boolean };

  const action = useMutation({
    mutationFn: async (a: Press) => {
      // An email still being typed is saved first; one that can't be saved says why under its field.
      const usesEmail = a.kind === 'make' || (a.kind === 'email' && SEND_TO[a.to].client);
      if (usesEmail && emailTyped && !(await emailTyped.save())) return null;
      if (a.kind === 'make') {
        // The same for a detail still being typed: a receipt can't be changed once it is made.
        if (saveDetails.current && !(await saveDetails.current())) return null;
        await comment?.save();
        return { a, r: await PaymentReceiptService.create(paymentId, 'later', comment?.own) };
      }
      if (a.kind === 'email') return { a, r: await PaymentReceiptService.sendEmail(paymentId, SEND_TO[a.to]) };
      if (a.kind === 'resolve') return { a, r: await PaymentReceiptService.resolveUnsure(paymentId, a.found) };
      // WhatsApp has to open from the press itself, so its window opens first and gets its address after.
      try {
        return { a, r: await PaymentReceiptService.whatsapp(paymentId) };
      } catch (err) {
        a.win?.close();
        throw err;
      }
    },
    onSuccess: async (done) => {
      if (!done) return;
      const { a, r } = done;
      setNotice(null);
      if (a.kind === 'email') {
        const went = [r?.sent_to, ...(r?.copy_to ?? [])].filter(Boolean).join(', ');
        const copyFailed = r?.copy_failed ? ` ${t('finance.receipt_emails.copy_failed')}` : '';
        setNotice(`${t('finance.receipt_box.sent_to', { email: went })}${copyFailed}`);
      }
      if (a.kind === 'make') {
        // The invoicing service may have refused it straight away: the box then says why, not "being made".
        const refused = r?.box?.state === 'can_create' || r?.box?.state === 'unsure';
        if (!refused) setNotice(t('finance.receipt_box.made_not_sent'));
        if (!refused) onMade?.();
      }
      if (a.kind === 'whatsapp' && r?.token) {
        const p = await PaymentReceiptService.load(tenant!.id, paymentId).catch(() => query.data);
        const message = say('whatsapp_message', {
          studio: tenant?.name ?? '',
          number: p?.external_document_number ?? '',
          url: receiptLinkUrl(r.token),
        });
        const url = quoteWhatsAppUrl(r.phone ?? null, message);
        if (a.win) a.win.location.href = url;
        else window.open(url, '_blank', 'noopener');
      }
      setAskEmail(false);
      setEmailTyped(null);
      await refresh();
    },
    onError: async () => {
      await refresh();
    },
  });

  const press = useOnePress((a: Press) => action.mutateAsync(a.kind === 'whatsapp' ? { ...a, win: window.open('', '_blank') } : a));

  if (!on || !query.data) return null;
  const payment = query.data;
  const box = boxOf(payment, tenant?.invoicing_provider);
  if (box.state === 'hidden') return null;

  const busy = action.isPending;
  const hasEmail = !!payment.person?.email?.trim();
  const noReceipts = payment.person?.no_receipts_or_sign_in === true;
  /** The client's email is saved, or typed in full and saved with the press. */
  const emailReady = hasEmail || emailTyped?.status === 'typing' || emailTyped?.status === 'saving';
  const provider = t([`settings.provider_names.${tenant?.invoicing_provider}`], {
    defaultValue: tenant?.invoicing_provider ?? '',
  });
  const error =
    action.error instanceof ReceiptActionError
      ? t(`finance.receipt_box.refusal.${action.error.reason}`)
      : action.error
        ? t('finance.receipt_box.refusal.failed')
        : null;
  const sentLine = (): string | null => {
    if (box.state !== 'made') return null;
    // When it went stands beside the button that sent it.
    if (box.sentAt || payment.studio_sent_at) return null;
    if (noReceipts) return t('finance.no_receipts.not_sent');
    return receiptNotSentIsKnown(payment) ? say('not_sent_yet') : null;
  };
  /** From the studio's old sheet, and marked "Don't send to the client". */
  const marked = markedNotToSend(payment);
  const sheetRow = payment.sheet_row?.[0];
  /** Why it can't go to the client, said beside the button. */
  const clientCannot = !payment.person
    ? t('finance.send_to.no_client')
    : noReceipts
      ? t('finance.send_to.no_receipts')
      : marked
        ? t('finance.send_to.marked')
        : !emailReady
          ? t('finance.send_to.no_email')
          : null;

  const when = (iso: string) => formatDate(iso, localeFor(i18n.language), { month: 'short', hour: '2-digit', minute: '2-digit', timeZone: STUDIO_TIME_ZONE });

  const person = payment.person;
  const emailField = person && (
    <div className="min-w-[14rem] flex-1">
      <SavedEmailField
        label={t('finance.receipt_box.client_email')}
        saved={person.email ?? ''}
        draftKey={`client-email:${tenant?.id ?? ''}:${person.id}`}
        disabled={busy}
        onSave={async (value) => {
          const result = await ClientReceiptSettings.saveEmail(tenant!.id, person.id, value);
          if (result.ok) {
            setAskEmail(true);
            await queryClient.invalidateQueries({ queryKey: queryKeys.studentDetailPerson() });
            await refresh();
          }
          return emailSaveAnswer(result, t);
        }}
        onState={setEmailTyped}
      />
    </div>
  );

  return (
    <div className="mt-1 space-y-1 text-sm" data-testid="receipt-box" data-state={box.state}>
      {/* What keeps it from being made, before anything is pressed (owner, 29 Dec 2026). */}
      {box.state === 'can_create' && box.problem && <ReceiptRefused problem={box.problem} answer={box.answer} personId={person?.id} />}
      {box.state === 'can_create' && box.needsEmail && (
        <WhyNoReceipt
          title={t('finance.receipt_needs.title')}
          reasons={[person ? t('finance.receipt_needs.email', { provider }) : t('finance.receipt_needs.no_client', { provider })]}
        />
      )}

      {/* One press makes it, and sends nothing (owner, 29 Dec 2026: "make doesn't need a panel, only send"). */}
      {box.state === 'can_create' && (person || !box.needsEmail) && (
        <div className="w-full space-y-2" data-testid="make-receipt">
          <SavedCommentField
            stored={payment.document_comment}
            start={startComment(payment)}
            draftKey={`receipt-comment:${tenant?.id ?? ''}:${paymentId}`}
            disabled={busy}
            onSave={async (value) => {
              await PaymentReceiptService.saveComment(paymentId, value);
              await queryClient.invalidateQueries({ queryKey: queryKeys.paymentReceipt(tenant?.id, paymentId) });
            }}
            onState={setComment}
          />
          {(box.needsEmail || askEmail) && emailField}
          {person && (
            <ClientReceiptDetailsBox
              personId={person.id}
              folds
              disabled={busy}
              onSaveNow={(save) => {
                saveDetails.current = save;
                onSaveDetails?.(save);
              }}
            />
          )}
          <Button
            type="button"
            variant="primary"
            size="sm"
            data-tour="receipt-make"
            disabled={busy || (box.needsEmail && !emailReady)}
            isLoading={busy && action.variables?.kind === 'make'}
            onClick={() => void press({ kind: 'make' })}
          >
            {t('finance.receipt_box.make')}
          </Button>
          <p className="text-xs text-gray-600">{t('finance.receipt_box.make_sends_nothing')}</p>
          <StudioCopyLine />
          {sheetRow?.id && !noReceipts && <DontSendTick incomeIds={[sheetRow.id]} on={marked} disabled={busy} />}
          <SendChoicesWaiting notToClient={noReceipts} />
        </div>
      )}

      {box.state === 'making' && (
        <Button type="button" variant="outline" size="sm" disabled>
          {t('finance.receipt_box.making')}
        </Button>
      )}
      {box.state === 'making' && box.retrying && <p className="text-amber-900">{t('finance.import.receipts.refusal.retrying', { provider })}</p>}

      {box.state === 'unsure' && (
        <>
          <p>{t(box.refund ? 'finance.receipt_box.refund_unsure' : 'finance.receipt_box.unsure', { provider })}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void press({ kind: 'resolve', found: true })}>
              {t('finance.receipt_box.unsure_found', { provider })}
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void press({ kind: 'resolve', found: false })}>
              {t('finance.receipt_box.unsure_not_found')}
            </Button>
          </div>
        </>
      )}

      {box.state === 'made_in_provider' && (
        <p className="text-muted-foreground">
          {t(box.refund ? 'finance.receipt_box.refund_made_in_provider' : 'finance.receipt_box.made_in_provider', { provider })}
        </p>
      )}

      {box.state === 'made' && (
        <div className="w-full space-y-3">
          <p>
            <span>{say('receipt', { number: box.number ?? '' })}</span>
            {sentLine() && (
              <span className="text-muted-foreground">
                {' · '}
                {sentLine()}
                {noReceipts && person && (
                  <>
                    {' '}
                    <button
                      type="button"
                      className="text-primary underline"
                      aria-expanded={changeOpen}
                      onClick={() => setChangeOpen((v) => !v)}
                    >
                      {t('finance.no_receipts.change')}
                    </button>
                  </>
                )}
              </span>
            )}
          </p>
          {changeOpen && person && (
            <NoReceiptsTick target={{ personId: person.id }} on={noReceipts} onChanged={() => void refresh()} />
          )}
          {openError && <p className="text-muted-foreground">{say('open_failed')}</p>}
          {box.canOpen && (
            <Button type="button" variant="primary" size="sm" onClick={openReceipt}>
              {say('open')}
            </Button>
          )}
          {sheetRow?.id && !noReceipts && <DontSendTick incomeIds={[sheetRow.id]} on={marked} disabled={busy} />}
          {!noReceipts && person && (!hasEmail || askEmail) && emailField}
          <SendChoices
            me={{
              to: mine.length > 0 && <bdi dir="ltr">{mine.join(', ')}</bdi>,
              sent: payment.studio_sent_at && say('sent_on', { date: when(payment.studio_sent_at) }),
              note: payment.studio_sent_unknown && t('finance.send_to.me_unknown'),
            }}
            client={{
              to: person?.email && <bdi dir="ltr">{person.email}</bdi>,
              sent: box.sentAt && say(box.sentVia === 'whatsapp' ? 'opened_whatsapp' : 'sent_on', { date: when(box.sentAt) }),
              cannot: clientCannot,
            }}
            both={{ cannot: clientCannot }}
            busy={busy || marking}
            sending={busy && action.variables?.kind === 'email' ? action.variables.to : null}
            onSend={(to) => void press({ kind: 'email', to })}
          />
          {box.canOpen && !noReceipts && person && !marked && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-w-[10.5rem] justify-center"
                disabled={busy || marking}
                isLoading={busy && action.variables?.kind === 'whatsapp'}
                onClick={() => void press({ kind: 'whatsapp' })}
              >
                {t('finance.send_to.whatsapp')}
              </Button>
              <span className="min-w-[9rem] flex-1 text-xs text-gray-600">{t('finance.send_to.whatsapp_hint')}</span>
            </div>
          )}
        </div>
      )}

      {notice && (
        <p className="text-xs" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function boxOf(payment: ReceiptPayment, invoicingProvider: string | null | undefined): ReceiptBox {
  return receiptBox(payment, { invoicingProvider, clientEmail: payment.person?.email });
}
