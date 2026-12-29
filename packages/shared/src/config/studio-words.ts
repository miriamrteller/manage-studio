/**
 * The studio's own word for its work: Projects, Shoots, Jobs, Appointments and so on.
 *
 * One list, in every language, for the whole product. Screens and emails never type such a word:
 * a text says %project% (or %appointment%) and this file puts the studio's word there, with the
 * right "a/an" in English and the right gender in Hebrew. `studio-words-guard.test.ts` fails when
 * a text types one of these words itself.
 *
 * A studio has up to two words, one for each way of working (Settings > How you work):
 * - project: work with a quote, a deposit and a balance
 * - appointment: a time the client picks online
 *
 * Tokens (the same with "appointment"):
 *   %project% %projects% %Project% %Projects%      the word; a capital letter for English
 *   %a_project% %A_project%                        English: "a job", "an event"
 *   %the_project% %the_projects%                   Hebrew: with ה ("הצילום")
 *   %project_def%                                  Hebrew: the definite form after ל/ב/כ ("לצילום")
 *   %project:חדש|חדשה%                              Hebrew: the form that agrees (masculine|feminine)
 *   %client_project% %client_the_project% ...      the same, with the word the studio's client reads
 */
import { z } from 'zod'
import { WORD_GRAMMAR, type WordForms, type WordId } from '../i18n/studio-word-grammar.js'
import { SUPPORTED_LANGUAGES, type Language } from '../i18n/languages.js'

export type { WordForms, WordId } from '../i18n/studio-word-grammar.js'

export type WorkKind = 'project' | 'appointment'
export const WORK_KINDS: readonly WorkKind[] = ['project', 'appointment']

/** A studio's word in every language. */
export type Word = Record<Language, WordForms>

const inEveryLanguage = (pick: (language: Language) => WordForms) =>
  Object.fromEntries(SUPPORTED_LANGUAGES.map((code) => [code, pick(code)])) as Word

/** The words a studio can pick, in the order the dropdown shows them. */
export const WORD_IDS = Object.keys(WORD_GRAMMAR.en.words) as WordId[]
export const WORDS = Object.fromEntries(
  WORD_IDS.map((id) => [id, inEveryLanguage((language) => WORD_GRAMMAR[language].words[id])]),
) as Record<WordId, Word>

/** What a client reads where the studio's own word is office talk: "Your booking", not "Your job". */
const BOOKING: Word = inEveryLanguage((language) => WORD_GRAMMAR[language].booking)
const CLIENTS_READ_BOOKING: readonly WordId[] = ['projects', 'jobs', 'cases']

/** The studio's choice for one way of working: a word from the list, or its own. */
export type WordChoice = { word: WordId } | { own: Word }
export type WordChoices = Partial<Record<WorkKind, WordChoice>>

const form = z.string().trim().min(1).max(30)
const Own = z
  .record(z.string(), z.object({ one: form, many: form, gender: z.enum(['m', 'f']).optional() }))
  .refine((own) => SUPPORTED_LANGUAGES.every((code) => own[code] && (!WORD_GRAMMAR[code].gendered || own[code].gender)))
  .transform((own) => own as Word)
const Choice = z.union([z.object({ word: z.enum(WORD_IDS as [WordId, ...WordId[]]) }), z.object({ own: Own })])

/** The choices as the set-up sends them. */
export const WordChoicesSchema = z.object({ project: Choice.optional(), appointment: Choice.optional() })

/** Reads tenants.labels.words. Anything unreadable counts as not chosen. */
export function parseWordChoices(raw: unknown): WordChoices {
  const words = (raw as { words?: Record<string, unknown> } | null | undefined)?.words
  const out: WordChoices = {}
  for (const kind of WORK_KINDS) {
    const parsed = Choice.safeParse(words?.[kind])
    if (parsed.success) out[kind] = parsed.data
  }
  return out
}

/** The word a business type starts with, until the studio chooses. */
export function defaultWord(kind: WorkKind, skin: string | null | undefined): WordId {
  if (kind === 'appointment') return 'appointments'
  return skin === 'photographer' ? 'shoots' : 'projects'
}

/** The word from the list a studio uses for one way of working; null when it typed its own. */
export function wordIdFor(choices: WordChoices, kind: WorkKind, skin: string | null | undefined): WordId | null {
  const choice = choices[kind] ?? { word: defaultWord(kind, skin) }
  return 'word' in choice ? choice.word : null
}

export interface StudioWords {
  project: Word
  appointment: Word
  client: { project: Word; appointment: Word }
  /** A photography studio: its texts speak of photos and a gallery, everyone else's of files. */
  photography: boolean
}

export function resolveStudioWords(choices: WordChoices, skin: string | null | undefined): StudioWords {
  const pick = (kind: WorkKind): { word: Word; client: Word } => {
    const choice = choices[kind] ?? { word: defaultWord(kind, skin) }
    if ('own' in choice) return { word: choice.own, client: choice.own }
    return { word: WORDS[choice.word], client: CLIENTS_READ_BOOKING.includes(choice.word) ? BOOKING : WORDS[choice.word] }
  }
  const project = pick('project')
  const appointment = pick('appointment')
  return {
    project: project.word,
    appointment: appointment.word,
    client: { project: project.client, appointment: appointment.client },
    photography: skin === 'photographer',
  }
}

/** The words of a studio's row (tenants.skin and tenants.labels): what every email is written with. */
export function studioWordsOf(tenant: { skin?: unknown; labels?: unknown } | null | undefined): StudioWords {
  return resolveStudioWords(parseWordChoices(tenant?.labels), typeof tenant?.skin === 'string' ? tenant.skin : null)
}

export const GENERAL_WORDS: StudioWords = resolveStudioWords({}, 'generic')

const TOKEN =
  /%(client_)?(?:(the_|a_|A_)?(project|appointment|Project|Appointment)(s|_def)?|(project|appointment):([^%|]*)\|([^%|]*))%/g

/** Whether a text has a place for the studio's words (used by the guard tests and the text builders). */
export function hasStudioWord(text: string): boolean {
  return new RegExp(TOKEN.source).test(text)
}

/** Puts the studio's words into a text. A text without tokens comes back as it is. */
export function withStudioWords(text: string, words: StudioWords, language: Language): string {
  if (!text.includes('%')) return text
  const grammar = WORD_GRAMMAR[language]
  return text.replace(TOKEN, (_all, client, before, name, ending, agreeWith, masculine, feminine) => {
    const kind = (name ?? agreeWith).toLowerCase() as WorkKind
    const word = (client ? words.client[kind] : words[kind])[language]
    if (agreeWith) return word.gender === 'f' ? feminine : masculine
    return grammar.put(word, {
      many: ending === 's',
      before: before ?? null,
      definite: ending === '_def',
      capital: /^[A-Z]/.test(name),
    })
  })
}

/** The same for every text inside an object or list (an email's strings, a screen's texts). */
export function withStudioWordsIn<T>(value: T, words: StudioWords, language: Language): T {
  if (typeof value === 'string') return withStudioWords(value, words, language) as T
  if (Array.isArray(value)) return value.map((item) => withStudioWordsIn(item, words, language)) as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withStudioWordsIn(item, words, language)])) as T
  }
  return value
}
