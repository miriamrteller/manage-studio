/**
 * Every rule and value has one home, and everything else uses it
 * (docs/architecture/SINGLE-SOURCE-OF-TRUTH.md). These checks read the source
 * and fail when a copy creeps back in, naming the file and line.
 * Run: pnpm -C apps/web test single-source-of-truth.test.ts
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO = resolve(__dirname, '../../../..');
const SOURCE_ROOTS = ['apps/web/src', 'apps/marketing/src', 'packages/shared/src', 'supabase/functions'];
const SKIPPED_DIRS = new Set(['node_modules', 'email-dist', '__tests__', 'dist']);

function sourceFiles(dir: string): string[] {
  const absolute = join(REPO, dir);
  let entries: string[];
  try {
    entries = readdirSync(absolute);
  } catch {
    return [];
  }
  return entries.flatMap((name) => {
    const path = join(dir, name);
    if (statSync(join(REPO, path)).isDirectory()) return SKIPPED_DIRS.has(name) ? [] : sourceFiles(path);
    const isSource = /\.(ts|tsx)$/.test(name) && !/\.(d|test)\.tsx?$/.test(name) && !name.endsWith('generated.ts');
    return isSource ? [path] : [];
  });
}

const FILES = SOURCE_ROOTS.flatMap(sourceFiles).map((path) => ({
  path,
  lines: readFileSync(join(REPO, path), 'utf8').split('\n'),
}));

interface Rule {
  home: string;
  matches: (line: string) => boolean;
}

const COMMENT = /^\s*(\/\/|\/\*|\*)/;

function copiesOutsideHome({ home, matches }: Rule): string[] {
  return FILES.filter(({ path }) => path !== home).flatMap(({ path, lines }) =>
    lines.flatMap((line, index) =>
      !COMMENT.test(line) && matches(line) ? [`${path}:${index + 1}: ${line.trim()}`] : [],
    ),
  );
}

const MONEY_HOME = 'packages/shared/src/money.ts';
const FORMAT_HOME = 'packages/shared/src/format.ts';
const CLASS_CHARGE_HOME = 'packages/shared/src/classCharge.ts';
const OWED_HOME = 'packages/shared/src/owed.ts';
const VAT_HOME = 'packages/shared/src/vat.ts';
const JOB_PAYMENT_STATE_HOME = 'packages/shared/src/jobPaymentRequestState.ts';
const STUDIO_TIME_HOME = 'packages/shared/src/studioTime.ts';
const AGE_HOME = 'packages/shared/src/age.ts';
const LANGUAGES_HOME = 'packages/shared/src/i18n/languages.ts';
const CURRENCY_HOME = 'packages/shared/src/currency.ts';
const APP_PATHS_HOME = 'packages/shared/src/appPaths.ts';
const STORAGE_BUCKETS_HOME = 'packages/shared/src/storageBuckets.ts';

const PERCENTAGE = /percent|pct|rate|\w\s*\/\s*\w+\)\s*\*\s*100/i;

const CLASS_CHARGE_RULES = [
  'enrolmentFirstPayment',
  'savedEnrolmentFirstPayment',
  'termMonthlyPayment',
  'termClassDiscount',
  'pickMonthAmount',
  'priceAfterDiscount',
  'firstPaymentDiscount',
  'hasDiscount',
  'parseDiscountLines',
  'engagementDiscountFromRow',
];
const DEFINES_CLASS_CHARGE_RULE = new RegExp(
  `(function|const|let)\\s+(${CLASS_CHARGE_RULES.join('|')})\\b`,
);

describe('money has one formatter and one conversion', () => {
  it('formats currency only in packages/shared/src/format.ts', () => {
    expect(copiesOutsideHome({ home: FORMAT_HOME, matches: (line) => /style:\s*['"]currency['"]/.test(line) })).toEqual([]);
  });

  it('picks the locale for a language only in packages/shared/src/format.ts', () => {
    const matches = (line: string) => /['"]he-IL['"]\s*:\s*['"]en-[A-Z]{2}['"]|['"]en-[A-Z]{2}['"]\s*:\s*['"]he-IL['"]/.test(line);
    expect(copiesOutsideHome({ home: FORMAT_HOME, matches })).toEqual([]);
  });

  it('turns minor units into major units only in packages/shared/src/money.ts', () => {
    expect(copiesOutsideHome({ home: MONEY_HOME, matches: (line) => /minor\w*\)?\s*\/\s*100\b/i.test(line) })).toEqual([]);
  });

  it('turns major units into minor units only in packages/shared/src/money.ts', () => {
    const matches = (line: string) => /Math\.round\([^;]*\*\s*100\s*\)/.test(line) && !PERCENTAGE.test(line);
    expect(copiesOutsideHome({ home: MONEY_HOME, matches })).toEqual([]);
  });
});

describe('what an enrolment is charged has one home', () => {
  it('defines each class charge rule only in packages/shared/src/classCharge.ts', () => {
    expect(copiesOutsideHome({ home: CLASS_CHARGE_HOME, matches: (line) => DEFINES_CLASS_CHARGE_RULE.test(line) })).toEqual([]);
  });

  it('takes a stored discount off a price only in packages/shared/src/classCharge.ts', () => {
    const matches = (line: string) => /-\s*\(?\s*[\w.?]*\b(first_)?discount_minor\b/.test(line);
    expect(copiesOutsideHome({ home: CLASS_CHARGE_HOME, matches })).toEqual([]);
  });

  it('declares the discount line type only in packages/shared/src/classCharge.ts', () => {
    const matches = (line: string) => /(interface|type)\s+ClassDiscountLine\b/.test(line);
    expect(copiesOutsideHome({ home: CLASS_CHARGE_HOME, matches })).toEqual([]);
  });
});

describe('what clients owe has one home', () => {
  it('defines what counts as owed, and its shape, only in packages/shared/src/owed.ts', () => {
    const matches = (line: string) =>
      /function\s+(owedItemsFrom|groupOwedByClient|owedTotalMinor)\b/.test(line) || /\b(interface\s+Owed(Item|Client)\b|type\s+Owed(Item|Client)\s*=)/.test(line);
    expect(copiesOutsideHome({ home: OWED_HOME, matches })).toEqual([]);
  });
});

describe('VAT has one home', () => {
  it('splits VAT out of an amount only in packages/shared/src/vat.ts', () => {
    const matches = (line: string) => /\/\s*\(?\s*1(\.1[78]\b|\s*\+\s*\w*rate\b)/i.test(line) || /function\s+(israelVatRateOn|vatSplitFromDocument)\b/.test(line);
    expect(copiesOutsideHome({ home: VAT_HOME, matches })).toEqual([]);
  });
});

describe('payment requests have one home', () => {
  it('says which requests are still to pay only in packages/shared/src/jobPaymentRequestState.ts', () => {
    const matches = (line: string) =>
      /['"]pending['"]\s*\|\|\s*[\w.?]*status\s*===\s*['"]sent['"]/.test(line) ||
      /\[\s*['"]pending['"]\s*,\s*['"]sent['"]\s*\]/.test(line);
    expect(copiesOutsideHome({ home: JOB_PAYMENT_STATE_HOME, matches })).toEqual([]);
  });
});

describe('studio time has one home', () => {
  it('names the studio time zone and works out its dates only in packages/shared/src/studioTime.ts', () => {
    const matches = (line: string) => /Asia\/Jerusalem/.test(line) || /['"]en-CA['"]/.test(line) && /timeZone|DateTimeFormat|toLocaleDateString/.test(line);
    expect(copiesOutsideHome({ home: STUDIO_TIME_HOME, matches })).toEqual([]);
  });

  it('takes the studio date of an instant only through packages/shared/src/studioTime.ts', () => {
    const UTC_DAY_OF_NOW = /new Date\(\)\.toISOString\(\)\.(slice\(0, ?10\)|substring\(0, ?10\)|split\(['"]T['"]\)\[0\])/;
    const UTC_DAY_OF_TIMESTAMP = /(paid|created|issued|starts|ends|sent|updated)_?[aA]t\??\.(slice\(0, ?10\)|substring\(0, ?10\)|split\(['"]T['"]\)\[0\])/;
    const UTC_DAY_BOUNDARY = /\$\{[^}]+\}T(00:00:00|23:59:59)[^Z+]/;
    const matches = (line: string) => UTC_DAY_OF_NOW.test(line) || UTC_DAY_OF_TIMESTAMP.test(line) || UTC_DAY_BOUNDARY.test(line);
    expect(copiesOutsideHome({ home: STUDIO_TIME_HOME, matches })).toEqual([]);
  });
});

describe('age has one home', () => {
  it('works out ages and who is under 18 only in packages/shared/src/age.ts', () => {
    const matches = (line: string) =>
      /365\.25/.test(line) ||
      /getFullYear\(\)\s*-\s*\w+(\.getFullYear\(\)|\b)(?!\s*-?\s*\d)/.test(line) && /birth|dob|age/i.test(line) ||
      /(age|min_age|max_age)\)?\s*[<>]=?\s*18\b/i.test(line);
    expect(copiesOutsideHome({ home: AGE_HOME, matches })).toEqual([]);
  });
});

describe('the default currency has one home', () => {
  it('falls back to the default currency only through packages/shared/src/currency.ts', () => {
    const matches = (line: string) => /(\?\?|\|\|)\s*['"]ILS['"]|(default|catch)\(\s*['"]ILS['"]/.test(line);
    expect(copiesOutsideHome({ home: CURRENCY_HOME, matches })).toEqual([]);
  });
});

describe('languages have one home', () => {
  const LANGUAGE = `['"](he|en)['"]`;

  it('lists the languages as a type only in packages/shared/src/i18n/languages.ts', () => {
    const matches = (line: string) => new RegExp(`${LANGUAGE}\\s*\\|\\s*${LANGUAGE}`).test(line);
    expect(copiesOutsideHome({ home: LANGUAGES_HOME, matches })).toEqual([]);
  });

  it('works out a language from a code or locale only in packages/shared/src/i18n/languages.ts', () => {
    const matches = (line: string) =>
      /startsWith\(['"]he['"]\)/.test(line) ||
      new RegExp(`===\\s*${LANGUAGE}\\s*\\?\\s*${LANGUAGE}\\s*:\\s*${LANGUAGE}`).test(line) ||
      new RegExp(`${LANGUAGE}\\s*\\|\\|\\s*[\\w.?]+\\s*===\\s*${LANGUAGE}`).test(line);
    expect(copiesOutsideHome({ home: LANGUAGES_HOME, matches })).toEqual([]);
  });
});

describe('shared addresses and buckets have one home', () => {
  /** Every page's address, listed in full: the routes and the assistant's map of them. */
  const ROUTE_TABLES = ['supabase/functions/_shared/app-map.ts', 'supabase/functions/_shared/app-pages.ts'];

  it('writes the client portal and SmugMug callback addresses only in packages/shared/src/appPaths.ts', () => {
    const matches = (line: string) => /['"`]\/(dashboard\/portal|admin\/setup\/integrations\/smugmug\/callback)\b/.test(line);
    const copies = copiesOutsideHome({ home: APP_PATHS_HOME, matches });
    expect(copies.filter((copy) => !ROUTE_TABLES.some((table) => copy.startsWith(`${table}:`)))).toEqual([]);
  });

  it('names the shared storage buckets only in packages/shared/src/storageBuckets.ts', () => {
    const matches = (line: string) => /\.from\(\s*['"](photo-shop-photos|feedback-screenshots)['"]/.test(line);
    expect(copiesOutsideHome({ home: STORAGE_BUCKETS_HOME, matches })).toEqual([]);
  });
});

describe('the app and the server share one definition of each shape and list', () => {
  const DECLARATION = /^export\s+(?:interface|type|const)\s+([A-Za-z_]\w*)/;

  function declaredIn(root: string): Set<string> {
    return new Set(
      FILES.filter(({ path }) => path.startsWith(`${root}/`)).flatMap(({ lines }) =>
        lines.flatMap((line) => {
          const name = DECLARATION.exec(line)?.[1];
          const isTypeOrList = name !== undefined && (/^[A-Z][a-z]/.test(name) || /^[A-Z][A-Z0-9_]{3,}$/.test(name));
          return isTypeOrList ? [name] : [];
        }),
      ),
    );
  }

  it('declares nothing in both apps/web and supabase/functions', () => {
    const server = declaredIn('supabase/functions');
    const inBoth = [...declaredIn('apps/web/src')].filter((name) => server.has(name)).sort();
    expect(inBoth).toEqual([]);
  });
  const ANY_DECLARATION = /^export\s+(?:interface|type|const|function)\s+([A-Za-z_]\w*)/;

  function everythingDeclaredIn(root: string): Set<string> {
    return new Set(
      FILES.filter(({ path }) => path.startsWith(`${root}/`)).flatMap(({ lines }) =>
        lines.flatMap((line) => ANY_DECLARATION.exec(line)?.[1] ?? []),
      ),
    );
  }

  it('the server uses packages/shared instead of declaring its own copy', () => {
    const shared = everythingDeclaredIn('packages/shared/src');
    const copied = [...everythingDeclaredIn('supabase/functions')].filter((name) => shared.has(name)).sort();
    expect(copied).toEqual([]);
  });
});
