/**
 * The email OpalSwift sends an osek patur studio once a year, when what it received reaches 70% of
 * the yearly limit (owner, 31 Dec 2026). When it goes: osekPatur.ts and
 * supabase/functions/_shared/osek-patur-emails.ts. Pure.
 */
import { formatCurrency, localeFor } from './format.js';
import { copyIn } from './i18n/copy.js';
import type { Language } from './i18n/languages.js';
import { emailButtonHtml, emailColour, emailPageShell, escapeHtml, type BuiltEmail } from './leadShare.js';
import { OSEK_PATUR_SOURCES, osekPaturMonthName, type OsekPaturState } from './osekPatur.js';
import { OPALSWIFT_CONTACT_EMAIL } from './poweredBy.js';
import { lineHtml, lineText } from './studioTipEmail.js';

export function osekPaturEmail(input: {
  state: OsekPaturState;
  lang: Language;
  recipientName?: string | null;
  /** The studio's own address, without a trailing slash. */
  baseUrl: string;
  /** Turns this email off for the studio in one click. */
  stopUrl: string;
}): BuiltEmail {
  const { state, lang } = input;
  const t = copyIn(lang);
  const money = (minor: number) => formatCurrency(minor, 'ILS', localeFor(lang));
  const over = state.step === 'over';
  const words = { percent: state.percent, total: money(state.totalMinor), limit: money(state.limitMinor), limitYear: state.limitYear, year: state.year };
  const links: Record<string, string> = { law: OSEK_PATUR_SOURCES.law, status: `${input.baseUrl}/admin/settings?tab=legal` };

  const first = input.recipientName?.trim().split(/\s+/)[0];
  const greeting = first ? t('osek_patur_email.greeting_named', { name: first }) : t('osek_patur_email.greeting');
  const lines = [
    t(`osek_patur_email.${over ? 'received_over' : 'received'}`, words),
    ...(state.limitYear !== state.year ? [t('osek_patur_email.old_limit', words)] : []),
    ...(over ? [t('osek_patur_email.over')] : []),
    ...(!over && state.pace?.passesInMonth ? [t('osek_patur_email.pace', { month: osekPaturMonthName(state.pace.passesInMonth, localeFor(lang)) })] : []),
    ...(over ? [] : [t('osek_patur_email.two_things')]),
  ];
  const bullets = over ? [t('osek_patur_email.back')] : [t('osek_patur_email.back'), t('osek_patur_email.ask_first')];
  const button = t('osek_patur_email.button');
  const months = `${input.baseUrl}/admin/finance`;
  const status = t('osek_patur_email.not_patur');
  const stop = t('osek_patur_email.stop');

  const p = (line: string) => `<p>${lineHtml(line, links)}</p>`;
  const html = emailPageShell(
    lang,
    `<p>${escapeHtml(greeting)}</p>${lines.map(p).join('')}` +
      `<ul style="margin:0 0 12px;padding-inline-start:24px">${bullets.map((l) => `<li style="margin:0 0 6px">${lineHtml(l, links)}</li>`).join('')}</ul>` +
      `${emailButtonHtml(months, button, emailColour(null))}${p(status)}` +
      `<p style="border-top:1px solid #E5E7EB;padding-top:12px;font-size:13px;color:#4B5563"><bdi>OpalSwift</bdi> · <bdi>${OPALSWIFT_CONTACT_EMAIL}</bdi> · ` +
      `<a href="${escapeHtml(input.stopUrl)}" style="color:#4B5563">${escapeHtml(stop)}</a></p>`,
  );
  const text =
    [
      greeting,
      ...lines.map((l) => lineText(l, links)),
      bullets.map((l) => `• ${lineText(l, links)}`).join('\n'),
      `${button}: ${months}`,
      lineText(status, links),
      `OpalSwift · ${OPALSWIFT_CONTACT_EMAIL}\n${stop}: ${input.stopUrl}`,
    ].join('\n\n') + '\n';
  return { subject: t(`osek_patur_email.${over ? 'subject_over' : 'subject'}`, words), html, text };
}
