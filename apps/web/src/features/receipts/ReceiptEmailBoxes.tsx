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
 * The box on a payment being recorded. Recording and making the receipt are separate (owner,
 * 29 Dec 2026): "Make it later" (the first choice) or "Make it now", with "Email it to the client"
 * under it. Remembered for next time. The studio's own copy always goes, so it is said and not asked.
 * Shows nothing where a recorded payment gets no receipt.
 */
export function RecordedPaymentEmailBoxes({ emails, disabled = false }: { emails: RecordedPaymentEmails; disabled?: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  if (!emails.shown) return null;
  if (emails.makeNow === null) {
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
  const name = `${id}-when`;
  return (
    <fieldset className="space-y-2 rounded border bg-gray-50 p-3" data-testid="record-payment-emails" disabled={disabled}>
      <legend className="px-1 text-sm font-medium">{t('finance.receipt_later.legend')}</legend>
      <label className="flex items-center gap-2 text-sm">
        <input type="radio" name={name} checked={!emails.makeNow} onChange={() => emails.setMakeNow(false)} />
        {t('finance.receipt_later.later')}
      </label>
      {!emails.makeNow && <p className="ms-6 text-xs text-gray-600">{t('finance.receipt_later.later_hint')}</p>}
      <label className="flex items-center gap-2 text-sm">
        <input type="radio" name={name} checked={emails.makeNow} onChange={() => emails.setMakeNow(true)} />
        {t('finance.receipt_later.now')}
      </label>
      {emails.makeNow && (
        <div className="ms-6 space-y-1">
          <ClientBox on={emails.value} onChange={emails.set} client={emails.client} disabled={disabled} />
          <StudioCopyLine />
        </div>
      )}
      <p className="text-xs text-gray-600">{t('finance.receipt_later.remembered')}</p>
    </fieldset>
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
