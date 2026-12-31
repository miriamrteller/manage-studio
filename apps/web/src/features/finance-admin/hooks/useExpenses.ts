import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import { useTenant } from '@/hooks/useTenant';
import type { ExpenseCategory } from '@shared/schemas';
import {
  ExpenseService,
  ExpenseCategoryService,
  ExpenseCatalogService,
  EXPENSES_PAGE_SIZE,
  type ExpensesListFilters,
} from '../services/expenseService';
import { knownSuppliers, type KnownSupplier } from '../lib/expenseSuppliers';
import { splitExpenseCatalog, type ExpenseCatalogItem } from '../lib/expenseCategoryName';
import { fetchAllPages } from '../lib/pagedFetch';
import { sumExpenseVat } from '../lib/expenseAmounts';

import { queryKeys } from '@/lib/queryKeys';
export function useExpenses({
  page = 1,
  filters = {},
  enabled = true,
}: {
  page?: number;
  filters?: ExpensesListFilters;
  enabled?: boolean;
} = {}) {
  const tenant = useTenant();
  const queryClient = useQueryClient();

  const listQuery = useQuery({
    queryKey: queryKeys.expenses(tenant?.id, page, filters),
    queryFn: async () => {
      if (!tenant) throw new Error('Tenant not initialized');
      return ExpenseService.list(tenant, { page, filters });
    },
    enabled: enabled && !!tenant?.id,
  });

  const createMutation = useMutation({
    mutationFn: async (params: {
      input: Parameters<typeof ExpenseService.createExpense>[1];
      receiptPath?: string | null;
    }) => {
      if (!tenant) throw new Error('Tenant not initialized');
      return ExpenseService.createExpense(tenant, params.input, params.receiptPath);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.expenses(tenant?.id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.financeSummary(tenant?.id) });
    },
  });

  return {
    expenses: listQuery.data?.rows ?? [],
    totalCount: listQuery.data?.totalCount ?? 0,
    page: listQuery.data?.page ?? page,
    pageSize: listQuery.data?.pageSize ?? EXPENSES_PAGE_SIZE,
    isLoading: listQuery.isLoading,
    error: listQuery.error as Error | null,
    createExpense: createMutation.mutateAsync,
    isCreating: createMutation.isPending,
    refetch: listQuery.refetch,
  };
}

export function useExpenseCategories(enabled = true) {
  const tenant = useTenant();
  const queryClient = useQueryClient();

  const listQuery = useQuery({
    queryKey: queryKeys.expenseCategories(tenant?.id),
    queryFn: async () => {
      if (!tenant) throw new Error('Tenant not initialized');
      return ExpenseCategoryService.list(tenant);
    },
    enabled: enabled && !!tenant?.id,
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.expenseCategories(tenant?.id) });

  const createMutation = useMutation({
    mutationFn: async (input: Partial<ExpenseCategory>) => {
      if (!tenant) throw new Error('Tenant not initialized');
      return ExpenseCategoryService.create(tenant, input);
    },
    onSuccess: invalidate,
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, input }: { id: string; input: Partial<ExpenseCategory> }) => {
      if (!tenant) throw new Error('Tenant not initialized');
      return ExpenseCategoryService.update(tenant, id, input);
    },
    onSuccess: invalidate,
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!tenant) throw new Error('Tenant not initialized');
      return ExpenseCategoryService.delete(tenant, id);
    },
    onSuccess: invalidate,
  });

  const catalogMutation = useMutation({
    mutationFn: async ({ item, on }: { item: ExpenseCatalogItem; on: boolean }) => {
      if (!tenant) throw new Error('Tenant not initialized');
      return ExpenseCategoryService.setCatalogEnabled(tenant, item, on, listQuery.data ?? []);
    },
    onSuccess: invalidate,
  });

  return {
    categories: listQuery.data ?? [],
    isLoading: listQuery.isLoading,
    error: listQuery.error as Error | null,
    createCategory: (
      input: Partial<ExpenseCategory>,
      callbacks?: { onSuccess?: () => void; onError?: (error: Error) => void },
    ) => createMutation.mutate(input, callbacks),
    createCategoryAsync: async (input: Partial<ExpenseCategory>) => {
      if (!tenant) throw new Error('Tenant not initialized');
      return createMutation.mutateAsync(input);
    },
    updateCategory: (
      params: { id: string; input: Partial<ExpenseCategory> },
      callbacks?: { onSuccess?: () => void; onError?: (error: Error) => void },
    ) => updateMutation.mutate(params, callbacks),
    deleteCategory: (
      id: string,
      callbacks?: { onSuccess?: () => void; onError?: (error: Error) => void },
    ) => deleteMutation.mutate(id, callbacks),
    setCatalogEnabled: (item: ExpenseCatalogItem, on: boolean) => catalogMutation.mutate({ item, on }),
    isSwitching: catalogMutation.isPending,
    switchError: catalogMutation.error as Error | null,
    isCreating: createMutation.isPending,
    isUpdating: updateMutation.isPending,
    isDeleting: deleteMutation.isPending,
  };
}

/** Suppliers from the studio's earlier expenses (name suggestions + their VAT number). */
export function useKnownSuppliers(enabled = true): KnownSupplier[] {
  const tenant = useTenant();
  const query = useQuery({
    queryKey: queryKeys.expenseSuppliers(tenant?.id),
    queryFn: async () => {
      if (!tenant) throw new Error('Tenant not initialized');
      return knownSuppliers(await ExpenseService.supplierHistory(tenant));
    },
    enabled: enabled && !!tenant?.id,
    staleTime: 5 * 60 * 1000,
  });
  return query.data ?? [];
}

/** The common categories, split into this studio's skin set and the rest. */
export function useExpenseCatalog(enabled = true) {
  const tenant = useTenant();
  const skin = (tenant as { skin?: string | null } | null)?.skin ?? null;
  const query = useQuery({
    queryKey: queryKeys.expenseCategoryCatalog(skin),
    enabled: enabled && !!tenant?.id,
    staleTime: 60 * 60 * 1000,
    queryFn: async () => {
      const [catalog, sets] = await Promise.all([ExpenseCatalogService.catalog(), ExpenseCatalogService.skinSets(skin)]);
      return splitExpenseCatalog(catalog, sets.skin, sets.generic);
    },
  });
  return {
    suggested: query.data?.suggested ?? [],
    more: query.data?.more ?? [],
    isLoading: query.isLoading,
    error: query.error as Error | null,
  };
}

/** Total paid and VAT printed on receipts for expenses between two dates (inclusive). */
export function useExpenseVatTotals(range: { startDate: string; endDate: string } | null, enabled = true) {
  const tenant = useTenant();
  return useQuery({
    queryKey: queryKeys.expenses(tenant?.id, 'vat-totals', range?.startDate, range?.endDate),
    queryFn: async () => {
      const rows = await fetchAllPages((page, pageSize) =>
        ExpenseService.list(tenant!, {
          page,
          pageSize,
          filters: { dateFrom: range!.startDate, dateTo: range!.endDate },
        }),
      );
      return sumExpenseVat(rows);
    },
    enabled: enabled && !!tenant?.id && !!range,
  });
}
