import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { clientCannotGetIt, useStudioAddresses, type ReceiptClient, type RecordedPaymentEmails, type ReceiptEmails } from './receiptEmails';

/**
 * "Email to client" and "Email to me" (owner, 29 Dec 2026), each with the address it goes to.
 * A client with no email, or with "No receipts or sign-in", can't be ticked, and the box says why.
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
 * The box on a payment being recorded: whether the client is emailed the receipt. The studio's own
 * copy always goes (owner, 29 Dec 2026), so it is said and not asked.
 * Shows nothing where a recorded payment gets no receipt.
 */
export function RecordedPaymentEmailBoxes({ emails, disabled = false }: { emails: RecordedPaymentEmails; disabled?: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  if (!emails.shown) return null;
  return (
    <div role="group" aria-labelledby={id} className="space-y-2 rounded border bg-gray-50 p-3" data-testid="record-payment-emails">
      <p id={id} className="text-sm font-medium">
        {t('finance.receipt_emails.when_saved')}
      </p>
      <ClientBox on={emails.value} onChange={emails.set} client={emails.client} disabled={disabled} />
      <StudioCopyLine />
      <p className="text-xs text-gray-600">{t('finance.receipt_emails.hint')}</p>
    </div>
  );
}

/** The studio's own copy, which always goes, and where to. */
function StudioCopyLine() {
  const { t } = useTranslation();
  const mine = useStudioAddresses();
  return (
    <p className="text-sm">
      {t('finance.receipt_emails.studio_copy')}{' '}
      <bdi dir="ltr" className="text-gray-600 [overflow-wrap:anywhere]">
        {mine.join(', ')}
      </bdi>
    </p>
  );
}
