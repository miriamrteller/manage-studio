/**
 * Wording that server code writes (emails, messages, document lines), one JSON file per
 * language: copy-en.json, copy-he.json. A new language adds its file here; a key it lacks
 * shows in its fallback language (languages.ts). Screens use apps/web/src/i18n instead.
 *
 *   copy('he', 'photo_shop.studio_order.subject', { client: 'Noa', count: 2 })
 *
 * {name} in the wording is replaced by vars.name. With vars.count, a key with plural forms
 * (key_one, key_two, key_other, ...) picks the form for that count in that language.
 * %project% and %appointment% are the studio's own words (config/studio-words.ts): pass
 * studioWordsOf(tenant) for them; without it they are the general words.
 */
import en from './copy-en.json' with { type: 'json' };
import he from './copy-he.json' with { type: 'json' };
import { GENERAL_WORDS, withStudioWords, type StudioWords } from '../config/studio-words.js';
import { fallbackChain, languageInfo, type Language } from './languages.js';

type Tree = { [key: string]: string | Tree };

const COPY: Record<Language, Tree> = { en, he };

function lookup(tree: Tree, key: string): string | undefined {
  let node: string | Tree | undefined = tree;
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null) return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

function formFor(language: Language, count: number): Intl.LDMLPluralRule {
  return new Intl.PluralRules(languageInfo(language).locale).select(count);
}

/** The wording for a key in a language, its fallbacks, then the key itself (never blank). */
export function copy(
  language: Language,
  key: string,
  vars: Record<string, string | number> = {},
  studioWords: StudioWords = GENERAL_WORDS,
): string {
  const count = typeof vars.count === 'number' ? vars.count : null;
  let text: string | undefined;
  for (const code of fallbackChain(language)) {
    const tree = COPY[code];
    text = (count !== null ? lookup(tree, `${key}_${formFor(code, count)}`) ?? lookup(tree, `${key}_other`) : undefined) ?? lookup(tree, key);
    if (text !== undefined) break;
  }
  if (text === undefined) return key;
  return withStudioWords(text, studioWords, language).replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}

/** A copy() bound to one language, for code that writes a whole email in it. */
export function copyIn(
  language: Language,
  studioWords?: StudioWords,
): (key: string, vars?: Record<string, string | number>) => string {
  return (key, vars) => copy(language, key, vars, studioWords);
}

/**
 * A numbered list of wording ("1", "2", ...) in a language, in order: the first of its
 * fallback languages that has the list. Empty when none has it.
 */
export function copyList(language: Language, key: string): string[] {
  for (const code of fallbackChain(language)) {
    let node: string | Tree | undefined = COPY[code];
    for (const part of key.split('.')) node = typeof node === 'object' && node !== null ? node[part] : undefined;
    if (node && typeof node === 'object') {
      return Object.keys(node)
        .sort((a, b) => Number(a) - Number(b))
        .map((k) => (node as Tree)[k])
        .filter((v): v is string => typeof v === 'string');
    }
  }
  return [];
}
