/**
 * What each language needs to put a studio's own word for its work (Projects, Shoots, Jobs, ...)
 * into a sentence: the words themselves and the language's grammar around them. One entry per
 * language; the rules that are the same everywhere are in config/studio-words.ts.
 */
import type { Language } from './languages.js'

export type Gender = 'm' | 'f'
/** A word in one language. `gender` only where the language's sentences follow it (Hebrew). */
export interface WordForms {
  one: string
  many: string
  gender?: Gender
}

export type WordId =
  | 'projects' | 'shoots' | 'jobs' | 'appointments' | 'sessions'
  | 'meetings' | 'treatments' | 'events' | 'visits' | 'cases'

/** One place in a text: which form of the word it asks for (see the tokens in config/studio-words.ts). */
export interface WordPlace {
  many: boolean
  /** %a_project%, %A_project%, %the_project% */
  before: 'a_' | 'A_' | 'the_' | null
  /** %project_def%: "the" is already in the letter before the word (Hebrew ל/ב/כ). */
  definite: boolean
  /** %Project% */
  capital: boolean
}

export interface WordGrammar {
  words: Record<WordId, WordForms>
  /** What a client reads where the studio's own word is office talk. */
  booking: WordForms
  /** Whether the studio is asked for a gender with its own word. */
  gendered: boolean
  put(word: WordForms, place: WordPlace): string
  /** "the project" as one word or phrase. */
  the(word: string): string
  /** A first guess at an own word's other forms, for the studio to correct. */
  guess(one: string): WordForms
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

const english: WordGrammar = {
  words: {
    projects: { one: 'project', many: 'projects' },
    shoots: { one: 'shoot', many: 'shoots' },
    jobs: { one: 'job', many: 'jobs' },
    appointments: { one: 'appointment', many: 'appointments' },
    sessions: { one: 'session', many: 'sessions' },
    meetings: { one: 'meeting', many: 'meetings' },
    treatments: { one: 'treatment', many: 'treatments' },
    events: { one: 'event', many: 'events' },
    visits: { one: 'visit', many: 'visits' },
    cases: { one: 'case', many: 'cases' },
  },
  booking: { one: 'booking', many: 'bookings' },
  gendered: false,
  the: (word) => `the ${word}`,
  put(word, place) {
    const plain = place.many ? word.many : word.one
    if (place.before === 'the_') return `the ${plain}`
    if (place.before) {
      const article = /^[aeiou]/i.test(plain) ? 'an' : 'a'
      return `${place.before === 'A_' ? capital(article) : article} ${plain}`
    }
    return place.capital ? capital(plain) : plain
  },
  guess(one) {
    const word = one.trim()
    if (!word) return { one: '', many: '' }
    if (/[^aeiou]y$/i.test(word)) return { one: word, many: `${word.slice(0, -1)}ies` }
    return { one: word, many: /(s|x|z|ch|sh)$/i.test(word) ? `${word}es` : `${word}s` }
  },
}

/** ה on a single word, and on the last word of a pair ("יום הצילום"). */
const hebrewThe = (text: string) => {
  const at = text.lastIndexOf(' ')
  return at < 0 ? `ה${text}` : `${text.slice(0, at + 1)}ה${text.slice(at + 1)}`
}

const hebrew: WordGrammar = {
  words: {
    projects: { one: 'פרויקט', many: 'פרויקטים', gender: 'm' },
    shoots: { one: 'צילום', many: 'צילומים', gender: 'm' },
    jobs: { one: 'עבודה', many: 'עבודות', gender: 'f' },
    appointments: { one: 'תור', many: 'תורים', gender: 'm' },
    sessions: { one: 'מפגש', many: 'מפגשים', gender: 'm' },
    meetings: { one: 'פגישה', many: 'פגישות', gender: 'f' },
    treatments: { one: 'טיפול', many: 'טיפולים', gender: 'm' },
    events: { one: 'אירוע', many: 'אירועים', gender: 'm' },
    visits: { one: 'ביקור', many: 'ביקורים', gender: 'm' },
    cases: { one: 'תיק', many: 'תיקים', gender: 'm' },
  },
  booking: { one: 'הזמנה', many: 'הזמנות', gender: 'f' },
  gendered: true,
  the: hebrewThe,
  put(word, place) {
    const plain = place.many ? word.many : word.one
    if (place.before === 'the_') return hebrewThe(plain)
    return place.definite && plain.includes(' ') ? hebrewThe(plain) : plain
  },
  guess(one) {
    const word = one.trim()
    if (!word) return { one: '', many: '', gender: 'm' }
    if (/ה$/.test(word)) return { one: word, many: `${word.slice(0, -1)}ות`, gender: 'f' }
    if (/ית$/.test(word)) return { one: word, many: `${word.slice(0, -1)}ות`, gender: 'f' }
    if (/ות$/.test(word)) return { one: word, many: `${word.slice(0, -1)}יות`, gender: 'f' }
    const last: Record<string, string> = { ם: 'מ', ן: 'נ', ץ: 'צ', ף: 'פ', ך: 'כ' }
    const stem = word.slice(0, -1) + (last[word.slice(-1)] ?? word.slice(-1))
    return { one: word, many: `${stem}ים`, gender: 'm' }
  },
}

export const WORD_GRAMMAR: Record<Language, WordGrammar> = { en: english, he: hebrew }
