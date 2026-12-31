import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { isWholeReceiptDetail, RECEIPT_ADDRESS_MAX, RECEIPT_DETAILS, type ClientReceiptDetails, type ReceiptDetail } from '@shared/clientReceiptDetails';
import { Button } from '@/components/ui/button';
import { SavedMark } from '@/components/ui/saved-mark';
import { useSavedField } from '@/hooks/useSavedField';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';
import { ClientReceiptDetailsService, detailSaveAnswer, useClientReceiptDetails } from './clientReceiptDetails';

type SaveNow = () => Promise<boolean>;

const valueOf = (details: ClientReceiptDetails, detail: ReceiptDetail): string =>
  (detail === 'tax_number' ? details.taxNumber : details[detail]) ?? '';

/**
 * "Client details on the receipt" (owner, 30 Dec 2026): address, phone and business or ID number, at the
 * top of the receipt under the client's name. The same three wherever a receipt is made and on the
 * client's page. Each saves itself, on the client, and nothing is sent. An empty one is left off the
 * receipt and never stops it. Where a receipt is made, all three saved make one line with "Change".
 */
export function ClientReceiptDetailsBox({
  personId,
  disabled = false,
  folds = false,
  onSaveNow,
}: {
  personId: string;
  disabled?: boolean;
  /** Where a receipt is made: one line once all three are saved. */
  folds?: boolean;
  /** Gets what saves a detail still being typed; false when one can't be saved yet. */
  onSaveNow?: (save: SaveNow | null) => void;
}) {
  const { t } = useTranslation();
  const query = useClientReceiptDetails(personId);
  const headingId = useId();
  // Decided once, as it opens: a box being filled in never folds away under the last key.
  const [open, setOpen] = useState<boolean | null>(null);
  const details = query.data;
  const full = !!details && RECEIPT_DETAILS.every((d) => valueOf(details, d) !== '');
  const fold = folds && (open === null ? full : !open);
  useEffect(() => {
    if (details && open === null) setOpen(!full);
  }, [details, open, full]);

  const saves = useRef(new Map<ReceiptDetail, SaveNow>());
  const saveAll = useCallback<SaveNow>(async () => {
    const done = await Promise.all([...saves.current.values()].map((save) => save()));
    return done.every(Boolean);
  }, []);
  useEffect(() => {
    onSaveNow?.(saveAll);
    return () => onSaveNow?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- told once; saveAll never changes
  }, [saveAll]);

  // A later read that failed keeps the boxes, and what is being typed in them.
  if (query.isError && !details) {
    return (
      <p className="text-sm text-destructive" role="alert">
        {t('finance.receipt_details.failed')}{' '}
        <button type="button" className="underline" onClick={() => void query.refetch()}>
          {t('common.try_again')}
        </button>
      </p>
    );
  }
  if (!details) {
    return (
      <p className="text-sm text-gray-600" role="status">
        {t('common.loading')}
      </p>
    );
  }

  return (
    <div role="group" aria-labelledby={headingId} className="space-y-2 rounded border p-3 text-sm" data-testid="receipt-details">
      <p id={headingId} className="font-medium">
        {t('finance.receipt_details.title')}
      </p>
      {fold ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>
            {RECEIPT_DETAILS.map((d, i) => (
              <span key={d}>
                {i > 0 && ' · '}
                <bdi dir={d === 'address' ? 'auto' : 'ltr'}>{valueOf(details, d)}</bdi>
              </span>
            ))}
          </span>
          <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => setOpen(true)}>
            {t('finance.receipt_details.change')}
          </Button>
        </p>
      ) : (
        <>
          {RECEIPT_DETAILS.map((d) => (
            <DetailField
              key={`${details.personId ?? personId}:${d}`}
              detail={d}
              clientId={details.personId ?? personId}
              saved={valueOf(details, d)}
              disabled={disabled}
              register={saves.current}
            />
          ))}
          <p className="text-xs text-gray-600">{t('finance.receipt_details.hint')}</p>
        </>
      )}
    </div>
  );
}

/** One detail: saves itself (useSavedField), says "Saved", and says why when it can't be saved yet. */
function DetailField({
  detail,
  clientId,
  saved,
  disabled,
  register,
}: {
  detail: ReceiptDetail;
  clientId: string;
  saved: string;
  disabled: boolean;
  register: Map<ReceiptDetail, SaveNow>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const field = useSavedField({
    saved,
    draftKey: `receipt-${detail}:${tenant?.id ?? ''}:${clientId}`,
    isComplete: (value) => isWholeReceiptDetail(detail, value),
    exact: true,
    secret: detail === 'tax_number',
    onSave: async (value) => {
      const refused = await ClientReceiptDetailsService.save(clientId, detail, value);
      if (refused === null) {
        await queryClient.invalidateQueries({ queryKey: queryKeys.clientReceiptDetails() });
        if (detail === 'tax_number') {
          // The number on their account under Finance > Accounts changed with it.
          void queryClient.invalidateQueries({ queryKey: queryKeys.billingAccounts() });
          void queryClient.invalidateQueries({ queryKey: queryKeys.billingAccount() });
        }
      }
      return detailSaveAnswer(refused, detail, t);
    },
  });
  const { text, status, save } = field;
  useEffect(() => {
    register.set(detail, save);
    return () => {
      register.delete(detail);
    };
  }, [register, detail, save]);

  const label = t(`finance.receipt_details.${detail}`);
  const wrong = status === 'refused' || status === 'failed';
  const note =
    status === 'refused'
      ? field.reason
      : status === 'failed'
        ? t('common.save_later')
        : status === 'incomplete'
          ? t(`finance.receipt_details.incomplete.${detail}`)
          : null;
  const canPressTick = status === 'typing' || status === 'failed';
  return (
    <div>
      <div className="mb-1 flex items-end justify-between gap-2 text-xs text-gray-600">
        <label htmlFor={id}>{label}</label>
        <SavedMark show={status === 'saved'} />
      </div>
      <span className="relative block">
        <input
          id={id}
          type={detail === 'phone' ? 'tel' : 'text'}
          inputMode={detail === 'tax_number' ? 'numeric' : undefined}
          // The browser's own suggestions are the studio's details, never the client's.
          autoComplete="off"
          dir={detail === 'address' ? 'auto' : 'ltr'}
          maxLength={detail === 'address' ? RECEIPT_ADDRESS_MAX : 40}
          className={`form-input w-full ${wrong ? '!border-destructive' : ''} ${canPressTick ? 'pe-12' : ''}`}
          value={text}
          disabled={disabled}
          aria-invalid={status === 'refused' || undefined}
          aria-describedby={note ? `${id}-note` : undefined}
          onChange={(e) => field.onChange(e.target.value)}
          onBlur={() => void save()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void save();
            }
          }}
        />
        {canPressTick && !disabled && (
          <button
            type="button"
            className="absolute inset-y-1 end-1 inline-flex w-10 items-center justify-center rounded bg-primary text-primary-foreground"
            aria-label={t('common.save_field', { field: label })}
            onClick={() => void save()}
          >
            <Check className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </span>
      {note && (
        <p id={`${id}-note`} role={wrong ? 'alert' : 'status'} className={`mt-1 text-xs ${wrong ? 'text-destructive' : 'text-amber-800'}`}>
          {note}
        </p>
      )}
    </div>
  );
}
