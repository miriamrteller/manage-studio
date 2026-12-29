import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useTenant } from '@/hooks/useTenant';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { computeExpenseAmounts, isExpenseVatValid } from '../lib/expenseAmounts';
import { prepareReceiptFile, RECEIPT_PHOTO_RELEASE } from '../lib/receiptPhoto';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import type { ReceiptReading } from '@shared/receiptReading';
import { normalizeIsraeliTaxId } from '../lib/financeAdminUtils';
import { ExpenseService } from '../services/expenseService';
import { useExpenseCategories, useKnownSuppliers } from '../hooks/useExpenses';
import { findKnownSupplier } from '../lib/expenseSuppliers';
import { ExpenseCategorySelect } from './ExpenseCategorySelect';
import type { Expense } from '@shared/schemas';
import { friendlyError } from '@/lib/userError';
import { startUpload, type UploadAttempt } from '@/lib/uploadLog';
import { amountInputFromMinor, majorToMinor } from '@shared/money';
import { languageOf } from '@shared/i18n/languages';

type ReceiptStatus = 'idle' | 'reading' | 'filled' | 'failed';

interface ExpenseFormProps {
  correctsExpense?: Expense | null;
  /** A receipt photo taken with "Photograph a receipt": attached and read straight away. */
  initialReceipt?: File | null;
  onSuccess: () => void;
  onCancel: () => void;
  onSubmit: (params: {
    input: {
      p_expense_id: string;
      p_category_id: string;
      p_description: string;
      p_pretax_amount_minor: number;
      p_vat_amount_minor: number;
      p_total_amount_minor: number;
      p_supplier_name?: string | null;
      p_supplier_vat_number?: string | null;
      p_expense_date: string;
      p_corrects_expense_id?: string | null;
    };
    receiptPath?: string | null;
  }) => Promise<void>;
}

