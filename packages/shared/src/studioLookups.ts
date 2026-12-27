/**
 * "Ask OpalSwift about your studio" (owner yes, 24 Dec 2026): the lookups Ask OpalSwift can
 * run on the studio's own records, and the name removal that runs in the browser before a
 * question is sent.
 *
 * How it works: the AI only picks one lookup from STUDIO_LOOKUPS. The app runs it with the
 * admin's own sign-in, using the same rules as the page it links to, and writes the answer
 * itself. No record is ever sent to the AI. What the admin types is sent, with the clients'
 * names that removeClientNames() recognises swapped for "[person 1]", "[person 2]"…
 *
 * Name removal is a best effort, not a guarantee: it catches full names, a first or last name
 * on its own, Hebrew with prefix letters (למאיה, ושמאיה) and small typos. It misses
 * nicknames, spellings far from the record, a name in the other language's letters and
 * anyone not in the records yet. The wording everywhere says so: what you type is sent,
 * your records are not.
 */

import { addStudioDays, studioDate } from './studioTime.js';

/** The lookups, in the order the AI is told about them. */
export const STUDIO_LOOKUPS = [
  'person_money',
  'who_owes',
  'income',
  'contact',
  // Step 2 (owner yes, 24 Dec 2026): classes, appointments and projects.
  'class_register',
  'person_classes',
  'class_card',
  'next_booking',
  'booked',
  'missed',
  'person_projects',
  'quotes_waiting',
] as const;
export type StudioLookupKind = (typeof STUDIO_LOOKUPS)[number];

/** Lookups about one client: they need a "[person N]" from the question. */
export const PERSON_LOOKUPS: ReadonlySet<StudioLookupKind> = new Set([
  'person_money',
  'contact',
  'person_classes',
  'class_card',
  'next_booking',
  'person_projects',
]);

/** Lookups about one class: they use the words that name it ("Tuesday ballet"). */
export const CLASS_LOOKUPS: ReadonlySet<StudioLookupKind> = new Set(['class_register']);

export const LOOKUP_PERIODS = ['today', 'tomorrow', 'this_week', 'next_week', 'this_month', 'last_month', 'next_month'] as const;
export type LookupPeriod = (typeof LOOKUP_PERIODS)[number];

/**
 * What the AI chose. `person` is the number N of "[person N]", or null. `about` is the words of
 * the question that name a class ("Tuesday ballet"), "" when there are none; the app matches
 * them to the studio's classes itself.
 */
export interface StudioLookup {
  kind: StudioLookupKind;
  person: number | null;
  period: LookupPeriod;
  about?: string;
}

/** What each lookup is for, for the AI (English: it is told to understand any language). */
export const LOOKUP_DESCRIPTIONS: Record<StudioLookupKind, string> = {
  person_money:
    'One client: have they paid, what do they still owe (also for a project: deposit, what is left to pay), when did they last pay. Needs a person.',
  who_owes: 'Which clients owe the studio money, and how much in all (also "who hasn\'t paid for December?").',
  income: 'How much money came in, in a period.',
  contact: "One client's email and phone number. Needs a person.",
  class_register:
    'One class: who is in it, and who came to its last session (or who missed it). Put the words that name the class in "about".',
  person_classes:
    "One client's classes: which classes they are in, whether a form still needs signing, and who their parent is. Needs a person.",
  class_card: "One client's class cards: how many classes are left, and until when. Needs a person.",
  next_booking: "One client's next appointment, session or booked project, and when it is. Needs a person.",
  booked: 'Who is booked (appointments and projects) in a period: today, tomorrow, this week, this month...',
  missed: 'Who missed an appointment (no-show) in a period.',
  person_projects:
    "One client's projects (photo shoots, jobs): when, where they stand, and whether the gallery was sent. Needs a person.",
  quotes_waiting: 'Which quotes were sent and are still waiting for the client to answer.',
};

/** What the studio works with (Settings › Business), to offer only the lookups that fit it. */
export interface LookupModes {
  classes: boolean;
  classCards: boolean;
  appointments: boolean;
  projects: boolean;
}

const LOOKUP_NEEDS: Partial<Record<StudioLookupKind, (m: LookupModes) => boolean>> = {
  class_register: (m) => m.classes,
  person_classes: (m) => m.classes,
  class_card: (m) => m.classes && m.classCards,
  next_booking: (m) => m.appointments || m.projects,
  booked: (m) => m.appointments || m.projects,
  missed: (m) => m.appointments,
  person_projects: (m) => m.projects,
  quotes_waiting: (m) => m.projects,
};

/** The lookups that fit this studio, in STUDIO_LOOKUPS order. Money lookups fit every studio. */
export function lookupsFor(modes: LookupModes): StudioLookupKind[] {
  return STUDIO_LOOKUPS.filter((k) => LOOKUP_NEEDS[k]?.(modes) ?? true);
}

export interface NamedPerson {
  id: string;
  name: string;
}

/** One "[person N]" in the question and the clients it could be (more than one: ask which). */
export interface PersonRef {
  n: number;
  /** The words as typed, shown back in "Which Maya did you mean?". Never sent. */
  typed: string;
  ids: string[];
}

