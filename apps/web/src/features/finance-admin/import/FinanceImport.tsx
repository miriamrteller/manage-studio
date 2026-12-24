import { useEffect, useMemo, useRef, useState } from 'react';
import { importPath } from '@/lib/importPath';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatCurrency } from '@shared/format';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { useExpenseCategories } from '../hooks/useExpenses';
import { expenseCategoryName, expenseLanguage } from '../lib/expenseCategoryName';
import {
  FIELD_KEYS,
  buildImportRows,
  cellText,
  distinctValues,
  findHeaderRow,
  guessColumns,
  guessKindValue,
  guessSheetKind,
  hasAmbiguousDates,
  headerNames,
  looksLikeClientList,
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
import { ImportedReceipts } from './ImportedReceipts';
import { StillToDo } from './StillToDo';
import { CheckMatches } from './CheckMatches';
import { handToClientImport } from '@/features/students/import/clientImportHandoff';
import { friendlyError } from '@/lib/userError';
import { startUpload, type UploadAttempt } from '@/lib/uploadLog';
import { SavedSheetsList } from '@/features/saved-sheets/SavedSheetsList';
import { SavedSheetUploadNote } from '@/features/saved-sheets/SavedSheetUploadNote';
import { applySavedMapping, mappingOf, useImportSheet } from '@/features/saved-sheets/useImportSheet';
import type { SavedSheet } from '@/features/saved-sheets/savedSheetsService';
import { studioDate } from '@shared/studioTime';
import { currencyOf } from '@shared/currency';

import { queryKeys } from '@/lib/queryKeys';
import type { ImportPart } from '@/features/import/importPart';
const SHEET_KINDS: SheetKind[] = ['mixed', 'expenses', 'income', 'receipts'];
const NEW_CATEGORY = '__new__';

interface LoadedFile {
  file: File;
  sheets: SheetData[];
}

/**
 * Import a studio's own income and expenses spreadsheet (CSV or Excel). On its own page it does
 * everything; the Import page shows one tab at a time ('tab') and the lists below once ('extras').
 */
export function FinanceImport({ part = { mode: 'page' } }: { part?: ImportPart } = {}) {
  const page = part.mode === 'page';
  const onePage = useIsReleased()('magic_import');
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const currency = currencyOf(tenant?.currency);
  const lang = expenseLanguage(i18n.language);

  const [loaded, setLoaded] = useState<LoadedFile | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [columns, setColumns] = useState<ColumnMapping[]>([]);
  const [sheetKind, setSheetKind] = useState<SheetKind>('mixed');
  const [kindOverrides, setKindOverrides] = useState<Record<string, KindChoice>>({});
  const [categoryOverrides, setCategoryOverrides] = useState<Record<string, CategoryChoice>>({});
  const [dayFirst, setDayFirst] = useState(true);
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
    setDayFirst(true);
    setResult(null);
    setDismissedRepeat(false);
  };

  // Upload log: one record per sheet chosen (never shown, never blocks).
  const attemptRef = useRef<UploadAttempt | null>(null);

  const handleFile = async (file: File | undefined, tabName?: string, saved?: SavedSheet) => {
    setReadError(null);
    setResult(null);
    if (!file) return;
    const attempt = startUpload('money_sheet', file);
    attemptRef.current = attempt;
    // Kept before it is read, so a sheet that can't be read yet is kept too.
    importSheet.fileChosen(file, attempt, saved);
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
    if (part.mode === 'tab') void handleFile(part.file, part.tabName);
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

  const showDateOrder = useMemo(() => {
    const col = colOf('date');
    return !!sheet && col !== undefined && hasAmbiguousDates(sheet.rows, headerRow, col);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- colOf reads columns, which is listed
  }, [sheet, headerRow, columns]);

  const built = useMemo(() => {
    if (!sheet) return null;
    return buildImportRows(
      sheet.rows,
      headerRow,
      { sheetKind, columns, kindValues: kindChoices, categoryChoices, dayFirst },
      studioDate(),
      currency,
    );
  }, [sheet, headerRow, sheetKind, columns, kindChoices, categoryChoices, dayFirst, currency]);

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

  const importMutation = useMutation({
    mutationFn: () => {
      attemptRef.current?.step('save', `sending: ${built!.rows.length}`);
      return FinanceImportService.importRows({
        fileName: loaded!.file.name,
        sheetName: loaded!.sheets.length > 1 ? sheet!.name : null,
        fileFingerprint,
        mapping: Object.fromEntries(columns.map((c) => [c.header, c.field])),
        rows: built!.rows,
        waiting: built!.waiting,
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
          ok: true,
          added: res.income + res.expenses + res.receipts_matched,
          total: built?.rows.length,
          batch: res.batch_id ? { kind: 'money', batch_id: res.batch_id } : undefined,
        });
      }
      setResult(res);
      invalidateFinance();
    },
    onError: (err) => {
      attemptRef.current?.fail('save', err, t('finance.import.error_import', { message: friendlyError(err, t) }));
      if (sheet) importSheet.recordImport({ tab: sheet.name, columns: mappingOf(columns), ok: false });
    },
  });

  const undoMutation = useMutation({
    mutationFn: (batchId: string) => FinanceImportService.undo(batchId),
    onSuccess: (_, batchId) => {
      if (result?.batch_id === batchId) setResult(null);
      invalidateFinance();
    },
  });

  function invalidateFinance() {
    void queryClient.invalidateQueries({ queryKey: queryKeys.financeImportBatches(tenant?.id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.expenseCategories(tenant?.id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.expenses(tenant?.id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.financeSummary() });
    void queryClient.invalidateQueries({ queryKey: queryKeys.importedIncome(tenant?.id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.importWaitingRows(tenant?.id) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.importMatches() });
  }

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

  return (
    <div className="space-y-8">
      {page && (
      <>
      <section className="space-y-2">
        <h1 className="text-3xl font-bold">{t('finance.import.title')}</h1>
        <p className="text-gray-600">{t('finance.import.intro')}</p>
        <p className="text-sm text-gray-600">{t('finance.import.google_sheets_hint')}</p>
        {onePage && (
          <p className="text-sm">
            <Link to={importPath('money', true)} className="font-medium text-primary underline">
              {t('import_page.use_one_page')}
            </Link>
          </p>
        )}
      </section>

      <div className="space-y-2 rounded border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="note">
        <p>{t('finance.import.notice_history')}</p>
        <p>{t('finance.import.notice_permission')}</p>
      </div>

      <section className="space-y-3">
        <label className="block text-sm">
          <span className="mb-1 block font-medium">{t('finance.import.choose_file')}</span>
          <input
            type="file"
            accept=".csv,.xlsx,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
        </label>
        <SavedSheetUploadNote />
        <SavedSheetsList kinds={['money', 'mixed']} onImportAgain={(file, saved) => void handleFile(file, undefined, saved)} />
        {readError && (
          <div className="alert-error" role="alert">
            {readError}
          </div>
        )}
        {loaded && looksLikeClientList(columns) && (
          <div className="space-y-2 rounded border border-border bg-muted/40 p-3 text-sm" role="note">
            <p>{t('finance.import.looks_like_clients')}</p>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => {
                handToClientImport(loaded.file);
                navigate(importPath('clients'));
              }}
            >
              {t('finance.import.import_as_clients')}
            </Button>
          </div>
        )}
        {loaded && loaded.sheets.length > 1 && (
          <label className="block text-sm">
            <span className="mb-1 block font-medium">{t('finance.import.choose_sheet')}</span>
            <select
              className="rounded border px-3 py-2"
              value={sheetIndex}
              onChange={(e) => chooseSheet(loaded, Number(e.target.value))}
            >
              {loaded.sheets.map((s, i) => (
                <option key={s.name + i} value={i}>
                  {s.name}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-gray-600">{t('finance.import.sheet_hint')}</span>
          </label>
        )}
      </section>
      </>
      )}
      {part.mode === 'tab' && readError && (
        <div className="alert-error" role="alert">
          {readError}
        </div>
      )}

      {sheet && built && !result && (
        <>
          {earlierImport && !dismissedRepeat && (
            <div className="flex items-start justify-between gap-4 rounded border border-blue-200 bg-blue-50 p-4 text-sm" role="status">
              <p>
                {t('finance.import.already_imported', {
                  date: new Date(earlierImport.created_at).toLocaleDateString(i18n.language),
                })}
              </p>
              <Button type="button" variant="ghost" size="sm" onClick={() => setDismissedRepeat(true)}>
                {t('common.close')}
              </Button>
            </div>
          )}

          <section className="space-y-3">
            <h2 className="text-xl font-semibold">{t('finance.import.columns_title')}</h2>
            <p className="text-sm text-gray-600">{t('finance.import.columns_hint')}</p>
            <div className="card overflow-x-auto">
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
            </div>
          </section>

          {sheetKind === 'mixed' && kindValues.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-xl font-semibold">{t('finance.import.kinds_title')}</h2>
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
            </section>
          )}

          {built.totals.expense.count > 0 && (
            <section className="space-y-3">
              <h2 className="text-xl font-semibold">{t('finance.import.categories_title')}</h2>
              <p className="text-sm text-gray-600">{t('finance.import.categories_hint')}</p>
              <ul className="space-y-2 text-sm">
                {categoryValues
                  .filter((v) => v.count > 0 || v.key === '')
                  .map((v) => {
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
            </section>
          )}

          <details className="rounded border p-4 text-sm">
            <summary className="cursor-pointer font-medium">{t('finance.import.details_filled')}</summary>
            <div className="mt-3 space-y-3">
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
              {showDateOrder && (
                <label className="block">
                  <span className="mb-1 block font-medium">{t('finance.import.date_order_label')}</span>
                  <select
                    className="rounded border px-2 py-1"
                    value={dayFirst ? 'day' : 'month'}
                    onChange={(e) => setDayFirst(e.target.value === 'day')}
                  >
                    <option value="day">{t('finance.import.date_order_day')}</option>
                    <option value="month">{t('finance.import.date_order_month')}</option>
                  </select>
                </label>
              )}
            </div>
          </details>

          <section className="space-y-3">
            <h2 className="text-xl font-semibold">{t('finance.import.preview_title')}</h2>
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
            <Button
              type="button"
              variant="primary"
              disabled={totalRows === 0}
              isLoading={importMutation.isPending}
              onClick={() => importMutation.mutate()}
            >
              {t('finance.import.import_button', { count: totalRows })}
            </Button>
          </section>
        </>
      )}

      {result && (
        <section className="space-y-3 rounded border border-green-200 bg-green-50 p-4" role="status">
          <h2 className="text-xl font-semibold">{t('finance.import.done_title')}</h2>
          <ul className="space-y-1 text-sm">
            <li>{t('finance.import.done_income', { count: result.income })}</li>
            <li>{t('finance.import.done_expenses', { count: result.expenses })}</li>
            {result.receipts_matched > 0 && <li>{t('finance.import.done_receipts', { count: result.receipts_matched })}</li>}
            {result.new_categories > 0 && <li>{t('finance.import.done_categories', { count: result.new_categories })}</li>}
            {result.skipped > 0 && <li>{t('finance.import.done_skipped', { count: result.skipped })}</li>}
            {(result.waiting ?? 0) > 0 && <li>{t('finance.import.done_waiting', { count: result.waiting })}</li>}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Link to="/admin/finance?period=year_current" className="text-sm font-medium text-primary underline">
              {t('finance.import.see_profit')}
            </Link>
          </div>
          {part.mode === 'tab' && (
            <Button type="button" variant="primary" size="sm" onClick={part.onDone}>
              {t('import_page.next_tab')}
            </Button>
          )}
        </section>
      )}

      {part.mode !== 'tab' && (
      <>
      <CheckMatches />

      <StillToDo />

      <ImportedReceipts />

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">{page ? t('finance.import.history_title') : t('import_page.history_money')}</h2>
        {undoMutation.error && (
          <div className="alert-error" role="alert">
            {friendlyError(undoMutation.error, t)}
          </div>
        )}
        {batchesQuery.data && batchesQuery.data.length === 0 && (
          <p className="text-sm text-gray-600">{t('finance.import.history_empty')}</p>
        )}
        {batchesQuery.data && batchesQuery.data.length > 0 && (
          <ul className="space-y-2 text-sm">
            {batchesQuery.data.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 rounded border p-3">
                <div>
                  <p className="font-medium" dir="auto">
                    {b.sheet_name ? `${b.file_name} · ${b.sheet_name}` : b.file_name}
                  </p>
                  <p className="text-gray-600">
                    {t('finance.import.history_line', {
                      date: new Date(b.created_at).toLocaleDateString(i18n.language),
                      income: b.income_count,
                      expenses: b.expense_count,
                      receipts: b.receipts_matched_count,
                    })}
                    {b.undone_at && ` · ${t('finance.import.history_undone')}`}
                  </p>
                </div>
                {!b.undone_at && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    isLoading={undoMutation.isPending && undoMutation.variables === b.id}
                    onClick={() => {
                      if (window.confirm(t('finance.import.undo_confirm'))) undoMutation.mutate(b.id);
                    }}
                  >
                    {t('finance.import.undo')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      </>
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
