import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PhoneList } from '@/components/shared/table';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { formatCurrency, formatDate, localeFor } from '@shared/format';
import { Button } from '@/components/ui/button';
import { RememberedFold } from '@/components/ui/fold';
import { useTenant } from '@/hooks/useTenant';
import { useExpenseCategories } from '../hooks/useExpenses';
import { expenseCategoryName, expenseLanguage } from '../lib/expenseCategoryName';
import {
  FIELD_KEYS,
  cellText,
  distinctValues,
  findHeaderRow,
  guessColumns,
  guessKindValue,
  guessSheetKind,
  headerNames,
  normalise,
  rowFingerprint,
  type CategoryChoice,
  type ColumnMapping,
  type FieldKey,
  type KindChoice,
  type SheetKind,
} from './importRows';
import { readSpreadsheet, SpreadsheetError, type SheetData } from './readSpreadsheet';
import { FinanceImportService, type ImportResult } from './financeImportService';
import { refreshFinanceImports } from './refreshFinanceImports';
import { friendlyError } from '@/lib/userError';
import { startUpload, type UploadAttempt } from '@/lib/uploadLog';
import { applySavedMapping, mappingOf, useImportSheet } from '@/features/saved-sheets/useImportSheet';
import { studioDate } from '@shared/studioTime';
import { currencyOf } from '@shared/currency';
import { receiptForManualPaymentPossible } from '@shared/paymentReceipt';
import { useImportedReceiptsPath } from '../todo/useOldPayments';

import { queryKeys } from '@/lib/queryKeys';
import type { ImportPart } from '@/features/import/importPart';
import { datesForMapping } from '@/features/import/sheetDates';
import { useTabDates } from '@/features/import/useTabDates';
import { MoneyTabDates } from './MoneyTabDates';
import { useOtherWay, type ReadTab } from './useOtherWay';
const SHEET_KINDS: SheetKind[] = ['mixed', 'expenses', 'income', 'receipts'];
const NEW_CATEGORY = '__new__';

interface LoadedFile {
  file: File;
  sheets: SheetData[];
}

/** Columns that go to a place of their own, not just kept under the sheet's name. */
const isMatched = (c: ColumnMapping) => c.field !== 'extra' && c.field !== 'skip';

/**
 * One tab of a studio's own income and expenses spreadsheet (CSV or Excel), inside its line on
 * the Import page. What was matched for the studio folds to one line each; the page is told how
 * the import stands (onState), for the state at the end of the tab's line.
 */
