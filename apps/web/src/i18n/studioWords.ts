import i18n, { type PostProcessorModule } from 'i18next'
import { GENERAL_WORDS, withStudioWords, type StudioWords } from '@shared/config/studio-words'
import { languageOf } from '@shared/i18n/languages'

/** i18next event: the studio's words changed, so every text on screen is read again. */
export const STUDIO_WORDS_CHANGED = 'studioWordsChanged'

let current: StudioWords = GENERAL_WORDS

/** Puts the studio's own word for its work into every text (packages/shared/src/config/studio-words.ts). */
export const studioWordsProcessor: PostProcessorModule = {
  type: 'postProcessor',
  name: 'studioWords',
  process: (value, _key, options: { lng?: string }, translator: { language?: string }) =>
    typeof value === 'string'
      ? withStudioWords(value, current, languageOf(options.lng ?? translator.language))
      : value,
}

/** The words the texts on screen were last read with. */
let announced: StudioWords = GENERAL_WORDS

/**
 * The words for every text read from now on. Called while the provider renders, before the
 * screens inside it, so their first text is already right (a screen starts listening for
 * changes only once it is on the page). Follow it with setStudioWords().
 */
export function readTextsWith(words: StudioWords): void {
  current = words
}

/** The studio's words. Texts already on screen are read again when the words changed. */
export function setStudioWords(words: StudioWords): void {
  current = words
  if (JSON.stringify(announced) === JSON.stringify(words)) return
  announced = words
  i18n.emit(STUDIO_WORDS_CHANGED)
}
