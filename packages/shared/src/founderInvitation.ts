import { marketingFooterText, withAdvertisementPrefix } from './autoEmails.js';
import { formatCalendarDay, formatCurrency, localeFor } from './format.js';
import { copyIn } from './i18n/copy.js';
import { directionOf, SUPPORTED_LANGUAGES } from './i18n/languages.js';
import { emailButtonHtml, emailColour, emailPageShell, escapeHtml, type BuiltEmail } from './leadShare.js';
import { founderShownStep, founderYearAgorot, PLAN_PRICE_AGOROT, PRIVATE_OFFER_PARAM } from './platformPlan.js';
import { OPALSWIFT_CONTACT_EMAIL } from './poweredBy.js';
import { SELF_SERVE_PATH } from './selfServeSignup.js';

/** The sign-up link for a founder code, on the platform's address. */
export function founderLink(platformOrigin: string, code: string): string {
  return `${platformOrigin.replace(/\/+$/, '')}${SELF_SERVE_PATH}?${PRIVATE_OFFER_PARAM}=${encodeURIComponent(code)}`;
}

/** What happened to one place when "Send invitations" was pressed. */
export type InvitationResult = 'sent' | 'no_consent' | 'ended' | 'failed';

export interface FounderInvitationInput {
  code: string;
  monthlyAgorot: number;
  /** The soft step this place was given with (platform_private_codes.step_*); null: the default step. */
  step?: { step_agorot: number | null; step_months: number | null } | null;
  /** The place includes a free set-up call. */
  freeCall: boolean;
  /** yyyy-mm-dd: the last day the code can be used. */
  lastDay: string;
  signUpUrl: string;
  /** The sender's details in the footer, beside its name. */
  senderDetails: string;
  unsubscribeUrl: string;
}

/**
 * The founder invitation (owner, 29 Dec 2026): OpalSwift's email to one person it gave a founder
 * place. An advertisement by law: the Hebrew word first in the subject, who sends it, and a link
 * that stops these emails. English first, then Hebrew, like every automatic email. The same words
 * for "See the email first" in Platform → Billing. It never says how many places there are (owner).
 */
export function buildFounderInvitation(input: FounderInvitationInput): BuiltEmail {
  const colour = emailColour(null);
  // The whole path is shown (owner, 29 Dec 2026: "real price needs to be transparent").
  const step = founderShownStep(input.step ?? null);
  const parts = SUPPORTED_LANGUAGES.map((lang) => {
    const t = copyIn(lang);
    const money = (agorot: number) => formatCurrency(agorot, 'ILS', lang);
    const day = formatCalendarDay(input.lastDay, localeFor(lang));
    const points = [
      t('platform.founder.price', {
        price: money(input.monthlyAgorot),
        step: money(step.agorot ?? PLAN_PRICE_AGOROT.month),
        stepMonths: t('platform.founder_next.months', { count: Number(step.months) || 0 }),
        normal: money(PLAN_PRICE_AGOROT.month),
        year: money(founderYearAgorot(input.monthlyAgorot)),
        yearNormal: money(PLAN_PRICE_AGOROT.year),
      }),
      ...(input.freeCall ? [t('platform.founder.call')] : []),
    ];
    const title = t('platform.founder.title');
    const codeLabel = t('platform.founder.code');
    const useBy = t('platform.founder.use_by', { day });
    const button = t('platform.founder.button');
    const contact = t('platform.founder.contact', { email: OPALSWIFT_CONTACT_EMAIL });
    const footer = marketingFooterText(lang, input.senderDetails, input.unsubscribeUrl);
    const stop = t('platform.founder.stop');
    const [why] = footer.split('\n');
    return {
      subject: t('platform.founder.subject'),
      html:
        `<div dir="${directionOf(lang)}"><h1 style="font-size:20px;margin:0 0 12px">${escapeHtml(title)}</h1>` +
        `<ul style="padding-inline-start:20px;margin:0 0 16px">${points.map((p) => `<li style="margin-bottom:6px">${escapeHtml(p)}</li>`).join('')}</ul>` +
        `<p style="border:1px solid #E5E7EB;border-radius:10px;padding:12px;text-align:center;margin:0 0 16px">${escapeHtml(codeLabel)}<br>` +
        `<b dir="ltr" style="font-size:18px;unicode-bidi:isolate">${escapeHtml(input.code)}</b></p>` +
        `<p>${escapeHtml(useBy)}</p>` +
        emailButtonHtml(input.signUpUrl, button, colour) +
        `<p>${escapeHtml(contact)}</p>` +
        `<p style="font-size:12px;color:#6B7280">${escapeHtml(why)}<br>` +
        `<a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#6B7280">${escapeHtml(stop)}</a></p></div>`,
      text: [title, points.map((p) => `• ${p}`).join('\n'), `${codeLabel}: ${input.code}`, useBy, `${button}: ${input.signUpUrl}`, contact, footer].join('\n\n'),
    };
  });
  const below = copyIn('he')('platform.founder.hebrew_below');
  return {
    subject: withAdvertisementPrefix(parts.map((p) => p.subject).join(' | ')),
    html: emailPageShell(
      'en',
      `<p dir="rtl" style="font-size:13px;color:#4B5563">${escapeHtml(below)}</p>` +
        parts.map((p) => p.html).join('<hr style="border:none;border-top:1px solid #E5E7EB;margin:20px 0">'),
    ),
    text: `${below}\n\n${parts.map((p) => p.text).join('\n\n* * *\n\n')}\n`,
  };
}
