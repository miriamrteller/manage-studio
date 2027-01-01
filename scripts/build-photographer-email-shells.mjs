#!/usr/bin/env node
/**
 * Pre-render the photographer automatic emails (quote_sent, booking_confirmed,
 * shoot_reminder, shoot_thank_you, gallery_ready, review_request, shoot_cancelled, contract_signed_*) in Node, where React Email
 * works. Edge Functions substitute runtime values — no React in Deno.
 * Same approach as build-admin-announcement-email-shells.mjs.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { brandShellHtml } from './lib-email-brand-shell.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'supabase/functions/_shared/photographer-email-shells');
const outFile = join(outDir, 'generated.ts');

const TEMPLATES = {
  quote_sent: ['recipientName', 'quoteUrl', 'totalFormatted', 'validUntil', 'shootDate'],
  booking_confirmed: [
    'recipientName', 'shootDate', 'totalFormatted', 'depositFormatted', 'balanceFormatted',
    'balanceDueDate', 'quoteUrl', 'signUrl', 'payUrl',
  ],
  shoot_reminder: ['recipientName', 'shootDate', 'shootTime', 'location'],
  shoot_thank_you: ['recipientName'],
  gallery_ready: ['recipientName', 'galleryUrl'],
  review_request: ['recipientName', 'reviewUrl'],
  shoot_cancelled: ['recipientName', 'shootDate', 'shootTime'],
  contract_signed_client: ['recipientName', 'shootDate', 'packageName', 'signedAt', 'downloadUrl'],
  contract_signed_studio: ['clientName', 'shootDate', 'packageName', 'signedAt', 'downloadUrl'],
};

// Optional link variables (next steps) change the email's structure, so each
// combination is its own pre-rendered shell. The base shell has none of them.
// render.ts picks the variant from which of these variables are set.
const VARIANTS = {
  booking_confirmed: {
    sign_pay: ['signUrl', 'payUrl'],
    sign: ['signUrl'],
    pay: ['payUrl'],
  },
};
const OPTIONAL = Object.fromEntries(
  Object.entries(VARIANTS).map(([key, variants]) => [key, new Set(Object.values(variants).flat())]),
);

const placeholder = (name) => `{{MS_${name.replace(/([A-Z])/g, '_$1').toUpperCase()}}}`;
const SCHOOL = '{{MS_SCHOOL_NAME}}';
const PRIMARY = '{{MS_PRIMARY_COLOR}}';
const ACCENT = '{{MS_ACCENT_COLOR}}';
const BUILD_PRIMARY = '#a1b2c3';
const BUILD_ACCENT = '#d4e5f6';

const { renderEmailTemplate } = await import(
  pathToFileURL(join(root, 'packages/shared/dist/email/render-template.js')).href,
);
const { EMAIL_YEAR_PLACEHOLDER } = await import(pathToFileURL(join(root, 'packages/shared/dist/email/emailYear.js')).href);

const readStrings = (name) => JSON.parse(readFileSync(join(root, `packages/shared/src/i18n/${name}.json`), 'utf8'));
const strings = { en: readStrings('email-templates-en'), he: readStrings('email-templates-he') };
/** The photographer's own wording (shoot); every other studio gets the base wording. */
const photographerStrings = {
  en: readStrings('email-templates-photographer-en'),
  he: readStrings('email-templates-photographer-he'),
};
const PHOTOGRAPHER_TEMPLATES = Object.keys(TEMPLATES).filter((name) => photographerStrings.en[name]);

async function renderShell(templateName, language, include = [], vertical = null) {
  const optional = OPTIONAL[templateName] ?? new Set();
  const variables = Object.fromEntries(
    TEMPLATES[templateName]
      .filter((name) => !optional.has(name) || include.includes(name))
      .map((name) => [name, placeholder(name)]),
  );
  const { html } = await renderEmailTemplate({
    year: EMAIL_YEAR_PLACEHOLDER,
    templateName,
    language,
    schoolName: SCHOOL,
    tenantColors: { primary_color: BUILD_PRIMARY, accent_color: BUILD_ACCENT },
    variables,
    subject: 'unused',
    vertical,
    // %project% stays in the shell: renderPhotographerEmail puts the studio's own word there.
    studioWords: null,
  });
  const branded = await brandShellHtml(html, root, BUILD_PRIMARY, BUILD_ACCENT);
  return branded
    .split(BUILD_PRIMARY).join(PRIMARY)
    .split(BUILD_ACCENT).join(ACCENT)
    .split('var(--email-primary)').join(PRIMARY)
    .split('var(--email-accent)').join(ACCENT);
}

const shells = {};
const subjects = {};
for (const templateName of Object.keys(TEMPLATES)) {
  shells[templateName] = {
    en: await renderShell(templateName, 'en'),
    he: await renderShell(templateName, 'he'),
  };
  subjects[templateName] = {
    en: strings.en[templateName].subject,
    he: strings.he[templateName].subject,
  };
}

