import { supabase } from '@/lib/supabase';

export interface MySetupCall {
  offering_id: string;
  subdomain: string;
  price_minor: number;
  currency: string;
  duration_mins: number;
  /** The studio has a founder place whose call is free, with this code. */
  free_code: string | null;
  email: string | null;
  /** No plan yet: what it pays comes off its first plan payment. */
  comes_off_plan: boolean;
}

/** OpalSwift's set-up call for this studio, or null when there is none to book. */
export async function fetchMySetupCall(): Promise<MySetupCall | null> {
  const { data, error } = await supabase.rpc('my_setup_call');
  if (error) throw error;
  return ((data as MySetupCall[] | null) ?? [])[0] ?? null;
}