export function FinanceImport({ part }: { part: ImportPart }) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const receiptsPath = useImportedReceiptsPath();
  const currency = currencyOf(tenant?.currency);
  const lang = expenseLanguage(i18n.language);

  const [loaded, setLoaded] = useState<LoadedFile | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [columns, setColumns] = useState<ColumnMapping[]>([]);
  const [sheetKind, setSheetKind] = useState<SheetKind>('mixed');
  const [kindOverrides, setKindOverrides] = useState<Record<string, KindChoice>>({});
  const [categoryOverrides, setCategoryOverrides] = useState<Record<string, CategoryChoice>>({});
  const [result, setResult] = useState<ImportResult | null>(null);
  const [dismissedRepeat, setDismissedRepeat] = useState(false);
  // Saved sheets (owner, 24 Dec 2026): every chosen file is kept for Import again.
  const importSheet = useImportSheet('money');

  const { categories } = useExpenseCategories();
  const activeCategories = categories.filter((c) => c.is_active);

  const batchesQuery = useQuery({
    queryKey: queryKeys.financeImportBatches(tenant?.id),
    queryFn: () => FinanceImportService.listBatches(tenant!.id),
    enabled: !!tenant?.id,
  });

  const sheet = loaded?.sheets[sheetIndex] ?? null;
  const headerRow = sheet ? findHeaderRow(sheet.rows) : 0;
  const colOf = (field: FieldKey) => columns.find((c) => c.field === field)?.index;
  const dates = useTabDates(sheet, headerRow, columns.filter((c) => c.field === 'date'), part);

  const chooseSheet = (data: LoadedFile, index: number) => {
    const rows = data.sheets[index]?.rows ?? [];
    const hRow = findHeaderRow(rows);
    const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
    const guessed = applySavedMapping(
      guessColumns(headerNames(rows[hRow] ?? [], width)),
      importSheet.savedColumns(data.sheets[index]?.name ?? ''),
      FIELD_KEYS,
    );
    setSheetIndex(index);
    setColumns(guessed);
    setSheetKind(guessSheetKind(guessed));
    setKindOverrides({});
    setCategoryOverrides({});
    dates.start(importSheet.savedDates(data.sheets[index]?.name ?? ''));
    setResult(null);
    setDismissedRepeat(false);
  };

  // Upload log: one record per sheet chosen (never shown, never blocks).
  const attemptRef = useRef<UploadAttempt | null>(null);

  const openTab = async ({ file, tabName, keptSheet, saved }: ImportPart) => {
    setReadError(null);
    setResult(null);
    const attempt = startUpload('money_sheet', file);
    attemptRef.current = attempt;
    // The Import page kept a copy before reading the file; this tab records on that one.
    importSheet.openKept(keptSheet, attempt, saved);
    try {
      const sheets = (await readSpreadsheet(file)).filter((s) => s.rows.some((r) => r.some((c) => cellText(c) !== '')));
      if (sheets.length === 0) {
        attempt.fail('file_read', 'empty_file', t('finance.import.error_empty'));
        setReadError(t('finance.import.error_empty'));
        setLoaded(null);
        return;
      }
      attempt.step('file_read', `tabs: ${sheets.length}`);
      const data = { file, sheets };
      setLoaded(data);
      chooseSheet(data, Math.max(0, sheets.findIndex((s) => s.name === tabName)));
    } catch (err) {
      const code = err instanceof SpreadsheetError ? err.code : 'unreadable';
      attempt.fail('file_read', err, t(`finance.import.error_${code}`));
      setReadError(t(`finance.import.error_${code}`));
      setLoaded(null);
    }
  };

  // The Import page hands over its file and the tab to show.
  useEffect(() => {
    void openTab(part);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  // Values of the income/expense column, with prefilled meanings.
  const kindValues = useMemo(() => {
    const col = colOf('kind');
    if (!sheet || col === undefined) return [];
    return distinctValues(sheet.rows, headerRow, col).filter((v) => v.key !== '');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- colOf reads columns, which is listed
  }, [sheet, headerRow, columns]);
  const kindChoices = useMemo(() => {
    const out: Record<string, KindChoice> = {};
    for (const v of kindValues) out[v.key] = kindOverrides[v.key] ?? guessKindValue(v.label);
    return out;
  }, [kindValues, kindOverrides]);

  // Category values on expense rows, matched to the studio's categories or added as new.
  const categoryValues = useMemo(() => {
    const col = colOf('category');
    if (!sheet || sheetKind === 'income' || sheetKind === 'receipts') return [];
    const kindCol = colOf('kind');
    const expenseRows =
      sheetKind === 'mixed'
        ? sheet.rows.filter((r, i) => i <= headerRow || kindChoices[normalise(r[kindCol ?? -1])] === 'expense')
        : sheet.rows;
    const values = col === undefined ? [] : distinctValues(expenseRows, headerRow, col);
    if (!values.some((v) => v.key === '')) values.push({ key: '', label: '', count: 0 });
    return values;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- colOf reads columns, which is listed
  }, [sheet, headerRow, columns, sheetKind, kindChoices]);

  const fallbackCategory = activeCategories.find((c) => c.catalog_key === 'other') ?? activeCategories[0];
  const categoryChoices = useMemo(() => {
    const out: Record<string, CategoryChoice> = {};
    for (const v of categoryValues) {
      if (categoryOverrides[v.key]) {
        out[v.key] = categoryOverrides[v.key];
        continue;
      }
      const match = activeCategories.find(
        (c) =>
          normalise(c.name) === v.key ||
          (c.catalog && (normalise(c.catalog.name_en) === v.key || normalise(c.catalog.name_he) === v.key)),
      );
      if (match) out[v.key] = { categoryId: match.id };
      else if (v.key === '' && fallbackCategory) out[v.key] = { categoryId: fallbackCategory.id };
      else out[v.key] = { newName: v.label || t('finance.import.other_category') };
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fallbackCategory comes from categories, which is listed
  }, [categoryValues, categoryOverrides, categories]);

  const { order: dateOrder, turnedColumns } = dates;
  const tab = useMemo<ReadTab | null>(() => {
    if (!sheet) return null;
    const settings = { sheetKind, columns, kindValues: kindChoices, categoryChoices, dateOrder, turnedColumns };
    return { fileName: part.file.name, rows: sheet.rows, headerRow, settings, today: studioDate(), currency };
  }, [sheet, headerRow, sheetKind, columns, kindChoices, categoryChoices, dateOrder, turnedColumns, currency, part.file.name]);
  const sheetName = loaded && loaded.sheets.length > 1 && sheet ? sheet.name : null;
  // Rows that are in already with another date stay out of the counts and the import.
  const otherWay = useOtherWay(tenant?.id, tab, dates, !result);
  const { built } = otherWay;

  // Upload log: how the columns were matched and which rows can't go in (counts and codes only).
  useEffect(() => {
    const attempt = attemptRef.current;
    if (!attempt || !sheet || !built) return;
    const fields = columns.filter((c) => c.field !== 'skip').map((c) => c.field);
    attempt.set({ rows_total: built.rows.length + built.waiting.length + built.leftOut });
    attempt.step(
      'columns_matched',
      `kind: ${sheetKind}; fields: ${fields.join(',') || 'none'}; rows: ${built.rows.length}; waiting: ${built.waiting.length}; chosen out: ${built.leftOut}`,
    );
  }, [built, sheet, sheetKind, columns]);

  const fileFingerprint = loaded && sheet
    ? rowFingerprint([loaded.file.name, String(loaded.file.size), String(loaded.file.lastModified), sheet.name])
    : '';
  const earlierImport = batchesQuery.data?.find((b) => b.file_fingerprint === fileFingerprint && !b.undone_at);

  // Undone under Past imports: this tab is ready to import again.
  const undone = !!result && !!batchesQuery.data?.some((b) => b.id === result.batch_id && b.undone_at);
  useEffect(() => {
    if (!undone) return;
    setResult(null);
    part.onState(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per undo
  }, [undone]);

  const importMutation = useMutation({
    onMutate: () => part.onState({ status: 'importing' }),
    mutationFn: async () => {
      dates.settle();
      const sending = await otherWay.check();
      attemptRef.current?.step('save', `sending: ${sending.rows.length}`);
      return FinanceImportService.importRows({
        fileName: loaded!.file.name,
        sheetName,
        fileFingerprint,
        mapping: { ...Object.fromEntries(columns.map((c) => [c.header, c.field])), ...datesForMapping(dates.answers) },
        rows: sending.rows,
        waiting: sending.waiting,
      });
    },
    onSuccess: (res) => {
      attemptRef.current?.step(
        'saved',
        `income: ${res.income}; expenses: ${res.expenses}; receipts matched: ${res.receipts_matched}; already imported: ${res.skipped}; waiting: ${res.waiting ?? 0}`,
      );
      attemptRef.current?.finish({ rows_saved: res.income + res.expenses + res.receipts_matched, batch_id: res.batch_id });
      if (sheet) {
        importSheet.recordImport({
          tab: sheet.name,
          columns: mappingOf(columns),
          dates: dates.answers,
          ok: true,
          added: res.income + res.expenses + res.receipts_matched,
          total: built?.rows.length,
          batch: res.batch_id ? { kind: 'money', batch_id: res.batch_id } : undefined,
        });
      }
      setResult(res);
      void refreshFinanceImports(queryClient, tenant?.id);
      part.onState({
        status: 'done',
        added: res.income + res.expenses + res.receipts_matched,
        already: res.skipped,
        notSent: 0,
        batchId: res.batch_id,
      });
    },
    onError: (err) => {
      part.onState({ status: 'stopped' });
      attemptRef.current?.fail('save', err, t('finance.import.error_import', { message: friendlyError(err, t) }));
      if (sheet) importSheet.recordImport({ tab: sheet.name, columns: mappingOf(columns), dates: dates.answers, ok: false });
    },
  });

  const setField = (index: number, field: FieldKey) => {
    setColumns((prev) =>
      prev.map((c) => {
        if (c.index === index) return { ...c, field };
        // A field like Date can only come from one column: the old one keeps its own name instead.
        if (field !== 'extra' && field !== 'skip' && c.field === field) return { ...c, field: 'extra' };
        return c;
      }),
    );
  };

  const money = (minor: number) => formatCurrency(minor, currency, i18n.language);
  const totalRows = built ? built.rows.length + built.waiting.length : 0;
  const shownCategories = categoryValues.filter((v) => v.count > 0 || v.key === '');
  // The line counts what the sheet has; "No category" with no rows is only there to be set.
  const usedCategories = categoryValues.filter((v) => v.count > 0);
  const newCategories = usedCategories.filter((v) => 'newName' in (categoryChoices[v.key] ?? {})).length;
  // A word we don't know yet: its question is open from the start.
  const unknownKinds = kindValues.filter((v) => kindChoices[v.key] === 'later').length;
  const skipButton = (
    <Button type="button" variant="outline" onClick={part.onNext}>
      {t('import_page.skip_tab')}
    </Button>
  );

  return (
    <div className="space-y-3">
      {readError && (
        <>
          <div className="alert-error" role="alert">
            {readError}
          </div>
          {skipButton}
        </>
      )}

      {sheet && built && !result && (
        <>
          {earlierImport && !dismissedRepeat && (
            <div className="flex items-start justify-between gap-4 rounded border border-blue-200 bg-blue-50 p-4 text-sm" role="status">
              <p>
                {t('finance.import.already_imported', {
                  date: formatDate(earlierImport.created_at, localeFor(i18n.language)),
                })}
              </p>
              <Button type="button" variant="ghost" size="sm" onClick={() => setDismissedRepeat(true)}>
                {t('common.close')}
              </Button>
            </div>
          )}

          <MoneyTabDates dates={dates} manyTabs={part.manyTabs} busy={importMutation.isPending} otherWay={otherWay} />

          <RememberedFold
            id="import.columns"
            level={4}
            title={t('finance.import.columns_title')}
            aside={t('import_page.matched', { count: columns.filter(isMatched).length })}
          >
            <p className="text-sm text-gray-600">{t('finance.import.columns_hint')}</p>
            <PhoneList>
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className="px-3 py-2 text-start">{t('finance.import.col_sheet_column')}</th>
                    <th className="px-3 py-2 text-start">{t('finance.import.col_example')}</th>
                    <th className="px-3 py-2 text-start">{t('finance.import.col_goes_to')}</th>
                  </tr>
                </thead>
                <tbody>
                  {columns.map((c) => (
                    <tr key={c.index}>
                      <td className="px-3 py-2 font-medium" dir="auto">
                        {c.header}
                      </td>
                      <td className="px-3 py-2 text-gray-600" dir="auto">
                        {exampleValue(sheet.rows, headerRow, c.index)}
                      </td>
                      <td className="px-3 py-2">
                        <select
                          className="rounded border px-2 py-1"
                          aria-label={t('finance.import.col_goes_to_for', { column: c.header })}
                          value={c.field}
                          onChange={(e) => setField(c.index, e.target.value as FieldKey)}
                        >
                          {FIELD_KEYS.map((f) => (
                            <option key={f} value={f}>
                              {t(`finance.import.field.${f}`)}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </PhoneList>
            <div className="space-y-3 text-sm">
              <p className="font-semibold">{t('finance.import.details_filled')}</p>
              <label className="block">
                <span className="mb-1 block font-medium">{t('finance.import.sheet_kind_label')}</span>
                <select
                  className="rounded border px-2 py-1"
                  value={sheetKind}
                  onChange={(e) => setSheetKind(e.target.value as SheetKind)}
                >
                  {SHEET_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {t(`finance.import.sheet_kind.${k}`)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </RememberedFold>

          {sheetKind === 'mixed' && kindValues.length > 0 && (
            <RememberedFold
              id="import.kinds"
              level={4}
              openAtFirst={unknownKinds > 0}
              title={t('finance.import.kinds_title')}
              aside={t('import_page.matched', { count: kindValues.length - unknownKinds })}
            >
              <ul className="space-y-2 text-sm">
                {kindValues.map((v) => (
                  <li key={v.key} className="flex flex-wrap items-center gap-3">
                    <span className="min-w-[8rem] font-medium" dir="auto">
                      {v.label}
                    </span>
                    <span className="text-gray-600">{t('finance.import.rows_count', { count: v.count })}</span>
                    <select
                      className="rounded border px-2 py-1"
                      aria-label={t('finance.import.kind_for', { value: v.label })}
                      value={kindChoices[v.key]}
                      onChange={(e) => setKindOverrides((p) => ({ ...p, [v.key]: e.target.value as KindChoice }))}
                    >
                      <option value="income">{t('finance.import.kind.income')}</option>
                      <option value="expense">{t('finance.import.kind.expense')}</option>
                      <option value="later">{t('finance.import.kind.later')}</option>
                      <option value="skip">{t('finance.import.kind.skip')}</option>
                    </select>
                  </li>
                ))}
              </ul>
            </RememberedFold>
          )}

          {built.totals.expense.count > 0 && (
            <RememberedFold
              id="import.categories"
              level={4}
              title={t('finance.import.categories_title')}
              aside={[
                usedCategories.length > newCategories && t('import_page.matched', { count: usedCategories.length - newCategories }),
                newCategories > 0 && t('import_page.new_ones', { count: newCategories }),
              ]
                .filter(Boolean)
                .join(', ')}
            >
              <p className="text-sm text-gray-600">{t('finance.import.categories_hint')}</p>
              <ul className="space-y-2 text-sm">
                {shownCategories.map((v) => {
                  const choice = categoryChoices[v.key];
                  const value = choice && 'categoryId' in choice ? choice.categoryId : NEW_CATEGORY;
                  return (
                    <li key={v.key} className="flex flex-wrap items-center gap-3">
                      <span className="min-w-[8rem] font-medium" dir="auto">
                        {v.label || t('finance.import.no_category')}
                      </span>
                      {v.count > 0 && (
                        <span className="text-gray-600">{t('finance.import.rows_count', { count: v.count })}</span>
                      )}
                      <select
                        className="rounded border px-2 py-1"
                        aria-label={t('finance.import.category_for', { value: v.label || t('finance.import.no_category') })}
                        value={value}
                        onChange={(e) =>
                          setCategoryOverrides((p) => ({
                            ...p,
                            [v.key]:
                              e.target.value === NEW_CATEGORY
                                ? { newName: v.label || t('finance.import.other_category') }
                                : { categoryId: e.target.value },
                          }))
                        }
                      >
                        <option value={NEW_CATEGORY}>
                          {t('finance.import.add_category', { name: v.label || t('finance.import.other_category') })}
                        </option>
                        {activeCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {expenseCategoryName(c, lang)}
                          </option>
                        ))}
                      </select>
                    </li>
                  );
                })}
              </ul>
            </RememberedFold>
          )}

          <section className="space-y-3">
            <h4 className="text-base font-semibold">{t('finance.import.preview_title')}</h4>
            <ul className="space-y-1 text-sm">
              {built.totals.income.count > 0 && (
                <li>{t('finance.import.preview_income', { count: built.totals.income.count, total: money(built.totals.income.minor) })}</li>
              )}
              {built.totals.receipt.count > 0 && (
                <li>{t('finance.import.preview_receipts', { count: built.totals.receipt.count, total: money(built.totals.receipt.minor) })}</li>
              )}
              {built.totals.expense.count > 0 && (
                <li>{t('finance.import.preview_expenses', { count: built.totals.expense.count, total: money(built.totals.expense.minor) })}</li>
              )}
              {built.leftOut > 0 && <li>{t('finance.import.preview_left_out', { count: built.leftOut })}</li>}
            </ul>
            {built.waiting.length > 0 && (
              <p className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="note">
                {t('finance.import.preview_waiting', { count: built.waiting.length })}
              </p>
            )}
            {importMutation.error && (
              <div className="alert-error" role="alert">
                {t('finance.import.error_import', { message: friendlyError(importMutation.error, t) })}
              </div>
            )}
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                variant="primary"
                disabled={totalRows === 0 || otherWay.wait}
                isLoading={importMutation.isPending}
                onClick={() => importMutation.mutate()}
              >
                {t('finance.import.import_button', { count: totalRows })}
              </Button>
              {!importMutation.isPending && skipButton}
            </div>
          </section>
        </>
      )}

      {result && (
        <section className="space-y-3 rounded border border-green-200 bg-green-50 p-4" role="status">
          <h4 className="text-base font-semibold">{t('finance.import.done_title')}</h4>
          <ul className="space-y-1 text-sm">
            <li>{t('finance.import.done_income', { count: result.income })}</li>
            <li>{t('finance.import.done_expenses', { count: result.expenses })}</li>
            {result.receipts_matched > 0 && <li>{t('finance.import.done_receipts', { count: result.receipts_matched })}</li>}
            {result.new_categories > 0 && <li>{t('finance.import.done_categories', { count: result.new_categories })}</li>}
            {result.skipped > 0 && <li>{t('finance.import.done_skipped', { count: result.skipped })}</li>}
            {(result.waiting ?? 0) > 0 && <li>{t('finance.import.done_waiting', { count: result.waiting })}</li>}
          </ul>
          {/* The next step where this one ends: receipts for the payments that just came in (owner, 29 Dec 2026). */}
          {result.income > 0 && receiptForManualPaymentPossible(tenant?.invoicing_provider) && (
            <Link
              to={receiptsPath}
              data-testid="import-to-receipts"
              className="inline-flex min-h-11 items-center rounded-md border border-primary bg-background px-4 py-2 text-sm font-medium text-primary hover:bg-primary/5"
            >
              {t('finance.receipts_tab.after_import')}
            </Link>
          )}
          <div className="flex flex-wrap gap-2">
            <Link to="/admin/finance?period=year_current" className="text-sm font-medium text-primary underline">
              {t('finance.import.see_profit')}
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}

function exampleValue(rows: SheetData['rows'], headerRow: number, col: number): string {
  for (const row of rows.slice(headerRow + 1)) {
    const v = cellText(row[col]);
    if (v) return v.length > 40 ? `${v.slice(0, 40)}…` : v;
  }
  return '';
}
