/**
 * No screen or email types "project", "shoot", "job" or "appointment" itself: it says %project% or
 * %appointment%, and the studio's own word goes there (packages/shared/src/config/studio-words.ts).
 *
 * Why (owner, 29 Dec 2026): "we need a clear and centralised way to use shoots, projects, jobs,
 * appointments". About 200 texts named the work themselves and 127 were copied just to say
 * "shoot", so a new business request reached every studio as "Shoot request".
 *
 * If this fails: write the token (the list is at the top of studio-words.ts). A text that is about
 * something else (a platform page, a sentence that lists the ways of working) goes on ALLOWED with
 * the reason.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { WORDS, hasStudioWord, resolveStudioWords, withStudioWords, type StudioWords } from '@shared/config/studio-words';
import { SUPPORTED_LANGUAGES, languageOf, type Language } from '@shared/i18n/languages';

const WEB = resolve(__dirname, '../i18n');
const SHARED = resolve(__dirname, '../../../../packages/shared/src/i18n');

type Tree = { [key: string]: Tree | string | string[] };
function flatten(tree: unknown, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  for (const [key, value] of Object.entries(tree as Tree)) {
    if (typeof value === 'string') out[prefix + key] = value;
    else if (value && typeof value === 'object') flatten(value, `${prefix}${key}.`, out);
  }
  return out;
}
const read = (dir: string, file: string) => flatten(JSON.parse(readFileSync(join(dir, file), 'utf8')));

/** Every wording file: the screens, their overlays, the emails and the server's own wording. */
const FILES: { name: string; language: Language; texts: Record<string, string> }[] = [
  ...SUPPORTED_LANGUAGES.map((l) => ({ name: `${l}.json`, language: l, texts: read(WEB, `${l}.json`) })),
  ...readdirSync(join(WEB, 'verticals'))
    .filter((f) => f.endsWith('.json'))
    .map((f) => ({ name: `verticals/${f}`, language: languageOf(f.split('.').at(-2)), texts: read(join(WEB, 'verticals'), f) })),
  ...readdirSync(SHARED)
    .filter((f) => /^(copy|email-templates)/.test(f) && f.endsWith('.json'))
    .map((f) => ({ name: f, language: languageOf(f.replace('.json', '').split('-').at(-1)), texts: read(SHARED, f) })),
];

/** The words as people type them. Hebrew: with the letters that join a word in front. */
const TYPED: Record<Language, RegExp> = {
  en: /\b(projects?|shoots?|appointments?)\b/i,
  he: /(?<![א-ת])(?!בתור (\{\{|הכתובת|ההמתנה))[ולבמכשה]{0,3}(פרויקט(ים)?|תור(ים)?|צילומים)(?![א-ת])/,
};

/** Texts that are not about this studio's own work, each with the reason. */
const ALLOWED: [pattern: RegExp, reason: string][] = [
  [/^whats_new\./, 'release notes, the same for every studio'],
  [/^platform(_|\.)/, "OpalSwift's own pages and emails"],
  [/^(skins|report_problem|card_payments|import_matches|import_page)\./, 'the platform, or a page that serves every way of working'],
  [/^(settings\.business|settings\.features|settings\.onboarding|studio_setup|self_serve)\./, 'where the studio says how it works: the ways of working are named, then the word is picked'],
  [/^(settings\.platform_plan|settings\.setup_offer)\./, "OpalSwift's plan"],
  [/^nav\.hint\.settings_business$/, 'names the ways of working'],
  [/^help\.topics\.own_words\./, 'the guide to choosing the word'],
  [/^pages\.crm\.named_forms\.name_hint$/, 'an example of a form name'],
  [/^wider_fields\./, 'the names of the fields themselves'],
];

const names = (file: (typeof FILES)[number]) =>
  Object.entries(file.texts)
    .filter(([key, text]) => TYPED[file.language].test(text.replace(/%[^%\s][^%]*%/g, '')) && !ALLOWED.some(([p]) => p.test(key)))
    .map(([key, text]) => `${file.name} ${key}: ${text}`);

describe('no text names the work itself', () => {
  it('finds a typed word, and not a token', () => {
    expect(TYPED.en.test('Add a project')).toBe(true);
    expect(TYPED.he.test('הוספת פרויקט')).toBe(true);
    expect(TYPED.he.test('לתורים')).toBe(true);
    expect(TYPED.he.test('תורמים')).toBe(false);
  });
  it.each(FILES.map((f) => [f.name, f] as const))('%s', (_name, file) => {
    expect(names(file)).toEqual([]);
  });
});

describe('every text with a place for the word reads well with every word', () => {
  const choices: StudioWords[] = (Object.keys(WORDS) as (keyof typeof WORDS)[]).map((word) =>
    resolveStudioWords({ project: { word }, appointment: { word } }, 'generic'),
  );
  it.each(FILES.map((f) => [f.name, f] as const))('%s: nothing left open, nothing doubled', (_name, file) => {
    const wrong: string[] = [];
    for (const [key, text] of Object.entries(file.texts)) {
      if (/%[a-z_]*(project|appointment)/i.test(text) && !hasStudioWord(text)) wrong.push(`${key}: ${text}`);
      if (/ה%(client_)?the_/.test(text)) wrong.push(`${key}: ${text}`);
      if (!hasStudioWord(text)) continue;
      for (const words of choices) {
        const said = withStudioWords(text, words, file.language);
        if (/%[a-z_]*(project|appointment)/i.test(said) || /\b(an? an?|the the) /i.test(said)) wrong.push(`${key}: ${said}`);
      }
    }
    expect([...new Set(wrong)]).toEqual([]);
  });
  it('both languages leave a place for the word in the same texts', () => {
    // A Hebrew sentence can name the work where the English one doesn't, never the other way round
    // for a text the studio reads with its own word.
    const byName = new Map(FILES.map((f) => [f.name, f.texts]));
    const missing = Object.entries(byName.get('en.json')!)
      .filter(([key, text]) => hasStudioWord(text) && byName.get('he.json')![key] && !hasStudioWord(byName.get('he.json')![key]))
      .map(([key]) => `${key}: ${byName.get('he.json')![key]}`);
    expect(missing).toEqual([]);
  });
});
