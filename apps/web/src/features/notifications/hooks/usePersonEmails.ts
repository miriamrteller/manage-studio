import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import { queryKeys } from '@/lib/queryKeys';

const SHOWN = 5;

export interface SentEmail {
  id: string;
  subject: string | null;
  sent_at: string | null;
  created_at: string;
  status: string;
}

/** The last few emails sent to one person, from the delivery history (Notifications › History). */
export function usePersonEmails(personId: string) {
  const tenant = useTenant();
  return useQuery({
    queryKey: queryKeys.notificationLog(tenant?.id, 'person', personId),
    enabled: Boolean(tenant?.id),
    queryFn: async (): Promise<SentEmail[]> => {
      const { data, error } = await supabase
        .from('notification_log')
        .select('id, subject, sent_at, created_at, status')
        .eq('tenant_id', tenant!.id)
        .eq('recipient_person_id', personId)
        .order('created_at', { ascending: false })
        .limit(SHOWN);
      if (error) throw error;
      return (data ?? []) as SentEmail[];
    },
  });
}
