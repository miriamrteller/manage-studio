import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { RECEIPT_COMMENT_MAX } from '@shared/receiptComment';
import { StudioCopyLine } from './EmailMeEveryReceipt';
import { clientCannotGetIt, useStudioAddresses, type ReceiptClient, type RecordedPaymentEmails, type ReceiptEmails } from './receiptEmails';

/**
 * "Email to client" and "Email to me" (owner, 29 Dec 2026), each with the address it goes to.
 * A client with no email, or with "No receipts sent, and no sign-in", can't be ticked, and the box says why.
 */
export function ReceiptEmailBoxes({
  value,
  onChange,
  client,
  disabled = false,
}: {
  value: ReceiptEmails;
  onChange: (value: ReceiptEmails) => void;
  /** Leave out for several clients at once, or while it isn't known yet. */
  client?: (ReceiptClient & { typing?: boolean }) | null;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const mine = useStudioAddresses();
  return (
    <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
      <ClientBox on={value.client} onChange={(on) => onChange({ ...value, client: on })} client={client} disabled={disabled} />
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={value.me}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, me: e.target.checked })}
        />
        {t('finance.receipt_emails.me')}
        {mine.length > 0 && (
          <bdi dir="ltr" className="text-gray-600 [overflow-wrap:anywhere]">
            {mine.join(', ')}
          </bdi>
        )}
      </label>
    </div>
  );
}

/** "Email to client", with the address, or why this client can't be ticked. */
function ClientBox({
  on,
  onChange,
  client,
  disabled,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  client?: (ReceiptClient & { typing?: boolean }) | null;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const cannot = clientCannotGetIt(client);
  return (
    <label className="flex items-center gap-2">
      <input
        type="checkbox"
        checked={on && !cannot}
        disabled={disabled || cannot !== null}
        onChange={(e) => onChange(e.target.checked)}
      />
      {t('finance.receipt_emails.client')}
      {cannot ? (
        <span className="text-gray-600">{t(`finance.receipt_emails.${cannot}`)}</span>
      ) : (
        client?.email && (
          <bdi dir="ltr" className="text-gray-600 [overflow-wrap:anywhere]">
            {client.email}
          </bdi>
        )
      )}
    </label>
  );
}

/**
 * The receipt of a payment being recorded: its comment, ready to change, and whether the client is
 * emailed it. The studio's own copy is said and not asked: "Email me every receipt" in Finance
 * decides it (owner, 29 Dec 2026).
 * Shows nothing where a recorded payment gets no receipt.
 */
export function RecordedPaymentEmailBoxes({ emails, disabled = false }: { emails: RecordedPaymentEmails; disabled?: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  const commentId = useId();
  if (!emails.shown) return null;
  return (
    <div role="group" aria-labelledby={id} className="space-y-2 rounded border bg-gray-50 p-3" data-testid="record-payment-emails">
      <p id={id} className="text-sm font-medium">
        {t('finance.receipt_emails.when_saved')}
      </p>
      <div>
        <label htmlFor={commentId} className="mb-1 block text-xs text-gray-600">
          {t('finance.receipt_comment.label')}
        </label>
        <textarea
          id={commentId}
          rows={2}
          dir="auto"
          autoComplete="off"
          maxLength={RECEIPT_COMMENT_MAX}
          className="form-input block w-full resize-none"
          value={emails.comment}
          disabled={disabled}
          onChange={(e) => emails.setComment(e.target.value.replace(/\s*\n\s*/g, ' '))}
          // Emptied: the wording it starts with comes back.
          onBlur={() => {
            if (!emails.comment.trim()) emails.setComment(null);
          }}
        />
      </div>
      <ClientBox on={emails.value} onChange={emails.set} client={emails.client} disabled={disabled} />
      <StudioCopyLine />
      <p className="text-xs text-gray-600">{t('finance.receipt_emails.hint')}</p>
    </div>
  );
}