/** YYYY-MM-DD for a date in local time. */
export function localDateString(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function ExpenseForm({ correctsExpense, initialReceipt, onSuccess, onCancel, onSubmit }: ExpenseFormProps) {
  const { t, i18n } = useTranslation();
  const released = useIsReleased()(RECEIPT_PHOTO_RELEASE);
  const tenant = useTenant();
  const { categories } = useExpenseCategories();
  const isCorrection = Boolean(correctsExpense);

  const [categoryId, setCategoryId] = useState(correctsExpense?.category_id ?? '');
  const [description, setDescription] = useState(
    isCorrection
      ? `[Correction] ${correctsExpense?.description ?? ''}`.trim()
      : '',
  );
  // A correction reverses the expense it corrects: start from its amount and supplier (editable).
  const [amountInput, setAmountInput] = useState(() =>
    correctsExpense ? amountInputFromMinor(Math.abs(correctsExpense.total_amount_minor)) : '',
  );
  const [vatInput, setVatInput] = useState(() =>
    correctsExpense?.vat_amount_minor
      ? amountInputFromMinor(Math.abs(correctsExpense.vat_amount_minor))
      : '',
  );
  const [supplierName, setSupplierName] = useState(correctsExpense?.supplier_name ?? '');
  const [supplierVat, setSupplierVat] = useState(correctsExpense?.supplier_vat_number ?? '');
  // Today in the studio's local time (toISOString is UTC: late evening in Israel gave yesterday).
  const [expenseDate, setExpenseDate] = useState(() => localDateString());
  const dateTouched = useRef(false);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptStatus, setReceiptStatus] = useState<ReceiptStatus>('idle');
  const readCount = useRef(0);
  // Upload log: one record per receipt photo chosen (never shown, never blocks).
  const attemptRef = useRef<UploadAttempt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const selectedCategory = categories.find((c) => c.id === categoryId);

  // Earlier suppliers: suggest their names; a known name fills its VAT number into an empty field.
  const suppliers = useKnownSuppliers();
  const supplierListId = useId();
  const vatVisible = Boolean(selectedCategory?.is_vat_eligible);
  const knownVat = findKnownSupplier(suppliers, supplierName)?.vatNumber ?? null;
  // What we filled last: replaced when the name changes, but typed VAT numbers are never touched.
  const autoVatRef = useRef<string | null>(null);
  useEffect(() => {
    const next = vatVisible && knownVat ? knownVat : '';
    const previousAuto = autoVatRef.current;
    if (!next && !previousAuto) return;
    setSupplierVat((current) => (!current.trim() || current === previousAuto ? next : current));
    autoVatRef.current = next || null;
  }, [vatVisible, knownVat]);

  const amountMinor = majorToMinor(parseFloat(amountInput || '0'));
  const vatMinor = released ? majorToMinor(parseFloat(vatInput || '0')) : 0;
  const vatValid = isExpenseVatValid(Math.abs(amountMinor), Math.abs(vatMinor));

  const breakdown = computeExpenseAmounts({
    amountMinor: Math.abs(amountMinor),
    vatMinor: Math.abs(vatMinor),
  });

  const signedBreakdown = isCorrection
    ? {
        pretaxAmountMinor: -Math.abs(breakdown.pretaxAmountMinor),
        vatAmountMinor: -Math.abs(breakdown.vatAmountMinor),
        totalAmountMinor: -Math.abs(breakdown.totalAmountMinor),
      }
    : breakdown;

  /** Fills only what is still empty: anything the studio typed stays as it is. */
  const applyReading = (reading: ReceiptReading) => {
    const keep = (value: string | null) => (current: string) => (current.trim() || !value ? current : value);
    if (reading.categoryId) setCategoryId((current) => current || reading.categoryId!);
    setDescription(keep(reading.description));
    if (reading.totalMinor !== null) setAmountInput(keep(amountInputFromMinor(reading.totalMinor)));
    if (reading.vatMinor !== null) setVatInput(keep(amountInputFromMinor(reading.vatMinor)));
    setSupplierName(keep(reading.supplierName));
    setSupplierVat(keep(reading.supplierTaxId));
    if (reading.expenseDate && !dateTouched.current) setExpenseDate(reading.expenseDate);
  };

  const handleReceipt = async (file: File | null) => {
    const run = ++readCount.current;
    if (!file) {
      setReceiptFile(null);
      setReceiptStatus('idle');
      attemptRef.current = null;
      return;
    }
    const attempt = startUpload('receipt_photo', file);
    attemptRef.current = attempt;
    const prepared = await prepareReceiptFile(file);
    attempt.step('file_read', `type: ${prepared.type || 'unknown'}; kb: ${Math.round(prepared.size / 1024)}`);
    if (run !== readCount.current) return;
    setReceiptFile(prepared);
    if (!released || isCorrection) return;
    setReceiptStatus('reading');
    const reading = await ExpenseService.readReceipt(prepared, languageOf(i18n.language));
    // Not read is not an error: the studio types it in. Recorded so a run of them is noticed.
    attempt.step('read', reading ? 'filled in' : 'not read', !!reading);
    if (run !== readCount.current) return;
    if (reading) applyReading(reading);
    setReceiptStatus(reading ? 'filled' : 'failed');
  };

  const fields = { categoryId, description, amountInput, vatInput, supplierName, supplierVat };
  /** What the form started with, before anything was typed or read from a receipt. */
  const [start] = useState({ ...fields, date: expenseDate });
  const [typedIn, setTypedIn] = useState(false);
  const kept = useKeptTyping({
    // A photographed receipt opens its own form: what was typed for another expense never mixes with it.
    key: initialReceipt ? null : correctsExpense ? `expense-correction:${correctsExpense.id}` : 'new-expense',
    // From the first letter typed, all of it, with what was read from the receipt.
    // date null: not changed, so it is today, whichever day the form is opened again.
    values: typedIn
      ? { ...fields, date: expenseDate === start.date && !dateTouched.current ? null : expenseDate }
      : { ...start, date: null as string | null },
    restore: (v) => {
      setCategoryId(v.categoryId);
      setDescription(v.description);
      setAmountInput(v.amountInput);
      setVatInput(v.vatInput);
      setSupplierName(v.supplierName);
      setSupplierVat(v.supplierVat);
      setExpenseDate(v.date ?? start.date);
      dateTouched.current = v.date !== null;
      setTypedIn(JSON.stringify(v) !== JSON.stringify({ ...start, date: null }));
    },
  });

  // "Photograph a receipt": the photo arrives with the form, so read it as soon as it opens.
  const initialHandled = useRef(false);
  useEffect(() => {
    if (!initialReceipt || initialHandled.current) return;
    initialHandled.current = true;
    void handleReceipt(initialReceipt);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read the photo once, when the form opens
  }, [initialReceipt]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!tenant) return;
    if (!categoryId) {
      // The new category being typed isn't added yet: say so, never do nothing.
      setError(t('finance.expenses.category_needed'));
      return;
    }
    if (!vatValid) {
      setError(t('finance.expenses.vat_too_high'));
      return;
    }

    setError(null);
    setIsSubmitting(true);

    const expenseId = crypto.randomUUID();
    let receiptPath: string | null = null;

    try {
      if (receiptFile) {
        attemptRef.current?.step('save');
        receiptPath = await ExpenseService.uploadReceipt(tenant.id, expenseId, receiptFile);
        attemptRef.current?.step('stored');
      }

      await onSubmit({
        input: {
          p_expense_id: expenseId,
          p_category_id: categoryId,
          p_description: description.trim(),
          p_pretax_amount_minor: signedBreakdown.pretaxAmountMinor,
          p_vat_amount_minor: signedBreakdown.vatAmountMinor,
          p_total_amount_minor: signedBreakdown.totalAmountMinor,
          p_supplier_name: supplierName.trim() || null,
          p_supplier_vat_number: supplierVat.trim()
            ? normalizeIsraeliTaxId(supplierVat) ?? supplierVat.trim()
            : null,
          p_expense_date: expenseDate,
          p_corrects_expense_id: correctsExpense?.id ?? null,
        },
        receiptPath,
      });

      if (receiptFile) attemptRef.current?.finish();
      kept.done();
      onSuccess();
    } catch (err) {
      if (receiptPath) {
        await ExpenseService.removeReceipt(receiptPath).catch(() => undefined);
      }
      if (receiptFile) attemptRef.current?.fail('save', err, friendlyError(err, t));
      setError(friendlyError(err, t));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4 p-4"
      onChange={(e) => {
        if ((e.target as unknown as HTMLInputElement).type !== 'file') setTypedIn(true);
      }}
    >
      <KeptTyping kept={kept} />
      {error && <div className="alert-error" role="alert">{error}</div>}

      {receiptStatus === 'reading' && (
        <div className="rounded-md border border-primary bg-primary/10 p-3 text-sm" role="status">
          <p className="font-medium">{t('finance.expenses.receipt_reading')}</p>
          <p className="text-muted-foreground">{t('finance.expenses.receipt_reading_sub')}</p>
        </div>
      )}
      {receiptStatus === 'filled' && (
        <div className="rounded-md border border-primary bg-primary/10 p-3 text-sm" role="status">
          {t('finance.expenses.receipt_filled')}
        </div>
      )}
      {receiptStatus === 'failed' && (
        <div className="rounded-md border border-primary bg-primary/10 p-3 text-sm" role="status">
          {t('finance.expenses.receipt_failed')}
        </div>
      )}

      <ExpenseCategorySelect value={categoryId} onChange={setCategoryId} />

      <label className="block text-sm">
        <span className="block font-medium mb-1">{t('finance.expenses.description')}</span>
        <input
          className="w-full border rounded px-3 py-2"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          required
          maxLength={500}
        />
      </label>

      <label className="block text-sm">
        <span className="block font-medium mb-1">{t('finance.expenses.amount')}</span>
        <input
          type="number"
          min="0"
          step="0.01"
          className="w-full border rounded px-3 py-2"
          value={amountInput}
          onChange={(e) => setAmountInput(e.target.value)}
          required
        />
        {released && (
          <span className="block text-muted-foreground mt-1">{t('finance.expenses.amount_hint')}</span>
        )}
      </label>

      {released && (
        <label className="block text-sm">
          <span className="block font-medium mb-1">{t('finance.expenses.vat')}</span>
          <input
            type="number"
            min="0"
            step="0.01"
            className="w-full border rounded px-3 py-2"
            value={vatInput}
            onChange={(e) => setVatInput(e.target.value)}
            aria-invalid={!vatValid}
          />
          <span className="block text-muted-foreground mt-1">
            {vatValid ? t('finance.expenses.vat_hint') : t('finance.expenses.vat_too_high')}
          </span>
        </label>
      )}

      <label className="block text-sm">
        <span className="block font-medium mb-1">{t('finance.expenses.supplier_name')}</span>
        <input
          className="w-full border rounded px-3 py-2"
          value={supplierName}
          onChange={(e) => setSupplierName(e.target.value)}
          list={suppliers.length > 0 ? supplierListId : undefined}
          autoComplete="off"
        />
        {suppliers.length > 0 && (
          <datalist id={supplierListId}>
            {suppliers.map((s) => (
              <option key={s.name} value={s.name} />
            ))}
          </datalist>
        )}
      </label>

      {vatVisible && (
        <label className="block text-sm">
          <span className="block font-medium mb-1">{t('finance.expenses.supplier_vat')}</span>
          <input
            className="w-full border rounded px-3 py-2"
            value={supplierVat}
            onChange={(e) => setSupplierVat(e.target.value)}
            inputMode="numeric"
            autoComplete="off"
          />
          <span className="block text-muted-foreground mt-1">{t('finance.expenses.supplier_vat_hint')}</span>
        </label>
      )}

      <label className="block text-sm">
        <span className="block font-medium mb-1">{t('finance.expenses.expense_date')}</span>
        <input
          type="date"
          className="w-full border rounded px-3 py-2"
          value={expenseDate}
          onChange={(e) => {
            dateTouched.current = true;
            setExpenseDate(e.target.value);
          }}
          required
        />
      </label>

      {!isCorrection && (
        <label className="block text-sm">
          <span className="block font-medium mb-1">{t('finance.expenses.receipt')}</span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            onChange={(e) => void handleReceipt(e.target.files?.[0] ?? null)}
          />
          {receiptFile && (
            <span className="block text-muted-foreground mt-1">{receiptFile.name}</span>
          )}
        </label>
      )}

      <div className="flex gap-3">
        <Button type="submit" variant="primary" disabled={isSubmitting || !vatValid} isLoading={isSubmitting}>
          {t('finance.expenses.submit')}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t('form.cancel')}
        </Button>
      </div>
    </form>
  );
}
