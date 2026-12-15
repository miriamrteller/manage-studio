import { supabase } from '@/lib/supabase';
import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';
import { ageAt } from '@/lib/personAge';

/**
 * Moving students to another class (owner, 15 Dec 2026): People › Students ›
 * tick students › "Move to another class", or "Move the whole class". The move
 * runs in the move-students edge function; this file holds the calls and the
 * small rules the dialog shows.
 */

/** Enrolments that count as "in the class" (same as the server's MOVABLE_STATUSES). */
export const IN_CLASS_STATUSES = ['active', 'pending_payment', 'pending_waiver', 'admin_review', 'pending_offer'] as const;

export interface MoveResult {
  moved: number;
  skipped: Array<{ person_id: string; reason: 'already_in_class' | 'failed' }>;
  emailed: number;
  emailFailed: number;
}

export async function moveStudents(input: {
  fromClassId: string;
  toClassId: string;
  /** Leave out to move everyone in the class. */
  personIds?: string[];
  notify: boolean;
}): Promise<MoveResult> {
  const { data, error } = await supabase.functions.invoke('move-students', {
    body: {
      from_offering_id: input.fromClassId,
      to_offering_id: input.toClassId,
      ...(input.personIds ? { person_ids: input.personIds } : {}),
      notify: input.notify,
    },
  });
  const body = (await parseFunctionInvokeBody(data, error)) as (Partial<MoveResult> & { ok?: boolean; error?: string }) | null;
  if (!body || body.error || !body.ok) throw new Error(body?.error ?? 'Could not move the students');
  return {
    moved: body.moved ?? 0,
    skipped: body.skipped ?? [],
    emailed: body.emailed ?? 0,
    emailFailed: body.emailFailed ?? 0,
  };
}

/** How many students are in each class (class id → count). */
export async function fetchClassCounts(tenantId: string): Promise<Map<string, number>> {
  const { data, error } = await supabase
    .from('engagements')
    .select('offering_id')
    .eq('tenant_id', tenantId)
    .in('status', [...IN_CLASS_STATUSES]);
  if (error) throw error;
  return countByClass((data ?? []) as Array<{ offering_id: string | null }>);
}

export function countByClass(rows: Array<{ offering_id: string | null }>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!row.offering_id) continue;
    counts.set(row.offering_id, (counts.get(row.offering_id) ?? 0) + 1);
  }
  return counts;
}

/** The ticked students' classes: person id → the class ids they are in. */
export async function fetchClassesOf(tenantId: string, personIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (personIds.length === 0) return map;
  const { data, error } = await supabase
    .from('engagements')
    .select('person_id, offering_id')
    .eq('tenant_id', tenantId)
    .in('person_id', personIds)
    .in('status', [...IN_CLASS_STATUSES]);
  if (error) throw error;
  for (const row of (data ?? []) as Array<{ person_id: string; offering_id: string | null }>) {
    if (!row.offering_id) continue;
    map.set(row.person_id, [...(map.get(row.person_id) ?? []), row.offering_id]);
  }
  return map;
}

/** The class most of the ticked students are in: the "From" to start with. */
export function likeliestFromClass(classesOf: Map<string, string[]>, preferred?: string | null): string | null {
  const counts = new Map<string, number>();
  for (const ids of classesOf.values()) for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  if (preferred && counts.has(preferred)) return preferred;
  let best: string | null = null;
  let bestCount = 0;
  for (const [id, count] of counts) {
    if (count > bestCount) {
      best = id;
      bestCount = count;
    }
  }
  return best;
}

/** Spaces left in a class, or null when it has no limit. */
export function spacesLeft(maxCapacity: number | null | undefined, enrolled: number): number | null {
  if (maxCapacity == null || maxCapacity <= 0) return null;
  return maxCapacity - enrolled;
}

/** How many of these students are outside the class's ages today (no date of birth: not counted). */
export function outsideAges(
  people: Array<{ date_of_birth?: string | null }>,
  minAge: number | null | undefined,
  maxAge: number | null | undefined,
  today = new Date(),
): number {
  if (minAge == null && maxAge == null) return 0;
  return people.filter((p) => {
    if (!p.date_of_birth) return false;
    const age = ageAt(p.date_of_birth, today);
    if (Number.isNaN(age)) return false;
    return (minAge != null && age < minAge) || (maxAge != null && age > maxAge);
  }).length;
}