export interface RemovedNames {
  /** The question to send, with recognised names swapped for "[person N]". */
  text: string;
  refs: PersonRef[];
}

/** Words that are never taken for a name on their own (a full name still matches). */
const NOT_NAMES = new Set([
  // English
  'a', 'an', 'and', 'are', 'can', 'did', 'do', 'does', 'for', 'from', 'has', 'have', 'her', 'his',
  'how', 'in', 'is', 'it', 'last', 'many', 'may', 'me', 'money', 'month', 'much', 'my', 'next',
  'of', 'on', 'or', 'owe', 'owes', 'paid', 'pay', 'the', 'their', 'this', 'to', 'today',
  'tomorrow', 'week', 'what', 'when', 'who', 'will', 'with', 'yet', 'you', 'your',
  'class', 'classes', 'card', 'lesson', 'session', 'booked', 'booking', 'appointment', 'project',
  'shoot', 'quote', 'gallery', 'form', 'parent', 'mum', 'dad', 'come', 'came', 'left',
  // Hebrew
  'את', 'של', 'על', 'עם', 'מי', 'מה', 'כמה', 'האם', 'כבר', 'עוד', 'לי', 'שלי', 'היום', 'מחר',
  'החודש', 'השבוע', 'שילם', 'שילמה', 'שילמו', 'חייב', 'חייבת', 'חייבים', 'כסף', 'טלפון', 'מייל',
  'שיעור', 'שיעורים', 'כרטיסייה', 'תור', 'פגישה', 'פרויקט', 'הצעה', 'גלריה', 'טופס', 'הורה', 'אמא',
  'אבא', 'הגיע', 'הגיעה', 'נשאר', 'נשארו', 'הבא', 'הבאה', 'רשום', 'רשומה', 'רשומים',
]);

/** Hebrew letters that join the front of a word: ו ה ש ל ב מ כ (up to two, as in "ושמאיה"). */
const HEBREW_PREFIX = /^[והשלבמכ]{1,2}/;

