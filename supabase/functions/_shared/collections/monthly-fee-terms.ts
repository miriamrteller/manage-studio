/**
 * The terms a pupil's monthly place has been in, for counting which months had a class
 * (packages/shared/src/monthlyFees.ts): the class's term now, the one they joined, and those of the
 * classes they were moved from (move-students writes each move down, and changes the place's term).
 */
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { readAllFor } from "../read-all.ts";
import { firstClassMonth, type TermMonths } from "../email-dist/monthlyFees.js";
import { studioDate } from "../email-dist/studioTime.js";

export interface TermDates {
  start_date: string | null;
  end_date: string | null;
  created_at?: string | null;
}
interface Place {
  id: string;
  /** The term on the place, and the class's own term today. */
  joined: TermDates | null;
  now: TermDates | null;
  /** The class's day of the week. */
  day: number | null;
  /** When they joined. */
  since?: string | null;
}
interface Move {
  entity_id: string;
  created_at: string;
  before_state: { offering_id?: string } | null;
}
export interface PlaceTerms {
  /** None: a class without terms, open every month. */
  terms: TermMonths[];
  /** The first month with a class of the term they joined first; null when it had none. */
  joinedFrom: string | null;
}

const LONG_AGO = "0000-00";

const termOf = (season: TermDates | null, day: number | null): TermMonths | null =>
  season?.start_date ? { from: firstClassMonth(season.start_date, day), to: season.end_date?.slice(0, 7) ?? null } : null;

const monthOf = (at: string) => studioDate(new Date(at)).slice(0, 7);

/** Pure: one place's terms. `from`: the classes it was moved from, oldest first. */
export function placeTerms(
  place: Omit<Place, "id">,
  from: Array<{ movedAt: string; season: TermDates | null; day: number | null }> = [],
): PlaceTerms {
  const now = termOf(place.now, place.day);
  if (!now) return { terms: [], joinedFrom: from.length ? null : termOf(place.joined, place.day)?.from ?? null };
  // A class with no term was open every month, until they were moved out of it.
  const before = from.map((m) => termOf(m.season, m.day) ?? { from: LONG_AGO, to: monthOf(m.movedAt) });
  const joined = termOf(place.joined, place.day);
  const termMade = place.now?.created_at;
  if (!joined && before.length === 0 && place.since && termMade && place.since < termMade) {
    // They joined before the class had a term: it was open until it was given one.
    before.push({ from: LONG_AGO, to: monthOf(termMade) });
  }
  const first = before[0] ?? joined ?? now;
  return { terms: [now, ...(joined ? [joined] : []), ...before], joinedFrom: first.from === LONG_AGO ? null : first.from };
}

/** Every place's terms. Throws when they can't be read. */
export async function loadTerms(service: SupabaseClient, tenantId: string, places: Place[]): Promise<(id: string) => PlaceTerms> {
  const moves = await readAllFor<Move>(places.filter((p) => p.now?.start_date).map((p) => p.id), (some, from, to) =>
    service
      .from("audit_log")
      .select("id, entity_id, created_at, before_state")
      .eq("tenant_id", tenantId)
      .eq("entity_type", "engagement")
      .eq("action", "admin.student_moved_class")
      .in("entity_id", some)
      .order("id")
      .range(from, to));
  const classIds = [...new Set(moves.map((m) => m.before_state?.offering_id).filter((id): id is string => !!id))];
  const classes = await readAllFor<{ id: string; day_of_week: number | null; season: TermDates | TermDates[] | null }>(classIds, (some, from, to) =>
    service
      .from("offerings")
      .select("id, day_of_week, season:seasons(start_date, end_date)")
      .eq("tenant_id", tenantId)
      .in("id", some)
      .order("id")
      .range(from, to));
  const found = new Map(places.map((place) => {
    const from = moves
      .filter((m) => m.entity_id === place.id)
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((m) => {
        const was = classes.find((c) => c.id === m.before_state?.offering_id);
        return { movedAt: m.created_at, season: (Array.isArray(was?.season) ? was.season[0] : was?.season) ?? null, day: was?.day_of_week ?? null };
      });
    return [place.id, placeTerms(place, from)] as const;
  }));
  return (id) => found.get(id) ?? { terms: [], joinedFrom: null };
}
