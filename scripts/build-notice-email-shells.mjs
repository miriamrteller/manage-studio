#!/usr/bin/env node
/**
 * Pre-render four notice emails in Node (React Email works here): the code email
 * (otp), class cancelled (class_cancellation), form cancelled (waiver_cancelled)
 * and the age check notice (enrolment_age_review_requested).
 *
 * React Email fails inside Edge Functions whose import map pins
 * @react-email/components 1.x (react and react-dom resolve to different versions),
 * so these were sent from a fragile path. Edge Functions now fill these shells in
 * supabase/functions/_shared/render-notice-emails.ts — no React in Deno.
 *
 * One shell per language and per variant (optional parts, document kind), so the
 * wording and look match what the React template renders.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { brandShellHtml } from './lib-email-brand-shell.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'supabase/functions/_shared/notice-email-shells');
const outFile = join(outDir, 'generated.ts');

const P = {
  schoolName: '{{MS_SCHOOL_NAME}}',
  recipientName: '{{MS_RECIPIENT_NAME}}',
  className: '{{MS_CLASS_NAME}}',
  cancelledDate: '{{MS_CANCELLED_DATE}}',
  cancellationReason: '{{MS_CANCELLATION_REASON}}',
  makeupCreditAmount: '{{MS_MAKEUP_CREDIT_AMOUNT}}',
  rebookUrl: '{{MS_REBOOK_URL}}',
  refundNote: '{{MS_REFUND_NOTE}}',
  studentName: '{{MS_STUDENT_NAME}}',
  ageDisplay: '{{MS_AGE_DISPLAY}}',
  parentNote: '{{MS_PARENT_NOTE}}',
  reviewUrl: '{{MS_REVIEW_URL}}',
  expiresInMinutes: '{{MS_EXPIRES_IN_MINUTES}}',
  codeSpaced: '{{MS_CODE_SPACED}}',
  code: '{{MS_CODE}}',
  primary: '{{MS_PRIMARY_COLOR}}',
  accent: '{{MS_ACCENT_COLOR}}',
};

const BUILD_PRIMARY = '#a1b2c3';
const BUILD_ACCENT = '#d4e5f6';
/** Two-character build code: the code box shows it spaced ("⟦ ⟧") and plain ("⟦⟧"). */
const BUILD_CODE = '⟦⟧';
const BUILD_CODE_SPACED = '⟦ ⟧';
/** The template only takes a number for the minutes, so a sentinel number stands in. */
const BUILD_MINUTES = 987654;

const { EMAIL_TEMPLATE_NAMES, renderEmailTemplate } = await import(
  pathToFileURL(join(root, 'packages/shared/dist/email/render-template.js')).href,
);
const { SUPPORTED_LANGUAGES } = await import(
  pathToFileURL(join(root, 'packages/shared/dist/i18n/languages.js')).href,
);

/** Same mapping as the form reminder shells: a vertical whose default is each document kind. */
const VERTICAL_FOR_KIND = {
  form: null,
  health_declaration: 'dance-studio',
  contract: 'photographer',
};

const OTP_CONTEXTS = ['email_verification', 'whatsapp_verification', 'security_reset'];

