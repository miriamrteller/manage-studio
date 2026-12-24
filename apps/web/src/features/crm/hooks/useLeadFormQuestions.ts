import { useQuery } from '@tanstack/react-query';
import {
  EMPTY_LEAD_FORM,
  formQuestions,
  leadFormKindFor,
  parseLeadFormConfig,
  questionsForForm,
  type ClassOption,
  type FormQuestion,
  type LeadFormConfig,
} from '@shared/index';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';

import { queryKeys } from '@/lib/queryKeys';
/**
 * The studio's extra enquiry questions for the public form, and its own words and field
 * order: its saved config
 * (get_lead_form) and, when the class question is on, its public classes.
 * Any failure shows just the built-in fields: the form must keep working.
 */
export function useLeadFormQuestions(
  /** A named form's question subset (null = all the studio's questions). */
  keys?: readonly string[] | null,
): { questions: FormQuestion[]; config: LeadFormConfig; loading: boolean } {
  const tenant = useTenant();
  const kind = leadFormKindFor({
    teachesClasses: tenant?.profile?.teachesClasses,
    paymentFlow: tenant?.profile?.paymentFlow,
    preset: tenant?.business_preset,
  });
  const query = useQuery({
    queryKey: queryKeys.leadFormQuestions(tenant?.id, kind),
    enabled: Boolean(tenant?.id),
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<{ questions: FormQuestion[]; config: LeadFormConfig }> => {
      const { data, error } = await supabase.rpc('get_lead_form', { p_tenant_id: tenant!.id });
      if (error) return { questions: [], config: EMPTY_LEAD_FORM };
      const config = parseLeadFormConfig(data);
      let classes: ClassOption[] = [];
      if (kind === 'classes' && config.presets.class_interest?.enabled && tenant?.subdomain) {
        const res = await supabase.rpc('get_public_offerings_by_subdomain', { p_subdomain: tenant.subdomain });
        const rows = (res.data ?? []) as Array<{ id: string; name: string; day_of_week?: number | null; start_time?: string | null }>;
        const seen = new Set<string>();
        classes = rows
          .filter((r) => !seen.has(r.id) && seen.add(r.id))
          .map((r) => ({ id: r.id, name: r.name, day_of_week: r.day_of_week ?? null, start_time: r.start_time ?? null }));
      }
      return { questions: formQuestions(config, kind, classes), config };
    },
  });
  return {
    questions: questionsForForm(query.data?.questions ?? [], keys),
    // The studio's own words, field order and phone/message settings.
    config: query.data?.config ?? EMPTY_LEAD_FORM,
    loading: query.isLoading,
  };
}
