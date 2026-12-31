import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMutation } from '@/lib/useMutation';
import type { PaymentLogRow } from '@shared/schemas';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import { PaymentsLogService } from '../services/paymentsLogService';
import { fetchAllPages } from '../lib/pagedFetch';
import { allPages } from '@/lib/allPages';
import type { ImportedIncomeChartRow } from '../lib/financeCharts';
import { ACCOUNTANT_EXPORT_STATUSES } from '../lib/accountantExport';
import { parseVatReportPeriod, type VatReportPeriod } from '../lib/periods';

import { queryKeys } from '@/lib/queryKeys';
/** The studio's VAT reporting period (tenants.vat_report_period), prefilled "every 2 months". */
export function useVatReportPeriod() {
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const key = ['tenant-vat-report-period', tenant?.id];

  const query = useQuery({
    queryKey: key,
    queryFn: async (): Promise<VatReportPeriod> => {
      const { data } = await supabase
        .from('tenants')
        .select('vat_report_period')
        .eq('id', tenant!.id)
        .maybeSingle();
      return parseVatReportPeriod(data?.vat_report_period);
    },
    enabled: !!tenant?.id,
  });

  const save = useMutation({
    mutationFn: async (value: VatReportPeriod) => {
      const { error } = await supabase.from('tenants').update({ vat_report_period: value }).eq('id', tenant!.id);
      if (error) throw error;
      return value;
    },
    onSuccess: (value) => queryClient.setQueryData(key, value),
  });

  return { vatPeriod: query.data ?? ('bi_monthly' as VatReportPeriod), setVatPeriod: save.mutate };
}

/** Every paid payment and refund between two dates (inclusive), all pages. */
export function usePaidPayments(range: { startDate: string; endDate: string } | null) {
  const tenant = useTenant();
  return useQuery({
    queryKey: queryKeys.paidPayments(tenant?.id, range?.startDate, range?.endDate),
    queryFn: (): Promise<PaymentLogRow[]> =>
      fetchAllPages((page, pageSize) =>
        PaymentsLogService.list(tenant!, {
          page,
          pageSize,
          forExport: true,
          filters: {
            statuses: ACCOUNTANT_EXPORT_STATUSES,
            dateFrom: range!.startDate,
            dateTo: range!.endDate,
          },
        }),
      ),
    enabled: !!tenant?.id && !!range,
    staleTime: 60_000,
  });
}

/**
 * Income imported from a spreadsheet between two dates (inclusive), all pages. Only rows that are
 * not yet a payment: once a receipt is sent the row is a payment and counts there
 * (studio_paid_between, the Finance total's rule).
 */
export function useImportedIncome(range: { startDate: string; endDate: string } | null) {
  const tenant = useTenant();
  return useQuery({
    queryKey: [...queryKeys.importedIncome(tenant?.id), 'chart', range?.startDate, range?.endDate] as const,
    queryFn: (): Promise<ImportedIncomeChartRow[]> =>
      allPages<ImportedIncomeChartRow>((from, to) =>
        supabase
          .from('imported_income')
          .select('id, income_date, amount_minor, studio_method, payment_method, payment_id')
          .eq('tenant_id', tenant!.id)
          .is('payment_id', null)
          .gte('income_date', range!.startDate)
          .lte('income_date', range!.endDate)
          .order('id')
          .range(from, to),
      ),
    enabled: !!tenant?.id && !!range,
    staleTime: 60_000,
  });
}
