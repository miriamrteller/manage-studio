import { useQuery } from '@tanstack/react-query';
import { cleanEnrolText, enrolStandardText, parseEnrolText, type EnrolText } from '@shared/index';
import { supabase } from '@/lib/supabase';
import { useTenant } from '@/hooks/useTenant';
import queryClient from '@/lib/query-client';

/**
 * The studio's own words for the "reminder to enrol" email (owner, 16 Dec 2026), saved in
 * tenants.class_reminders.enrol_text = { en, he }. One wording for every enrol reminder: the ones
 * the studio sends and the automatic ones. Empty = our standard words.
 */
export const ENROL_TEXT_QUERY_KEY = 'enrol-text';

/** Saved words per language, or '' when the studio uses our standard words. */
export function useEnrolText(enabled = true) {
  const tenant = useTenant();
  return useQuery({
    queryKey: [ENROL_TEXT_QUERY_KEY, tenant?.id],
    enabled: enabled && Boolean(tenant?.id),
    queryFn: async (): Promise<EnrolText> => {
      const { data, error } = await supabase.from('tenants').select('class_reminders').eq('id', tenant!.id).single();
      if (error) throw error;
      return parseEnrolText((data as { class_reminders?: unknown } | null)?.class_reminders);
    },
  });
}

/** What the boxes start with: the saved words, else our standard words for this studio. */
export function enrolTextForEditing(saved: EnrolText | null | undefined, studio: string): EnrolText {
  const standard = enrolStandardText(studio);
  return { en: saved?.en || standard.en, he: saved?.he || standard.he };
}

/** What to save: the boxes, cleaned; a box left as our standard words (or empty) saves as ''. */
export function enrolTextToSave(draft: EnrolText, studio: string): EnrolText {
  const standard = enrolStandardText(studio);
  const pick = (lng: 'en' | 'he') => {
    const v = cleanEnrolText(draft[lng]);
    return v === standard[lng] ? '' : v;
  };
  return { en: pick('en'), he: pick('he') };
}

/** Saves the words, keeping every other automatic email setting in class_reminders. */
export async function saveEnrolText(tenantId: string, text: EnrolText): Promise<void> {
  const { data: current, error: readError } = await supabase
    .from('tenants')
    .select('class_reminders')
    .eq('id', tenantId)
    .single();
  if (readError) throw readError;
  const raw = (current as { class_reminders?: unknown } | null)?.class_reminders;
  const base = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const merged = { ...base, enrol_text: text };
  const { error } = await supabase.from('tenants').update({ class_reminders: merged as never }).eq('id', tenantId);
  if (error) throw error;
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: [ENROL_TEXT_QUERY_KEY] }),
    queryClient.invalidateQueries({ queryKey: ['class-reminders'] }),
  ]);
}
