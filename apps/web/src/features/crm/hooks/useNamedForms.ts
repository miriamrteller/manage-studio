import { useQuery } from '@tanstack/react-query';
import { useTenant } from '@/hooks/useTenant';
import { listNamedForms, namedFormCounts } from '../services/leadFormsService';

import { queryKeys } from '@/lib/queryKeys';
export function useNamedForms() {
  const tenant = useTenant();
  const forms = useQuery({
    queryKey: queryKeys.namedLeadForms(tenant?.id),
    enabled: Boolean(tenant?.id),
    queryFn: () => listNamedForms(tenant!.id),
  });
  const counts = useQuery({
    queryKey: queryKeys.namedLeadFormCounts(tenant?.id),
    enabled: Boolean(tenant?.id),
    queryFn: () => namedFormCounts(tenant!.id),
  });
  return { forms: forms.data ?? [], counts: counts.data ?? {}, isLoading: forms.isLoading, error: forms.error as Error | null };
}
