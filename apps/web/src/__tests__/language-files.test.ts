/**
 * Every language in the language list (packages/shared/src/i18n/languages.ts) has its wording
 * files, and its counted wording has every plural form the language needs. Adding a language to
 * the list makes these checks cover it with no change here.
 */
import { describe, expect, it } from 'vitest';
import { SUPPORTED_LANGUAGES, pluralFormsOf, type Language } from '@shared/i18n/languages';
import { getEmailFooterStrings, getEmailStrings } from '@shared/i18n/email';
import { NAMESPACES, type Bundle } from '@/i18n/bundles';

const modules = import.meta.glob('../i18n/bundles.*.ts', { eager: true }) as Record<string, { bundles: Record<string, Bundle> }>;

const copies = import.meta.glob('../../../../packages/shared/src/i18n/copy-*.json', { eager: true, import: 'default' }) as Record<string, Bundle>;

function copyOf(language: Language): Bundle | undefined {
  return copies[`../../../../packages/shared/src/i18n/copy-${language}.json`];
}

function bundlesOf(language: Language): Record<string, Bundle> | undefined {
  return modules[`../i18n/bundles.${language}.ts`]?.bundles;
}

const PLURAL = /_(zero|one|two|few|many|other)$/;

/**
 * Each counted key ("lesson" for lesson_one, lesson_other) with the forms it has. A key counts
 * only when it has both _one and _other, so "add_one" (add one more) or "channel_other" (another
 * channel) are not mistaken for plural forms.
 */
function pluralGroups(value: unknown, prefix = '', groups = new Map<string, Set<string>>()) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return groups;
  for (const [key, inner] of Object.entries(value)) {
    const match = PLURAL.exec(key);
    if (match && typeof inner === 'string') {
      const base = `${prefix}${key.slice(0, -match[0].length)}`;
      groups.set(base, (groups.get(base) ?? new Set()).add(match[1]));
    } else {
      pluralGroups(inner, `${prefix}${key}.`, groups);
    }
  }
  return groups;
}

function countedKeys(bundle: Bundle) {
  return [...pluralGroups(bundle)].filter(([, forms]) => forms.has('one') && forms.has('other'));
}

describe.each(SUPPORTED_LANGUAGES)('language %s', (language) => {
  it('has a wording file with every namespace', () => {
    expect(Object.keys(bundlesOf(language) ?? {}).sort()).toEqual([...NAMESPACES].sort());
  });

  it('has every plural form it needs for counted wording', () => {
    const needed = pluralFormsOf(language);
    const missing = Object.entries(bundlesOf(language) ?? {}).flatMap(([namespace, bundle]) =>
      countedKeys(bundle).flatMap(([key, forms]) =>
        needed.filter((form) => !forms.has(form)).map((form) => `${namespace}:${key}_${form}`),
      ),
    );
    expect(missing).toEqual([]);
  });

  it('has server wording (copy-<language>.json) with every plural form it needs', () => {
    const copy = copyOf(language);
    expect(copy).toBeTruthy();
    const needed = pluralFormsOf(language);
    const missing = countedKeys(copy ?? {}).flatMap(([key, forms]) =>
      needed.filter((form) => !forms.has(form)).map((form) => `${key}_${form}`),
    );
    expect(missing).toEqual([]);
  });

  it('has email wording', () => {
    expect(getEmailFooterStrings(language)).toBeTruthy();
    expect(getEmailStrings(language, 'otp')).toBeTruthy();
  });
});
