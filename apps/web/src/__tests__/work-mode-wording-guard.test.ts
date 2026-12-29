/**
 * Prevention for "this is not a class based business" (owner, 24 Dec 2026): Notifications showed
 * class wording to studios without classes, because a screen every studio sees used words written
 * for one way of working. Nothing checked the wording against the studio's ticks.
 *
 * This guard looks at every screen text (apps/web/src/i18n/en.json). A text that names classes,
 * appointments or projects must either have a key that says what it is about (a class key, a
 * booking key, a project key, or a per-ticks variant ending _c, _a, _p, _ca, _cp, _ap, _cap: see
 * workModesKey in packages/shared/src/notifications.ts), or be on the list of texts from before
 * (work-mode-wording-baseline.json). A new text outside both fails, so whoever adds it decides:
 * is it only shown with that tick (then name the key after it), or does every studio see it
 * (then give it wording per way of working)?
 *
 * Every text on the list was checked on 24 Dec 2026: it is shown only where it fits (a class-only
 * page, a feature that needs the tick, a list naming every way of working), or it now has wording
 * for the other studios (a key ending _general, chosen with useWorkModes). When a text is renamed
 * or removed, delete it from the list (the test says which). To rewrite the list:
 * UPDATE_WORK_MODE_WORDING_BASELINE=1.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '@/i18n/en.json';
import { GENERAL_WORDS, withStudioWords } from '@shared/config/studio-words';
import baseline from './work-mode-wording-baseline.json';

type Mode = 'classes' | 'appointments' | 'projects';

/** Words that belong to one way of working. */
const WORDS: Record<Mode, RegExp> = {
  classes: /\b(class|classes|levels?|enrol\w*|pupils?)\b/i,
  appointments: /\bappointments?\b/i,
  projects: /\b(projects?|quotes?)\b/i,
};

/** Keys that say what they are about, so the text is shown in that context only. */
const SHARED_CONTEXT = /whats_new|help\.|_cap$/;
const KEY_CONTEXT: Record<Mode, RegExp> = {
  classes: /class|level|term|enrol|season|pupil|trial|student|famil|attendance|register|timetable|teacher|health|waiting|sibling|_c$|_ca$|_cp$/,
  appointments: /appointment|booking|diary|slot|calendar|schedul|_a$|_ca$|_ap$/,
  projects: /project|quote|job|shoot|gallery|photo|engagement|deposit|_p$|_cp$|_ap$/,
};

function flatten(obj: unknown, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') flatten(v, key, out);
    // %project% and %appointment% as a studio reads them (config/studio-words.ts).
    else if (typeof v === 'string') out[key] = withStudioWords(v, GENERAL_WORDS, 'en');
  }
  return out;
}

function findings(): Record<Mode, string[]> {
  const texts = flatten(en);
  const out = {} as Record<Mode, string[]>;
  for (const mode of Object.keys(WORDS) as Mode[]) {
    out[mode] = Object.entries(texts)
      .filter(([key, text]) => WORDS[mode].test(text) && !SHARED_CONTEXT.test(key) && !KEY_CONTEXT[mode].test(key))
      .map(([key]) => key)
      .sort();
  }
  return out;
}

/**
 * The key alone can't tell who sees a text: payments' "Class" column had a class key but was on a
 * screen every studio sees. So also look where each class text is used. A file counts as class-only
 * when it lives in a class part of the app (below), or when it checks how the studio works
 * (useWorkModes and friends). A class text used anywhere else is a finding.
 */
const CLASS_ONLY_FILES =
  /^(features\/(classes|class-cards|enrolment|students|teachers|attendance|levels|terms|families|health-fund|billing|seasons)\/|components\/(Classes|Dashboard)\/|pages\/Enrol|lib\/personAge|features\/notifications-admin\/components\/ClassRemindersSetting|features\/admin-dashboard\/components\/TodaysClassesTable)/;
const CHECKS_WORK_MODES = /useWorkModes|teachesClasses|useHasClassEnrolments|usesSeasons|FEATURES\.offerings|FEATURES\.people\.families|useHasFeature/;

function sourceFiles(dir: string, root = dir, out: Record<string, string> = {}): Record<string, string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (name === '__tests__' || name === 'i18n') continue;
    if (statSync(path).isDirectory()) sourceFiles(path, root, out);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out[relative(root, path)] = readFileSync(path, 'utf8');
  }
  return out;
}

/** Class texts (any key) used by a file that is neither class-only nor checks the ticks. */
function sharedScreenFindings(): string[] {
  const texts = flatten(en);
  const files = Object.entries(sourceFiles(resolve(__dirname, '..')));
  return Object.entries(texts)
    .filter(([key, text]) => WORDS.classes.test(text) && !SHARED_CONTEXT.test(key) && !key.startsWith('legal.'))
    .filter(([key]) =>
      files.some(
        ([file, src]) =>
          !CLASS_ONLY_FILES.test(file) &&
          !CHECKS_WORK_MODES.test(src) &&
          (src.includes(`'${key}'`) || src.includes(`"${key}"`) || src.includes(`\`${key}\``)),
      ),
    )
    .map(([key]) => key)
    .sort();
}

describe('screen wording follows how the studio works', () => {
  const found = findings();
  const shared = sharedScreenFindings();

  if (process.env.UPDATE_WORK_MODE_WORDING_BASELINE) {
    const note = (baseline as { checked?: string }).checked;
    writeFileSync(
      resolve(__dirname, 'work-mode-wording-baseline.json'),
      `${JSON.stringify({ checked: note, ...found, shared_screens: shared }, null, 2)}\n`,
    );
  }

  const listedShared = new Set((baseline as { shared_screens?: string[] }).shared_screens ?? []);
  it('no new class text on a screen every studio sees', () => {
    expect(
      shared.filter((key) => !listedShared.has(key)),
      'These texts name classes and are used in a file every studio can see, which doesn\'t check the ticks. ' +
        'Choose the wording with useWorkModes (key_general for studios without classes), or show it only with Classes.',
    ).toEqual([]);
  });
  it('the shared-screens list has nothing already fixed', () => {
    expect([...listedShared].filter((key) => !shared.includes(key)), 'Fixed: delete these from shared_screens').toEqual([]);
  });

  for (const mode of Object.keys(WORDS) as Mode[]) {
    const listed = new Set((baseline as Record<Mode, string[]>)[mode]);

    it(`no new text names ${mode} outside a ${mode} key`, () => {
      const added = found[mode].filter((key) => !listed.has(key));
      expect(
        added,
        `These texts name ${mode} but their keys don't say so. If only studios with ${mode} see them, name the key after it; ` +
          'if every studio sees them, give them wording per way of working (workModesKey).',
      ).toEqual([]);
    });

    it(`the ${mode} list has nothing already fixed`, () => {
      const fixed = [...listed].filter((key) => !found[mode].includes(key));
      expect(fixed, 'Fixed or renamed: delete these from work-mode-wording-baseline.json').toEqual([]);
    });
  }
});
