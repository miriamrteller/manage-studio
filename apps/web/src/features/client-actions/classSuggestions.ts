import { ageAt } from '@/features/enrolment/lib/check-requirements';

/** What we know about someone that points to classes (a lead's enquiry, a child's birthday). */
export interface ClassHints {
  /** Classes they asked about (a lead's class, a class picked on a form). */
  offeringIds?: string[];
  /** Free text they wrote or picked (interest, form answers): a class name in it counts. */
  texts?: string[];
  /** Birth dates of the children: a class whose ages fit counts. */
  birthDates?: string[];
}

interface SuggestableClass {
  id: string;
  name: string;
  min_age?: number | null;
  max_age?: number | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Pure: class ids found among a lead's form answer values. */
export function idsInAnswers(answers: Record<string, { value: unknown }> | null | undefined): string[] {
  const out: string[] = [];
  for (const answer of Object.values(answers ?? {})) {
    const values = Array.isArray(answer?.value) ? answer.value : [answer?.value];
    for (const v of values) if (typeof v === 'string' && UUID_RE.test(v)) out.push(v);
  }
  return out;
}

/**
 * Pure: the classes to tick first for one person: the ones they asked about, any class named in
 * what they wrote, and the classes whose ages fit their child. In the studio's class order.
 */
export function suggestClasses(classes: readonly SuggestableClass[], hints: ClassHints | undefined, today: Date = new Date()): string[] {
  if (!hints) return [];
  const asked = new Set(hints.offeringIds ?? []);
  const text = (hints.texts ?? []).join(' \n ').toLowerCase();
  const ages = (hints.birthDates ?? [])
    .map((d) => ageAt(d, today))
    .filter((a): a is number => typeof a === 'number' && Number.isFinite(a));
  return classes
    .filter((c) => {
      if (asked.has(c.id)) return true;
      if (c.name.trim().length >= 3 && text.includes(c.name.trim().toLowerCase())) return true;
      const hasAges = c.min_age != null || c.max_age != null;
      return (
        hasAges &&
        ages.some((age) => (c.min_age == null || age >= c.min_age) && (c.max_age == null || age <= c.max_age))
      );
    })
    .map((c) => c.id);
}

/** Pure: for several people, the classes suggested for every one of them (one choice for all). */
export function commonSuggestions(perPerson: string[][]): string[] {
  if (perPerson.length === 0) return [];
  const [first, ...rest] = perPerson;
  return first.filter((id) => rest.every((list) => list.includes(id)));
}
