/**
 * "Only ever write correct checked things. Test it" (owner, 30 Dec 2026). The sign-up promised
 * "you can change this any time in Settings" beside the invoicing provider, which can't be changed.
 * A read of every promise in the app, the emails, the guides and the website then found about a
 * hundred lines that were wrong: most named a page or tab that had moved or been renamed.
 *
 * What this guard holds, in every language:
 *  1. A line that says something can be changed later, or that it can't be, is in the register
 *     (true-words.ts) with the code that makes it true, and that code is still there. Change the
 *     words and the test asks you to check them again.
 *  2. A line that says where to go ("Settings → Look & logo") names a real page with that name.
 *  3. What can't be changed after sign-up is said on its first screen, and no line promises it can.
 *
 * It reads the app's words, each trade's own words, the emails, the website and the blog (not the
 * legal pages, whose words wait for the lawyer). It can't tell whether any other sentence is true:
 * read the code that decides it (CLAUDE.md, rule 14).
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';
import photographerEn from '@/i18n/verticals/photographer.en.json';
import photographerHe from '@/i18n/verticals/photographer.he.json';
import danceEn from '@/i18n/verticals/dance.en.json';
import danceHe from '@/i18n/verticals/dance.he.json';
import noFamiliesEn from '@/i18n/verticals/no-families.en.json';
import noFamiliesHe from '@/i18n/verticals/no-families.he.json';
import copyEn from '../../../../packages/shared/src/i18n/copy-en.json';
import copyHe from '../../../../packages/shared/src/i18n/copy-he.json';
import emailEn from '../../../../packages/shared/src/i18n/email-templates-en.json';
import emailHe from '../../../../packages/shared/src/i18n/email-templates-he.json';
import emailPhotographerEn from '../../../../packages/shared/src/i18n/email-templates-photographer-en.json';
import emailPhotographerHe from '../../../../packages/shared/src/i18n/email-templates-photographer-he.json';
import { navigationConfig } from '@/components/Navigation/navigationConfig';
import {
  BEING_REPLACED, CANNOT_CHANGE, CAN_CHANGE, INSIDE, NOT_A_PLACE, OTHER_MENUS, PROMISES, SIGN_UP_INTROS, type Proof,
} from './true-words';

const ROOT = resolve(__dirname, '../../../..');
const LANGUAGES = ['en', 'he'] as const;
type Lang = (typeof LANGUAGES)[number];
type Words = Record<string, string>;

function flat(node: unknown, prefix = '', out: Words = {}): Words {
  for (const [name, value] of Object.entries((node ?? {}) as Record<string, unknown>)) {
    const key = prefix ? `${prefix}.${name}` : name;
    if (typeof value === 'string') out[key] = value;
    else if (value && typeof value === 'object') flat(value, key, out);
  }
  return out;
}

/** Where people read words: the app, each trade's own wording, and the emails. */
const SOURCES: Record<string, Record<Lang, Words>> = {
  '': { en: flat(en), he: flat(he) },
  'photographer:': { en: flat(photographerEn), he: flat(photographerHe) },
  'dance:': { en: flat(danceEn), he: flat(danceHe) },
  'no-families:': { en: flat(noFamiliesEn), he: flat(noFamiliesHe) },
  'shared:': { en: flat(copyEn), he: flat(copyHe) },
  'email:': { en: flat(emailEn), he: flat(emailHe) },
  'email-photographer:': { en: flat(emailPhotographerEn), he: flat(emailPhotographerHe) },
};
/** The website's lines, in pairs (data-en, data-he), and each blog post's paragraphs. */
const MARKETING = resolve(ROOT, 'apps/marketing');
const LEGAL_PAGES = ['terms.html', 'privacy.html', 'accessibility.html'];
const attribute = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1].replace(/&#39;|&rsquo;/g, "'").replace(/&amp;/g, '&') ?? '';
const website = readdirSync(resolve(MARKETING, 'public')).filter((f) => f.endsWith('.html') && !LEGAL_PAGES.includes(f)).flatMap((file) =>
  [...readFileSync(resolve(MARKETING, 'public', file), 'utf8').matchAll(/<[^>]*\bdata-en="[^>]*>/g)].map(([tag]) => {
    const words = { en: attribute(tag, 'data-en'), he: attribute(tag, 'data-he') };
    return { id: `website:${file}: ${words.en.slice(0, 40)}`, key: `website.${file}`, ...words };
  }),
);
const blog = readdirSync(resolve(MARKETING, 'blog/posts')).flatMap((post) =>
  LANGUAGES.flatMap((lang) => {
    const file = resolve(MARKETING, 'blog/posts', post, `${lang}.md`);
    if (!existsSync(file)) return [];
    return readFileSync(file, 'utf8').split('\n').filter((text) => /OpalSwift/.test(text)).map((text) => (
      { id: `blog:${post}/${lang}: ${text.slice(0, 40)}`, key: `blog.${post}`, en: lang === 'en' ? text : '', he: lang === 'he' ? text : '' }
    ));
  }),
);

const LINES = [
  ...Object.entries(SOURCES).flatMap(([source, words]) =>
    Object.keys(words.en).map((key) => ({ id: `${source}${key}`, key, en: words.en[key], he: words.he[key] ?? '' })),
  ),
  ...website,
  ...blog,
];
const line = (id: string) => LINES.find((l) => l.id === id);

const DO = 'changed?|edit(?:ed)?|switch(?:ed)?|turn(?:ed)?|add|choose|pick|updated?|removed?|undo|stop|cancel(?:led)?|connect';
const HE_DO = 'לשנות|לערוך|להוסיף|לכבות|להפעיל|לחבר|לבטל|להפסיק|לבחור|לעדכן|להחליף|להתחרט|משנים|מוסיפים|מכבים|מחליפים|לשינוי';
const HE_LATER = 'אחר כך|בהמשך|מאוחר יותר|בכל רגע|בכל עת|בכל זמן|מתי שרוצים|מתי שנוח|תמיד אפשר';
const LATER: Record<Lang, RegExp[]> = {
  en: [
    new RegExp(String.raw`\b(${DO})\b[^.?]*(?<!or )\b(later|any ?time|whenever|at any point|when you like)\b`, 'i'),
    new RegExp(String.raw`\blater\b[^.?]*\byou can (${DO})\b`, 'i'),
    new RegExp(String.raw`\b(always|still) (${DO})\b`, 'i'),
    new RegExp(String.raw`\b(${DO})\b[^.?]*\bin (your |the studio's )?settings\b`, 'i'),
    /\bin (your )?settings\b[^.?]*\b(change|switch|turn|edit)\b/i,
    /\b(can't|cannot|can not|can never|could never|won't) be (changed|undone|edited|reversed|deleted)\b/i,
    /\b(can't|cannot|won't be able to) (change|undo) (it|this|them|that)\b/i,
    /\bpermanent(ly)?\b/i,
  ],
  he: [
    new RegExp(`(${HE_DO})[^.?]*(${HE_LATER})`),
    new RegExp(`(בהמשך|אחר כך|תמיד) (אפשר|ניתן|תוכלו) (${HE_DO})`),
    new RegExp(`(${HE_DO})[^.?]*בהגדרות`),
    new RegExp(`בהגדרות[^.?]*(אפשר|ניתן) (${HE_DO})`),
    /(אי אפשר|לא ניתן|לא תוכלו|לא יהיה אפשר)[^.]{0,12}(לשנות|לבטל|לערוך|למחוק)/,
  ],
};
/** Curly and straight apostrophes are the same word. */
const plain = (text: string) => text.replace(/[’‘]/g, "'");
const promises = LINES.filter((l) => LANGUAGES.some((lang) => LATER[lang].some((r) => r.test(plain(l[lang])))));

/** The words as they were when someone read the code behind them. */
const fingerprint = (l: { en: string; he: string }) => createHash('sha256').update(`${l.en}\n${l.he}`).digest('hex').slice(0, 8);

const MIGRATIONS = resolve(ROOT, 'supabase/migrations');
const SQL = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort().map((f) => readFileSync(resolve(MIGRATIONS, f), 'utf8').replace(/--.*$/gm, '')).join('\n');

/** A migration never changes, so ask what the last one to touch this trigger or function left. */
const inDatabase = (name: string, has?: RegExp) => {
  const last = [...SQL.matchAll(new RegExp(String.raw`\b(CREATE|DROP)(?:\s+OR\s+REPLACE)?\s+(?:TRIGGER|FUNCTION)\s+(?:IF\s+EXISTS\s+)?(?:\w+\.)?${name}\b`, 'gi'))].at(-1);
  if (last?.[1].toUpperCase() !== 'CREATE') return false;
  const body = /\$(\w*)\$[\s\S]*?\$\1\$/.exec(SQL.slice(last.index))?.[0] ?? '';
  return !has || has.test(body);
};
const stands = (proof: Proof) =>
  'database' in proof
    ? inDatabase(proof.database, proof.has)
    : existsSync(resolve(ROOT, proof.file)) && proof.has.test(readFileSync(resolve(ROOT, proof.file), 'utf8'));

describe('a line that says it can, or can\'t, be changed later is checked', () => {
  it('finds promises in both languages, or this guard has stopped looking', () => {
    expect(promises.length).toBeGreaterThan(30);
  });

  it('is in the register, with its words as they were checked', () => {
    const problems = promises.flatMap((l) => {
      if (l.id in BEING_REPLACED) return [];
      const entry = PROMISES[l.id];
      const now = fingerprint(l);
      if (!entry) return [`${l.id} promises a change (or that there is none) and nobody has checked it: "${l.en}". Read the code that decides it, make the words true, then add it to PROMISES with checked: '${now}'.`];
      return entry.checked === now ? [] : [`${l.id} has new words: "${l.en}". Read the code named beside it again, then set checked: '${now}'.`];
    });
    expect(problems).toEqual([]);
  });

  it('names code that is still there', () => {
    const gone = Object.entries(PROMISES).flatMap(([id, entry]) => {
      if (entry.true_because.length === 0) return [`${id}: nothing makes it true`];
      return entry.true_because
        .map((because) => (typeof because === 'string' ? CAN_CHANGE[because] : because))
        .filter((proof) => !stands(proof))
        .map((proof) => `${id}: ${'database' in proof ? `the database's ${proof.database}` : proof.file} no longer has ${String(proof.has ?? 'it')}, so the line may be false now`);
    });
    expect(gone).toEqual([]);
  });

  it('is still a line people read', () => {
    expect(Object.keys(PROMISES).filter((id) => !promises.some((l) => l.id === id))).toEqual([]);
  });
});

describe('what can never be changed after sign-up', () => {
  it('is said on the first screen of sign-up, in every language', () => {
    const silent = SIGN_UP_INTROS.flatMap((id) =>
      Object.values(CANNOT_CHANGE).flatMap((name) => LANGUAGES.filter((lang) => !line(id)?.[lang].includes(name[lang])).map((lang) => `${id} (${lang}): ${name.en}`)),
    );
    expect(silent).toEqual([]);
  });

  it('is promised as changeable by no line, in any language', () => {
    const NOT: Record<Lang, RegExp> = { en: /\b(not|can't|cannot|never|fixed|won't)\b/i, he: /אי אפשר|לא ניתן|חוץ מ|קבוע|אף פעם/ };
    const wrong = promises.flatMap((l) =>
      LANGUAGES.filter((lang) => {
        const sentences = plain(l[lang]).split(/(?<=[.?!:]) /);
        return sentences.some((text) =>
          Object.values(CANNOT_CHANGE).some((name) => text.toLowerCase().includes(name[lang].toLowerCase())) && LATER[lang].some((r) => r.test(text)) && !NOT[lang].test(text));
      }).map((lang) => `${l.id} (${lang}): "${l[lang]}"`),
    );
    expect(wrong).toEqual([]);
  });
});

/** Every way a page or tab's name is written: its label, and its label in each trade's wording. */
const names = (labelKey: string, lang: Lang): string[] =>
  Object.entries(SOURCES).filter(([source]) => !/shared|email/.test(source)).flatMap(([, words]) => words[lang][labelKey] ?? []);

/** Area → its tabs, from the menu itself (projects also hold the diary: foldBookingsIntoProjects). */
const areas = new Map<string, Set<string>>();
for (const item of navigationConfig) {
  if (!item.area) continue;
  const tabs = areas.get(item.area) ?? new Set<string>();
  areas.set(item.area, tabs.add(item.labelKey));
}
/** What the menu calls each area (useVisibleNav's entryLabel). */
const AREA_NAME: Record<string, string> = {
  home: 'nav.home', leads: 'nav.leads', people: 'pages.students.title', classes: 'nav.classes', projects: 'nav.area.projects',
  bookings: 'nav.area.bookings', shop: 'nav.shop', finance: 'nav.finance', settings: 'nav.area.settings',
};
/** Parent label key → what may follow it. */
const under = new Map<string, Set<string>>(Object.entries(INSIDE).map(([parent, inside]) => [parent, new Set(inside)]));
for (const [area, tabs] of areas) under.set(AREA_NAME[area], new Set([...(under.get(AREA_NAME[area]) ?? []), ...tabs]));

const isWordEnd = (char: string | undefined) => char === undefined || !/[\p{L}\p{N}]/u.test(char);
const startsWith = (text: string, name: string) => text.startsWith(name) && isWordEnd(text[name.length]);
/** Hebrew joins "in", "to", "from", "the" and "and" to the word itself. */
const endsWith = (text: string, name: string, lang: Lang) => {
  if (!text.endsWith(name)) return false;
  const before = text.slice(0, text.length - name.length);
  return isWordEnd(before.at(-1)) || (lang === 'he' && /(^|[^\p{L}])[ובלמהכש]{1,2}$/u.test(before));
};

const ARROW = /\s*(?:→|←|›|(?<=\s)>(?=\s))\s*/;

describe('a line that says where to go names a real page', () => {
  it('knows the name of every area of the menu', () => {
    expect([...areas.keys()].filter((area) => names(AREA_NAME[area] ?? '', 'en').length === 0)).toEqual([]);
  });

  const said = LINES.filter((l) => !(l.id in BEING_REPLACED) && !/^(website|blog):/.test(l.id) && !OTHER_MENUS.some((r) => r.test(l.key)) && !NOT_A_PLACE.some((r) => r.test(l.key)));

  it('every "page → tab" is in the menu, with that name, in every language', () => {
    const wrong = said.flatMap((l) =>
      LANGUAGES.flatMap((lang) => {
        const parts = l[lang].split(ARROW);
        return parts.slice(1).flatMap((after, i) => {
          const before = parts[i];
          if (before.trim() === '') return []; // An arrow alone at the start is a Back link.
          if (/[\d₪$]\s*$/.test(before)) return []; // 100 → 90: a change, not a place.
          const real = [...under].some(
            ([parent, inside]) =>
              names(parent, lang).some((name) => endsWith(before, name, lang)) &&
              [...inside].some((child) => names(child, lang).some((name) => startsWith(after, name))),
          );
          return real ? [] : [`${l.id} (${lang}): "${before.slice(-30)} → ${after.slice(0, 30)}"`];
        });
      }),
    );
    expect(wrong).toEqual([]);
  });

  it('every "the Messages tab" names a real tab', () => {
    const all = (lang: Lang) => [...under.values()].flatMap((inside) => [...inside]).flatMap((key) => names(key, lang));
    const TAB: Record<Lang, RegExp> = { en: /\bthe ([A-Z][\w&]*(?: (?:& )?\w+){0,3}?) tab\b/g, he: /הלשונית ([^,.]+)/g };
    const wrong = said.filter((l) => l.id.startsWith('help.')).flatMap((l) =>
      LANGUAGES.flatMap((lang) => [...l[lang].matchAll(TAB[lang])].filter(([, name]) => !all(lang).some((real) => startsWith(name, real))).map(([text]) => `${l.id} (${lang}): "${text}"`)),
    );
    expect(wrong).toEqual([]);
  });

  it('every "Settings, Some tab" names a real tab', () => {
    const tabs = (lang: Lang) => [...areas.get('settings')!].flatMap((key) => names(key, lang));
    const SAID: Record<Lang, RegExp> = { en: /\bSettings, (?:open |then )?(?=[A-Z])/g, he: /הגדרות, (?!ואז|תחת|פתחו)/g };
    const wrong = said.flatMap((l) =>
      LANGUAGES.flatMap((lang) =>
        [...l[lang].matchAll(SAID[lang])]
          .map((m) => l[lang].slice(m.index + m[0].length))
          .filter((after) => (lang === 'en' || [...l.en.matchAll(SAID.en)].length > 0) && !tabs(lang).some((name) => startsWith(after, name)))
          .map((after) => `${l.id} (${lang}): "Settings, ${after.slice(0, 40)}"`),
      ),
    );
    expect(wrong).toEqual([]);
  });
});

it('the sign-in email says how long its link really works', () => {
  const seconds = Number(/^otp_expiry = (\d+)$/m.exec(readFileSync(resolve(ROOT, 'supabase/config.toml'), 'utf8'))?.[1]);
  expect(seconds).toBe(3600);
  expect(line('email:magic_link.expiration_notice')).toMatchObject({ en: 'This link works for 1 hour.', he: 'הקישור תקף לשעה אחת.' });
});

it('the morning leads email opens the page its switch is on', () => {
  expect(readFileSync(resolve(ROOT, 'supabase/functions/run-lead-followup-digest/index.ts'), 'utf8')).toContain('settingsUrl: `${base}/admin/leads/settings`');
  expect(navigationConfig.find((item) => item.path === '/admin/leads/settings')?.labelKey).toBe('nav.tab.lead_settings');
});
