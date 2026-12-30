import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatCurrency } from '@shared/format';
import { Button } from '@/components/ui/button';
import { DialogBox } from '@/components/ui/dialog-box';
import { EmptyState } from '@/components/shared';
import { PhoneList, FilterMultiSelect, ListSearchInput, NoSearchMatches, type FilterOption } from '@/components/shared/table';
import { useTenant } from '@/hooks/useTenant';
import { useExpenses, useExpenseCategories } from '../hooks/useExpenses';
import { ExpenseForm } from './ExpenseForm';
import { RECEIPT_PHOTO_RELEASE } from '../lib/receiptPhoto';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { ExpenseService } from '../services/expenseService';
import { exportExpensesCsv } from '../lib/csvExport';
import { expenseCategoryName, expenseLanguage } from '../lib/expenseCategoryName';
import { datedCsvFilename } from '../lib/financeAdminUtils';
import { fetchAllPages } from '../lib/pagedFetch';
import { csvT } from '../lib/csvLanguage';
import type { Language } from '@shared/i18n/languages';
import { ExportPanel } from './ExportPanel';
import type { Expense } from '@shared/schemas';
import { friendlyError } from '@/lib/userError';

export function ExpensesList() {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const [page, setPage] = useState(1);
  const [dateFrom, setDateFrom] = useState<string | null>(null);
  const [dateTo, setDateTo] = useState<string | null>(null);
  const [selectedCategories, setSelectedCategories] = useState<FilterOption[]>([]);
  const [search, setSearch] = useState('');
  const searchOn = useIsReleased()('search_by_name');
  const [showForm, setShowForm] = useState(false);
  const [correctingExpense, setCorrectingExpense] = useState<Expense | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [receiptPhoto, setReceiptPhoto] = useState<File | null>(null);
  const photoInputId = useId();
  const receiptPhotos = useIsReleased()(RECEIPT_PHOTO_RELEASE);

  const closeForm = () => {
    setShowForm(false);
    setCorrectingExpense(null);
    setReceiptPhoto(null);
  };

  const filters = {
    dateFrom,
    dateTo,
    categoryIds: selectedCategories.map((c) => c.value),
    search,
  };

  const {
    expenses,
    totalCount,
    pageSize,
    isLoading,
    error,
    createExpense,
    refetch,
  } = useExpenses({ page, filters });

  const { categories: allCategories } = useExpenseCategories();

  const categoryOptions: FilterOption[] = allCategories.map((cat) => ({
    value: cat.id,
    label: cat.name,
  }));

  const handleExport = async (csvLanguage: Language) => {
    if (!tenant) return;
    setExportError(null);
    try {
      // Every matching row, page by page: no row cap.
      const rows = await fetchAllPages((page, pageSize) =>
        ExpenseService.list(tenant, { page, pageSize, filters }),
      );
      exportExpensesCsv(rows, datedCsvFilename('expenses', tenant.subdomain), await csvT(i18n, csvLanguage));
    } catch (err) {
      setExportError(friendlyError(err, t));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">{t('finance.expenses.title')}</h1>
          <Link to="/admin/finance/expenses/categories" className="text-sm text-primary">
            {t('finance.expenses.categories_link')}
          </Link>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          {receiptPhotos && (
            <>
              {/* Clicks the hidden input in the same tap: on a phone it opens the camera straight away. */}
              <Button variant="primary" onClick={() => document.getElementById(photoInputId)?.click()}>
                {t('finance.expenses.photo')}
              </Button>
              <input
                id={photoInputId}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  e.target.value = '';
                  if (!file) return;
                  setReceiptPhoto(file);
                  setShowForm(true);
                }}
              />
            </>
          )}
          <Button variant={receiptPhotos ? 'outline' : 'primary'} onClick={() => setShowForm(true)}>
            {t('finance.expenses.add')}
          </Button>
        </div>
      </div>

      {/* One Export button, filters folded (audit C10). */}
      <ExportPanel files={[{ key: 'list', label: t('finance.expenses.export'), onDownload: handleExport }]} />

      {/* Search by name, with whichever filter is on (owner, 29 Dec 2026). */}
      {searchOn && (
      <ListSearchInput
        id="expenses-search"
        value={search}
        onChange={(q) => {
          setSearch(q);
          setPage(1);
        }}
        isSearching={isLoading}
        placeholder={t('finance.expenses.search')}
      />
      )}

      <details className="rounded border border-gray-200 bg-white p-3">
        <summary className="cursor-pointer text-sm font-medium">{t('common.filters.title')}</summary>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3">
        <label className="block text-sm">
          <span className="block font-medium mb-1">{t('finance.expenses.filter_date_from')}</span>
          <input
            type="date"
            className="w-full border rounded px-3 py-2"
            value={dateFrom ?? ''}
            onChange={(e) => {
              setDateFrom(e.target.value || null);
              setPage(1);
            }}
          />
        </label>
        <label className="block text-sm">
          <span className="block font-medium mb-1">{t('finance.expenses.filter_date_to')}</span>
          <input
            type="date"
            className="w-full border rounded px-3 py-2"
            value={dateTo ?? ''}
            onChange={(e) => {
              setDateTo(e.target.value || null);
              setPage(1);
            }}
          />
        </label>
        <FilterMultiSelect
          id="expense-category-filter"
          label={t('finance.expenses.filter_category')}
          options={categoryOptions}
          selected={selectedCategories}
          onChange={(selected) => {
            setSelectedCategories(selected);
            setPage(1);
          }}
        />
      </div>
      </details>

      {exportError && <div className="alert-error" role="alert">{exportError}</div>}
      {isLoading && <p role="status">{t('common.loading')}</p>}
      {error && <div className="alert-error" role="alert">{friendlyError(error, t)}</div>}

      {!isLoading && expenses.length === 0 && search.trim() !== '' && (
        <NoSearchMatches query={search} found={0} onClear={() => setSearch('')} />
      )}
      {!isLoading && expenses.length === 0 && search.trim() === '' && (
        <EmptyState title={t('finance.expenses.empty')} message="" />
      )}

      {expenses.length > 0 && (
        <>
          <PhoneList>
            <table className="w-full text-sm" aria-label={t('finance.expenses.table_label')}>
              <thead>
                <tr>
                  <th className="px-3 py-2 text-start">{t('finance.expenses.col_date')}</th>
                  <th data-phone="title" className="px-3 py-2 text-start">{t('finance.expenses.col_category')}</th>
                  <th className="px-3 py-2 text-start">{t('finance.expenses.col_description')}</th>
                  <th className="px-3 py-2 text-start">{t('finance.expenses.col_total')}</th>
                  {receiptPhotos && <th className="px-3 py-2 text-start">{t('finance.expenses.col_vat')}</th>}
                  <th data-phone="actions" className="px-3 py-2 text-start">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((expense) => (
                  <tr key={expense.id}>
                    <td className="px-3 py-2">{expense.expense_date}</td>
                    <td className="px-3 py-2">{expense.category ? expenseCategoryName(expense.category, expenseLanguage(i18n.language)) : '—'}</td>
                    <td className="px-3 py-2">{expense.description}</td>
                    <td className="px-3 py-2">
                      {formatCurrency(expense.total_amount_minor, expense.currency, i18n.language)}
                    </td>
                    {receiptPhotos && (
                      <td className="px-3 py-2">
                        {expense.vat_amount_minor !== 0
                          ? formatCurrency(expense.vat_amount_minor, expense.currency, i18n.language)
                          : '—'}
                      </td>
                    )}
                    <td className="px-3 py-2">
                      {!expense.corrects_expense_id && expense.total_amount_minor > 0 && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setCorrectingExpense(expense)}
                        >
                          {t('finance.expenses.correction_title')}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </PhoneList>
          <div className="flex gap-2">
            <Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              {t('common.previous')}
            </Button>
            <Button
              variant="outline"
              disabled={page * pageSize >= totalCount}
              onClick={() => setPage(page + 1)}
            >
              {t('common.next')}
            </Button>
          </div>
        </>
      )}

      {(showForm || correctingExpense) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50 p-4">
          <DialogBox
            label={correctingExpense ? t('finance.expenses.correction_title') : t('finance.expenses.form_title')}
            onClose={closeForm}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-white shadow-lg"
          >
            <div className="border-b p-4">
              <h2 className="text-xl font-semibold">
                {correctingExpense
                  ? t('finance.expenses.correction_title')
                  : t('finance.expenses.form_title')}
              </h2>
            </div>
            <ExpenseForm
              correctsExpense={correctingExpense}
              initialReceipt={correctingExpense ? null : receiptPhoto}
              onCancel={closeForm}
              onSuccess={() => {
                closeForm();
                refetch();
              }}
              onSubmit={async (params) => {
                await createExpense(params);
              }}
            />
          </DialogBox>
        </div>
      )}
    </div>
  );
}