const WORD = /[\p{L}\p{M}'’-]+/gu;

function norm(word: string): string {
  // "Maya's" is Maya.
  return word.toLocaleLowerCase().normalize('NFC').replace(/[’']/g, "'").replace(/'s$/, '');
}

/** True when a and b differ by at most one letter (added, dropped or changed). */
function oneOff(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** Does a typed word match one word of a name? Small typos only on longer words. */
function wordMatches(typed: string, nameWord: string): boolean {
  if (typed === nameWord) return true;
  if (typed.length >= 4 && nameWord.length >= 4 && oneOff(typed, nameWord)) return true;
  const bare = typed.replace(HEBREW_PREFIX, '');
  if (bare !== typed && bare.length >= 2) {
    // Try one and two prefix letters: "למאיה" → "מאיה", "ושמאיה" → "מאיה".
    for (const cut of [typed.slice(1), bare]) {
      if (cut === nameWord || (cut.length >= 4 && nameWord.length >= 4 && oneOff(cut, nameWord))) return true;
    }
  }
  return false;
}

interface Token {
  word: string;
  start: number;
  end: number;
}

function tokens(text: string): Token[] {
  return [...text.matchAll(WORD)].map((m) => ({ word: norm(m[0]), start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
}

/**
 * Swaps the clients' names the app recognises for "[person 1]", "[person 2]"… Full names
 * first (two or more words in a row), then a first or last name on its own. The same words
 * typed twice get the same number. `existing` keeps the numbers of earlier questions in the
 * chat, so "and her sister?" style follow-ups line up.
 */
export function removeClientNames(question: string, people: readonly NamedPerson[], existing: readonly PersonRef[] = []): RemovedNames {
  const names = people
    .map((p) => ({ id: p.id, words: tokens(p.name).map((t) => t.word) }))
    .filter((p) => p.words.length > 0);
  const toks = tokens(question);
  const refs: PersonRef[] = existing.map((r) => ({ ...r, ids: [...r.ids] }));
  const spans: { start: number; end: number; n: number }[] = [];
  let i = 0;
  while (i < toks.length) {
    let best: { len: number; ids: string[] } | null = null;
    // Longest run of words that matches the start of someone's name, or their whole name.
    for (const p of names) {
      let len = 0;
      while (len < p.words.length && i + len < toks.length && wordMatches(toks[i + len].word, p.words[len])) len++;
      // A whole name, or first + last of a longer name.
      const whole = len === p.words.length && len >= 2;
      const firstLast =
        p.words.length > 2 &&
        i + 1 < toks.length &&
        wordMatches(toks[i].word, p.words[0]) &&
        wordMatches(toks[i + 1].word, p.words[p.words.length - 1]);
      const runLen = whole ? len : firstLast ? 2 : 0;
      if (runLen >= 2) {
        if (!best || runLen > best.len) best = { len: runLen, ids: [p.id] };
        else if (runLen === best.len && !best.ids.includes(p.id)) best.ids.push(p.id);
      }
    }
    if (!best && !NOT_NAMES.has(toks[i].word.replace(HEBREW_PREFIX, '')) && !NOT_NAMES.has(toks[i].word)) {
      // One word: anyone whose first or last name it is.
      // Exact matches win over near ones: "Dana" is Dana, not also Dina.
      const word = toks[i].word;
      const exact = names.filter((p) => p.words.includes(word)).map((p) => p.id);
      const ids = exact.length > 0 ? exact : names.filter((p) => p.words.some((w) => wordMatches(word, w))).map((p) => p.id);
      if (ids.length > 0) best = { len: 1, ids: [...new Set(ids)] };
    }
    if (!best) {
      i++;
      continue;
    }
    const start = toks[i].start;
    const end = toks[i + best.len - 1].end;
    const typed = question.slice(start, end);
    const key = norm(typed);
    let ref = refs.find((r) => norm(r.typed) === key);
    if (!ref) {
      ref = { n: refs.length + 1, typed, ids: best.ids };
      refs.push(ref);
    }
    spans.push({ start, end, n: ref.n });
    i += best.len;
  }
  let text = '';
  let at = 0;
  for (const s of spans) {
    text += `${question.slice(at, s.start)}[person ${s.n}]`;
    at = s.end;
  }
  text += question.slice(at);
  return { text, refs };
}

/** Day of the week (0 Sunday … 6 Saturday) for weekday words, English and Hebrew. */
const WEEKDAYS: Record<string, number> = {
  sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2, wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4, friday: 5, fri: 5, saturday: 6, sat: 6,
  ראשון: 0, שני: 1, שלישי: 2, רביעי: 3, חמישי: 4, שישי: 5, שבת: 6,
};

/** Words around a class name that don't name it: "the", "class", "on", "יום"... */
const NOT_CLASS_WORDS = new Set([...NOT_NAMES, 'at', 'יום', 'בימי', 'ימי', 'group', 'קבוצה', 'קבוצת', 'חוג', 'החוג']);

function weekdayOf(word: string): number | null {
  if (word in WEEKDAYS) return WEEKDAYS[word];
  const bare = word.replace(HEBREW_PREFIX, '');
  for (const cut of [word.slice(1), bare]) if (cut in WEEKDAYS) return WEEKDAYS[cut];
  // "Tuesdays".
  if (word.endsWith('s') && word.slice(0, -1) in WEEKDAYS) return WEEKDAYS[word.slice(0, -1)];
  return null;
}

export interface NamedClass {
  id: string;
  name: string;
  /** 0 Sunday … 6 Saturday, null when it has no weekly day. */
  day_of_week: number | null;
}

/**
 * The studio's classes that the words name ("Tuesday ballet", "בלט של יום שלישי"): every other
 * word must match a word of the class name, and a weekday must be the class's day. No words, or
 * nothing that fits: no classes (the app then lists them all to choose from). Same typo and
 * Hebrew-prefix rules as names.
 */
export function matchClasses(about: string, classes: readonly NamedClass[]): string[] {
  const words = tokens(about).map((t) => t.word);
  const days = words.map(weekdayOf).filter((d): d is number => d !== null);
  const rest = words.filter((w) => weekdayOf(w) === null && !NOT_CLASS_WORDS.has(w) && !NOT_CLASS_WORDS.has(w.replace(HEBREW_PREFIX, '')));
  if (days.length === 0 && rest.length === 0) return [];
  return classes
    .filter((c) => {
      const nameWords = tokens(c.name).map((t) => t.word);
      // The day can also be written in the class's own name ("Ballet Tuesday").
      const onDay = (d: number) => c.day_of_week === d || nameWords.some((n) => weekdayOf(n) === d);
      if (days.length > 0 && !days.some(onDay)) return false;
      return rest.every((w) => nameWords.some((n) => wordMatches(w, n)));
    })
    .map((c) => c.id);
}

/**
 * The studio calendar days (YYYY-MM-DD, both included) a period covers, in Israel time. Weeks
 * run Sunday to Saturday, as the studio's diary shows them.
 */
export function lookupPeriodRange(period: LookupPeriod, now: Date = new Date()): { startDate: string; endDate: string } {
  const today = studioDate(now);
  const weekStart = addStudioDays(today, -new Date(`${today}T12:00:00Z`).getUTCDay());
  const monthOf = (offset: number) => {
    const [y, m] = today.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1 + offset, 1, 12));
    const last = new Date(Date.UTC(y, m + offset, 0, 12));
    return { startDate: first.toISOString().slice(0, 10), endDate: last.toISOString().slice(0, 10) };
  };
  switch (period) {
    case 'today':
      return { startDate: today, endDate: today };
    case 'tomorrow': {
      const d = addStudioDays(today, 1);
      return { startDate: d, endDate: d };
    }
    case 'this_week':
      return { startDate: weekStart, endDate: addStudioDays(weekStart, 6) };
    case 'next_week':
      return { startDate: addStudioDays(weekStart, 7), endDate: addStudioDays(weekStart, 13) };
    case 'last_month':
      return monthOf(-1);
    case 'next_month':
      return monthOf(1);
    default:
      return monthOf(0);
  }
}