/** template key → variant → render input (without language/colours). */
function variants() {
  const out = {
    otp: {},
    class_cancellation: {},
    waiver_cancelled: {},
    enrolment_age_review_requested: {},
  };
  for (const context of OTP_CONTEXTS) {
    for (const named of [true, false]) {
      out.otp[`${context}:${named ? 'named' : 'unnamed'}`] = {
        templateName: EMAIL_TEMPLATE_NAMES.OTP,
        variables: {
          otpCode: BUILD_CODE,
          expiresInMinutes: BUILD_MINUTES,
          recipientName: named ? P.recipientName : undefined,
          usageContext: context,
        },
        expect: (named ? [P.recipientName] : []).concat([BUILD_CODE_SPACED, String(BUILD_MINUTES)]),
      };
    }
  }
  for (const withReason of [true, false]) {
    for (const withRebook of [true, false]) {
      out.class_cancellation[`${withReason ? 'reason' : 'no-reason'}:${withRebook ? 'rebook' : 'no-rebook'}`] = {
        templateName: EMAIL_TEMPLATE_NAMES.CLASS_CANCELLATION,
        variables: {
          recipientName: P.recipientName,
          cancelledClassName: P.className,
          cancelledDate: P.cancelledDate,
          cancellationReason: withReason ? P.cancellationReason : undefined,
          makeupCreditAmount: P.makeupCreditAmount,
          rebookUrl: withRebook ? P.rebookUrl : undefined,
        },
        // The wording has no date today; the slot is filled if a studio's text ever adds one.
        expect: [P.recipientName, P.className, P.makeupCreditAmount]
          .concat(withReason ? [P.cancellationReason] : [])
          .concat(withRebook ? [P.rebookUrl] : []),
      };
    }
  }
  for (const [kind, vertical] of Object.entries(VERTICAL_FOR_KIND)) {
    out.waiver_cancelled[kind] = {
      templateName: EMAIL_TEMPLATE_NAMES.WAIVER_CANCELLED,
      vertical,
      variables: { recipientName: P.recipientName, className: P.className, refundNote: P.refundNote },
      expect: [P.recipientName, P.className, P.refundNote],
    };
  }
  out.enrolment_age_review_requested.default = {
    templateName: EMAIL_TEMPLATE_NAMES.ENROLMENT_AGE_REVIEW_REQUESTED,
    variables: {
      studentName: P.studentName,
      className: P.className,
      // A string age with no range renders as the age itself: the slot for the whole cell.
      studentAge: P.ageDisplay,
      parentNote: P.parentNote,
      reviewUrl: P.reviewUrl,
    },
    expect: [P.studentName, P.className, P.ageDisplay, P.parentNote, P.reviewUrl],
  };
  return out;
}

async function renderShell(language, key, variant, spec) {
  const { html, subject } = await renderEmailTemplate({
    templateName: spec.templateName,
    language,
    vertical: spec.vertical ?? null,
    schoolName: P.schoolName,
    tenantColors: { primary_color: BUILD_PRIMARY, accent_color: BUILD_ACCENT },
    variables: spec.variables,
  });
  for (const token of spec.expect) {
    if (!html.includes(token)) {
      throw new Error(`${key} ${language}/${variant}: ${token} not found in the rendered email`);
    }
  }
  const branded = await brandShellHtml(html, root, BUILD_PRIMARY, BUILD_ACCENT);
  // The details table marks rows whose value is a placeholder as optional; every row
  // here always shows, as in the React template.
  const filled = branded
    .replace(/ data-ms-opt-row="[^"]*"/g, '')
    .split(BUILD_CODE_SPACED).join(P.codeSpaced)
    .split(BUILD_CODE).join(P.code)
    .split(String(BUILD_MINUTES)).join(P.expiresInMinutes)
    .split(BUILD_PRIMARY).join(P.primary)
    .split(BUILD_ACCENT).join(P.accent)
    .split('var(--email-primary)').join(P.primary)
    .split('var(--email-accent)').join(P.accent);
  return { html: filled, subject };
}

const shells = {};
for (const [key, byVariant] of Object.entries(variants())) {
  shells[key] = {};
  for (const language of SUPPORTED_LANGUAGES) {
    shells[key][language] = {};
    for (const [variant, spec] of Object.entries(byVariant)) {
      shells[key][language][variant] = await renderShell(language, key, variant, spec);
    }
  }
}

mkdirSync(outDir, { recursive: true });

const ts = `/** Generated by scripts/build-notice-email-shells.mjs — do not edit. */
import type { Language } from '../email-dist/i18n/languages.js';

export type NoticeEmailKey = ${Object.keys(shells).map((k) => `'${k}'`).join(' | ')};
export interface NoticeEmailShell { html: string; subject: string }

export const NOTICE_PLACEHOLDER = ${JSON.stringify(P, null, 2)} as const;

export type NoticeEmailValues = Partial<Record<keyof typeof NOTICE_PLACEHOLDER, string>>;

export const NOTICE_EMAIL_SHELLS: Record<NoticeEmailKey, Record<Language, Record<string, NoticeEmailShell>>> =
  ${JSON.stringify(shells, null, 2)};
`;

writeFileSync(outFile, ts, 'utf8');
console.log(`Wrote ${outFile}`);
