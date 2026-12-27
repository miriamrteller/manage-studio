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

/** The lookups, in the order the AI is told about them. */
export const STUDIO_LOOKUPS = ['person_money', 'who_owes', 'income', 'contact'] as const;
export type StudioLookupKind = (typeof STUDIO_LOOKUPS)[number];

/** Lookups about one client: they need a "[person N]" from the question. */
export const PERSON_LOOKUPS: ReadonlySet<StudioLookupKind> = new Set(['person_money', 'contact']);

export const LOOKUP_PERIODS = ['this_month', 'last_month'] as const;
export type LookupPeriod = (typeof LOOKUP_PERIODS)[number];

/** What the AI chose. `person` is the number N of "[person N]", or null. */
export interface StudioLookup {
  kind: StudioLookupKind;
  person: number | null;
  period: LookupPeriod;
}

/** What each lookup is for, for the AI (English: it is told to understand any language). */
export const LOOKUP_DESCRIPTIONS: Record<StudioLookupKind, string> = {
  person_money:
    'One client: have they paid, what do they still owe, when did they last pay. Needs a person.',
  who_owes: 'Which clients owe the studio money, and how much in all.',
  income: 'How much money came in, this month or last month.',
  contact: "One client's email and phone number. Needs a person.",
};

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
  // Hebrew
  'את', 'של', 'על', 'עם', 'מי', 'מה', 'כמה', 'האם', 'כבר', 'עוד', 'לי', 'שלי', 'היום', 'מחר',
  'החודש', 'השבוע', 'שילם', 'שילמה', 'שילמו', 'חייב', 'חייבת', 'חייבים', 'כסף', 'טלפון', 'מייל',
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
