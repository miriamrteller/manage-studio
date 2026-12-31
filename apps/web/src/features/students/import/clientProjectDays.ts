import { studioDate } from '@shared/studioTime';
import { supabase } from '@/lib/supabase';
import { turnedRound } from '@/features/import/sheetDates';
import { normalise } from '@/features/finance-admin/import/importRows';
import { fetchAllPages } from '@/features/finance-admin/lib/pagedFetch';
import type { ImportClient } from './clientImportRows';

/** The dated projects clients have already: "name|day" for each client. */
export type ProjectDays = ReadonlyMap<string, ReadonlySet<string>>;

const dayKey = (name: string, day: string) => `${normalise(name)}|${day}`;
/** Clients asked about in one call, so the address stays short. */
const CLIENTS = 60;

export async function readProjectDays(tenantId: string, personIds: readonly string[]): Promise<ProjectDays> {
  const out = new Map<string, Set<string>>();
  for (let i = 0; i < personIds.length; i += CLIENTS) {
    const ids = personIds.slice(i, i + CLIENTS);
    const rows = await fetchAllPages(async (page, size) => {
      const { data, error, count } = await supabase
        .from('engagements')
        .select('person_id, booked_starts_at, offerings(name)', { count: 'exact' })
        .eq('tenant_id', tenantId)
        .in('person_id', ids)
        .neq('status', 'cancelled')
        .not('booked_starts_at', 'is', null)
        .order('id')
        .range((page - 1) * size, page * size - 1);
      if (error) throw error;
      return { rows: data ?? [], totalCount: count ?? 0 };
    });
    for (const r of rows) {
      // One offering, which the types give as a list.
      const offering = [r.offerings].flat()[0] as { name: string } | null | undefined;
      if (!r.person_id || !r.booked_starts_at || !offering) continue;
      const days = out.get(r.person_id) ?? new Set<string>();
      days.add(dayKey(offering.name, studioDate(new Date(r.booked_starts_at))));
      out.set(r.person_id, days);
    }
  }
  return out;
}

/** Clients who are here already and have a project whose day and month could be swapped. */
export function toLookUp(clients: ReadonlyArray<ImportClient>): string[] {
  return clients.flatMap((c) => (c.person_id && c.shoots?.some((s) => s.date && ![null, s.date].includes(turnedRound(s.date))) ? [c.person_id] : []));
}

/**
 * Pure: a project the client has already with its day and month swapped is not added beside
 * itself, and is counted so the studio is told. One the sheet lists on both days is two projects.
 */
export function withoutSwappedProjects<C extends ImportClient>(clients: readonly C[], here: ProjectDays): { clients: C[]; swapped: number } {
  let swapped = 0;
  const out = clients.map((c) => {
    const days = c.person_id ? here.get(c.person_id) : undefined;
    if (!days || !c.shoots?.length) return c;
    const inSheet = new Set(c.shoots.flatMap((s) => (s.date ? [dayKey(s.name, s.date)] : [])));
    const shoots = c.shoots.filter((s) => {
      const other = s.date ? turnedRound(s.date) : null;
      if (!s.date || !other || other === s.date || days.has(dayKey(s.name, s.date))) return true;
      const key = dayKey(s.name, other);
      return !days.has(key) || inSheet.has(key);
    });
    swapped += c.shoots.length - shoots.length;
    return shoots.length === c.shoots.length ? c : { ...c, shoots };
  });
  return { clients: out, swapped };
}
