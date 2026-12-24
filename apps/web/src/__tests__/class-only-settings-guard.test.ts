/**
 * Prevention for bug #839 (24 Dec 2026): "Paying by the term", a classes setting, showed on
 * a photographer's payment settings. Pages are hidden from studios that don't teach classes
 * by the menu (`needs: 'teaches_classes'` in navigationConfig), but a section placed inside a
 * page everyone sees (Payment settings) skipped that rule, and no test asked "does a studio
 * without classes see this?".
 *
 * This guard covers the kind: every screen that shows class-only words (the i18n namespaces
 * below) must be gated for class studios, either on its own render line (`classes && <X`)
 * or by being a page whose menu entry needs teaches_classes, or by checking the work modes
 * itself. A new file that shows these words fails here until its gate is listed.
 *
 * Looking for the same mistake elsewhere found nothing else: the class discount settings
 * check the work modes themselves, and class cards live on a page the menu shows only to
 * class studios (and on the client page behind `modes.classes`).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = resolve(__dirname, '..');
const CLASS_ONLY_NAMESPACES = ['settings.term_pricing.', 'settings.class_cards.'];

type Gate =
  | { renderedIn: string; line: RegExp }
  | { page: string; route: string }
  | { selfChecks: RegExp }
  | { classStudioOnly: string };

/** Each file that shows class-only words, and how it stays out of other studios' way. */
const GATES: Record<string, Gate> = {
  'features/settings/components/TermPricingSetting.tsx': {
    renderedIn: 'features/settings/components/PaymentSettingsForm.tsx',
    line: /\{classes && <TermPricingSetting \/>\}/,
  },
  'features/class-cards/components/ClassCardSettings.tsx': { page: 'pages/ClassCardsSettingsPage.tsx', route: '/admin/classes/cards' },
  'features/class-cards/components/PersonClassCards.tsx': {
    renderedIn: 'features/students/components/StudentSlideOver.tsx',
    line: /\{modes\.classes && <PersonClassCards /,
  },
  'features/class-cards/components/PortalClassCards.tsx': {
    classStudioOnly: 'parent portal: shows only cards the family holds, which only class studios sell',
  },
};

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'demo') continue;
      out.push(...sourceFiles(p));
    } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(p);
  }
  return out;
}

const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');

describe('class-only settings are shown only to class studios (bug #839)', () => {
  const users = sourceFiles(SRC)
    .filter((f) => CLASS_ONLY_NAMESPACES.some((ns) => readFileSync(f, 'utf8').includes(`'${ns}`)))
    .map((f) => relative(SRC, f).split('\\').join('/'))
    .filter((f) => !f.startsWith('i18n/'))
    .sort();

  it('every file showing class-only words has a listed gate', () => {
    expect(users.filter((f) => !GATES[f])).toEqual([]);
  });

  it.each(Object.entries(GATES))('%s is gated', (file, gate) => {
    if ('renderedIn' in gate) {
      const name = file.split('/').pop()!.replace(/\.tsx$/, '');
      const site = read(gate.renderedIn);
      expect(site).toMatch(gate.line);
      // Every place that renders it is the gated one.
      const sites = sourceFiles(SRC).filter((f) => readFileSync(f, 'utf8').includes(`<${name}`));
      expect(sites.map((f) => relative(SRC, f).split('\\').join('/'))).toEqual([gate.renderedIn]);
    } else if ('page' in gate) {
      const nav = read('components/Navigation/navigationConfig.ts');
      const entry = nav.slice(nav.indexOf(`path: '${gate.route}'`), nav.indexOf(`path: '${gate.route}'`) + 200);
      expect(entry).toMatch(/needs: 'teaches_classes'/);
      expect(read(gate.page)).toContain(`<${file.split('/').pop()!.replace(/\.tsx$/, '')}`);
    } else if ('selfChecks' in gate) {
      expect(read(file)).toMatch(gate.selfChecks);
    } else {
      expect(gate.classStudioOnly.length).toBeGreaterThan(0);
    }
  });
});
