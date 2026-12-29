/**
 * Short how-to emails from OpalSwift to its studios (owner, 29 Dec 2026): when each one goes, who
 * gets it, and the email itself. The hourly run-idea-steps job sends them
 * (supabase/functions/_shared/studio-tips.ts); Platform > Emails to studios shows and changes them.
 * Both ask studioEmailState(), so the page always shows what the job will do. Pure.
 */
import { isAutoEmailRestDay } from './autoEmails.js';
import { copyIn, copyList } from './i18n/copy.js';
import type { Language } from './i18n/languages.js';
import { emailPageShell, escapeHtml, type BuiltEmail } from './leadShare.js';
import { OPALSWIFT_CONTACT_EMAIL } from './poweredBy.js';
import { addStudioDays, studioDate, studioDateAndHour } from './studioTime.js';

export const STUDIO_TIPS = ['lead_forms'] as const;
export type StudioTip = (typeof STUDIO_TIPS)[number];

export function isStudioTip(value: unknown): value is StudioTip {
  return (STUDIO_TIPS as readonly unknown[]).includes(value);
}

/** When an email goes: this many days after the studio joined, from this hour (Israel time). */
export interface StudioEmailSetting {
  enabled: boolean;
  days: number;
  hour: number;
}

export const STUDIO_EMAIL_DEFAULTS: Record<StudioTip, StudioEmailSetting> = {
  lead_forms: { enabled: true, days: 3, hour: 9 },
};

/** The same limits as the checks on platform_studio_emails. */
export const STUDIO_EMAIL_LIMITS = { maxDays: 60, minHour: 7, maxHour: 20 } as const;

/**
 * Studios that joined too long ago for their own day get the email on this day (owner, 29 Dec
 * 2026: "next week"), whether or not a shared link already brought them a lead.
 */
export const OPEN_STUDIOS_DAY = '2027-01-04';

/** An email that is this many days late (switched off, or the job was down) isn't sent any more. */
const LATE_AFTER_DAYS = 7;
/** No email goes out from this hour until the next day. */
const EVENING_HOUR = 21;

/** What the owner saved (platform_studio_emails) over the defaults. */
export function studioEmailSettings(
  rows: ReadonlyArray<{ tip: string; enabled: boolean; send_days: number; send_hour: number }>,
): Record<StudioTip, StudioEmailSetting> {
  const settings = { ...STUDIO_EMAIL_DEFAULTS };
  for (const row of rows) {
    if (isStudioTip(row.tip)) settings[row.tip] = { enabled: row.enabled, days: row.send_days, hour: row.send_hour };
  }
  return settings;
}

/** One studio as studio_email_facts() gives it. */
export interface StudioEmailFacts {
  tenant_id: string;
  name: string;
  subdomain: string | null;
  custom_domain: string | null;
  joined_at: string;
  admin_email: string | null;
  admin_name: string | null;
  language: string | null;
  tips_on: boolean;
  is_open: boolean;
  shared_lead: boolean;
  /** The emails it already got, and when. */
  sent: Record<string, string>;
  /** Of those, the ones that may not have arrived, and how each ended. */
  not_delivered: Record<string, string>;
}

/**
 * sent         it got the email (day: when)
 * bounced      the address takes no email
 * unsure       no answer came from the email service, so it may not have arrived
 * off          the owner switched this email off
 * studio_off   the studio switched tips off
 * no_admin     nobody to send it to
 * not_open     the studio's trial or plan ended
 * already_done it already does what the email shows
 * late         its day passed over a week ago
 * waiting      it goes on `day`
 * due          it goes now
 */
export type StudioEmailState =
  | { state: 'off' | 'studio_off' | 'no_admin' | 'not_open' | 'already_done' | 'late' }
  | { state: 'sent' | 'bounced' | 'unsure' | 'waiting' | 'due'; day: string };

/** Pure: the next day an email may go, from this one on (never Shabbat or a holiday). */
export function nextStudioEmailDay(day: string): string {
  let next = day;
  while (isAutoEmailRestDay(next)) next = addStudioDays(next, 1);
  return next;
}