const variantShells = {};
for (const [templateName, variants] of Object.entries(VARIANTS)) {
  variantShells[templateName] = {};
  for (const [variant, include] of Object.entries(variants)) {
    variantShells[templateName][variant] = {
      en: await renderShell(templateName, 'en', include),
      he: await renderShell(templateName, 'he', include),
    };
  }
}

const photographerShells = {};
const photographerSubjects = {};
const photographerVariantShells = {};
for (const templateName of PHOTOGRAPHER_TEMPLATES) {
  photographerShells[templateName] = {
    en: await renderShell(templateName, 'en', [], 'photographer'),
    he: await renderShell(templateName, 'he', [], 'photographer'),
  };
  photographerSubjects[templateName] = {
    en: photographerStrings.en[templateName].subject ?? strings.en[templateName].subject,
    he: photographerStrings.he[templateName].subject ?? strings.he[templateName].subject,
  };
  const variants = VARIANTS[templateName];
  if (!variants) continue;
  photographerVariantShells[templateName] = {};
  for (const [variant, include] of Object.entries(variants)) {
    photographerVariantShells[templateName][variant] = {
      en: await renderShell(templateName, 'en', include, 'photographer'),
      he: await renderShell(templateName, 'he', include, 'photographer'),
    };
  }
}

const placeholders = Object.fromEntries(
  [...new Set(Object.values(TEMPLATES).flat())].map((name) => [name, placeholder(name)]),
);

mkdirSync(outDir, { recursive: true });

const ts = `/** Generated by scripts/build-photographer-email-shells.mjs — do not edit. */
import type { Language } from '../email-dist/i18n/languages.js';
export type PhotographerEmailKey = ${Object.keys(TEMPLATES).map((k) => `'${k}'`).join(' | ')};

export const PHOTOGRAPHER_EMAIL_VARIABLES: Record<PhotographerEmailKey, readonly string[]> = ${JSON.stringify(TEMPLATES, null, 2)} as const;

const PLACEHOLDERS: Record<string, string> = ${JSON.stringify(placeholders, null, 2)};

/** Subject templates; only {schoolName} is interpolated. */
export const PHOTOGRAPHER_EMAIL_SUBJECTS: Record<PhotographerEmailKey, Record<Language, string>> = ${JSON.stringify(subjects, null, 2)};

export const PHOTOGRAPHER_EMAIL_SHELLS: Record<PhotographerEmailKey, Record<Language, string>> = ${JSON.stringify(shells, null, 2)};

/** Variant name → the optional variables it includes (see VARIANTS in the builder). */
export const PHOTOGRAPHER_EMAIL_VARIANTS: Partial<Record<PhotographerEmailKey, Record<string, readonly string[]>>> = ${JSON.stringify(VARIANTS, null, 2)};

export const PHOTOGRAPHER_EMAIL_VARIANT_SHELLS: Partial<Record<PhotographerEmailKey, Record<string, Record<Language, string>>>> = ${JSON.stringify(variantShells, null, 2)};

/** Photographer studios' own wording (shoot): the same emails with email-templates-photographer-*.json on top. */
export const PHOTOGRAPHER_WORDING_SUBJECTS: Partial<Record<PhotographerEmailKey, Record<Language, string>>> = ${JSON.stringify(photographerSubjects, null, 2)};

export const PHOTOGRAPHER_WORDING_SHELLS: Partial<Record<PhotographerEmailKey, Record<Language, string>>> = ${JSON.stringify(photographerShells, null, 2)};

export const PHOTOGRAPHER_WORDING_VARIANT_SHELLS: Partial<Record<PhotographerEmailKey, Record<string, Record<Language, string>>>> = ${JSON.stringify(photographerVariantShells, null, 2)};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function applyPhotographerEmailShell(
  shell: string,
  values: {
    schoolName: string;
    primaryColor: string;
    accentColor: string;
    variables: Record<string, string>;
  },
): string {
  const replacements: Array<[string, string]> = [
    ['${SCHOOL}', escapeHtml(values.schoolName)],
    ['${PRIMARY}', escapeHtml(values.primaryColor)],
    ['${ACCENT}', escapeHtml(values.accentColor)],
    ['var(--email-text)', '#1f2937'],
    ['var(--email-neutral)', '#6b7280'],
  ];
  for (const [name, token] of Object.entries(PLACEHOLDERS)) {
    replacements.push([token, escapeHtml(values.variables[name] ?? '—')]);
  }
  let html = shell;
  for (const [token, value] of replacements) {
    html = html.split(token).join(value);
  }
  return html;
}
`;

writeFileSync(outFile, ts, 'utf8');
console.log(`Wrote ${outFile}`);