/** Pure: where one studio stands with one email at this moment. */
export function studioEmailState(tip: StudioTip, setting: StudioEmailSetting, studio: StudioEmailFacts, now: Date): StudioEmailState {
  const sentAt = studio.sent[tip];
  if (sentAt) {
    const ended = studio.not_delivered[tip];
    return { state: !ended ? 'sent' : ended === 'bounced' ? 'bounced' : 'unsure', day: studioDate(new Date(sentAt)) };
  }
  if (!setting.enabled) return { state: 'off' };
  if (!studio.tips_on) return { state: 'studio_off' };
  if (!studio.admin_email) return { state: 'no_admin' };
  if (!studio.is_open) return { state: 'not_open' };

  const ownDay = addStudioDays(studioDate(new Date(studio.joined_at)), setting.days);
  const openAlready = ownDay < OPEN_STUDIOS_DAY;
  if (!openAlready && studio.shared_lead) return { state: 'already_done' };

  const day = nextStudioEmailDay(openAlready ? OPEN_STUDIOS_DAY : ownDay);
  const { date: today, hour } = studioDateAndHour(now);
  if (today > addStudioDays(day, LATE_AFTER_DAYS)) return { state: 'late' };
  if (today < day) return { state: 'waiting', day };
  if (isAutoEmailRestDay(today)) return { state: 'waiting', day: nextStudioEmailDay(today) };
  if (hour < setting.hour) return { state: 'waiting', day: today };
  if (hour >= EVENING_HOUR) return { state: 'waiting', day: nextStudioEmailDay(addStudioDays(today, 1)) };
  return { state: 'due', day: today };
}

/** The pages an email can link to, by the name used in its wording: [your form](form). */
function tipLinks(base: string): Record<string, string> {
  return {
    form: `${base}/inquire`,
    leads: `${base}/admin/leads`,
    lead_forms: `${base}/admin/leads/get`,
  };
}

const LINK = /\[([^\]]+)\]\((\w+)\)/g;
const BOLD = /\*\*([^*]+)\*\*/g;

/** One line of wording as HTML: escaped, then **bold** and [words](page). */
function lineHtml(line: string, links: Record<string, string>): string {
  return escapeHtml(line)
    .replace(LINK, (words: string, label: string, page: string) =>
      links[page] ? `<a href="${escapeHtml(links[page])}" style="color:#4A58E8">${label}</a>` : words)
    .replace(BOLD, '<b>$1</b>');
}

/** The same line as plain text, with each address in brackets after its words. */
function lineText(line: string, links: Record<string, string>): string {
  return line
    .replace(LINK, (words: string, label: string, page: string) => (links[page] ? `${label} (${links[page]})` : words))
    .replace(BOLD, '$1');
}

/** The email, in one language, with this studio's own links. */
export function studioTipEmail(input: {
  tip: StudioTip;
  lang: Language;
  recipientName?: string | null;
  /** The studio's own address, without a trailing slash. */
  baseUrl: string;
  /** Turns these emails off for the studio in one click. */
  stopUrl: string;
}): BuiltEmail {
  const { tip, lang } = input;
  const t = copyIn(lang);
  const links = tipLinks(input.baseUrl);
  const first = input.recipientName?.trim().split(/\s+/)[0];
  const greeting = first ? t('studio_tips.greeting_named', { name: first }) : t('studio_tips.greeting');
  const intro = t(`studio_tips.${tip}.intro`);
  const steps = copyList(lang, `studio_tips.${tip}.steps`);
  const places = copyList(lang, `studio_tips.${tip}.places`);
  const after = t(`studio_tips.${tip}.after`);
  const closing = t('studio_tips.closing');
  const signature = t('studio_tips.signature');
  const stop = t('studio_tips.stop');

  const p = (line: string) => `<p>${lineHtml(line, links)}</p>`;
  const list = (tag: 'ol' | 'ul', lines: string[]) =>
    `<${tag} style="margin:0 0 12px;padding-inline-start:24px">${lines.map((l) => `<li style="margin:0 0 6px">${lineHtml(l, links)}</li>`).join('')}</${tag}>`;
  const html = emailPageShell(
    lang,
    `<p>${escapeHtml(greeting)}</p>${p(intro)}${list('ol', steps)}${list('ul', places)}${p(after)}${p(closing)}<p>${escapeHtml(signature)}</p>` +
      `<p style="border-top:1px solid #E5E7EB;padding-top:12px;font-size:13px;color:#4B5563"><bdi>OpalSwift</bdi> · <bdi>${OPALSWIFT_CONTACT_EMAIL}</bdi> · ` +
      `<a href="${escapeHtml(input.stopUrl)}" style="color:#4B5563">${escapeHtml(stop)}</a></p>`,
  );
  const text =
    [
      greeting,
      lineText(intro, links),
      steps.map((l, i) => `${i + 1}. ${lineText(l, links)}`).join('\n'),
      places.map((l) => `• ${lineText(l, links)}`).join('\n'),
      lineText(after, links),
      closing,
      signature,
      `OpalSwift · ${OPALSWIFT_CONTACT_EMAIL}\n${stop}: ${input.stopUrl}`,
    ].join('\n\n') + '\n';
  return { subject: t(`studio_tips.${tip}.subject`), html, text };
}
