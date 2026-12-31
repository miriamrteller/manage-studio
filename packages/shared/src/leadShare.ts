/**
 * Content for sharing a studio's enquiry form (docs/plans/LEADS.md, 2c).
 *
 * Used by the web app (Get leads panel) and by the send-lead-form-link Edge
 * Function (via the email-dist bundle), so the emails are built on the server
 * from fixed templates: an admin never sends free text through the platform.
 * Pure and dependency-free.
 */

import { GENERAL_WORDS, type StudioWords } from './config/studio-words.js';
import {
  cleanEmailText,
  emailSlotMax,
  emailWordsHtml,
  emptyEmailWords,
  type EmailTextKey,
  type EmailTextSet,
  type EmailTextSlot,
  type EmailWords,
} from './emailTexts.js';
import { SUPPORTED_LANGUAGES, directionOf, type Language } from './i18n/languages.js';
import { copy, copyIn, copyList } from './i18n/copy.js';

export const WEBSITE_PLATFORMS = ['wix', 'wordpress', 'squarespace', 'google_sites'] as const;
export type WebsitePlatform = (typeof WEBSITE_PLATFORMS)[number];

export const WEBSITE_PLATFORM_NAMES: Record<WebsitePlatform, string> = {
  wix: 'Wix',
  wordpress: 'WordPress',
  squarespace: 'Squarespace',
  google_sites: 'Google Sites',
};

/** 3–4 steps per website builder for pasting the embed code (lead_share.website_steps). */
export const WEBSITE_STEPS = Object.fromEntries(
  SUPPORTED_LANGUAGES.map((language) => [
    language,
    Object.fromEntries(WEBSITE_PLATFORMS.map((p) => [p, copyList(language, `lead_share.website_steps.${p}`)])),
  ]),
) as Record<Language, Record<WebsitePlatform, string[]>>;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** The iframe a studio pastes into its own site (form on the studio's OpalSwift host). */
export function embedIframe(formOrigin: string, title: string): string {
  const src = `${formOrigin}/embed/inquire?src=website`;
  return (
    `<iframe src="${escapeHtml(src)}" title="${escapeHtml(title)}" width="100%" height="900" ` +
    `style="border:0;max-width:640px" loading="lazy"></iframe>`
  );
}

export interface BuiltEmail {
  subject: string;
  html: string;
  text: string;
}

function shell(lang: Language, body: string): string {
  const dir = directionOf(lang);
  return (
    `<!doctype html><html lang="${lang}" dir="${dir}"><body style="font-family:Arial,Helvetica,sans-serif;` +
    `font-size:15px;line-height:1.5;color:#111827;max-width:560px;margin:0 auto;padding:16px">${body}</body></html>`
  );
}

export function emailButtonHtml(href: string, label: string, colour: string): string {
  return (
    `<p><a href="${escapeHtml(href)}" style="display:inline-block;background:${colour};color:#ffffff;` +
    `text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold">${escapeHtml(label)}</a></p>`
  );
}

const HEX_RE = /^#[0-9a-f]{6}$/i;

/** The plain email page every built email uses (also the studio's own automatic emails). */
export const emailPageShell = shell;

/** A studio colour for buttons and links, or OpalSwift's blue when it isn't a full #rrggbb. */
export function emailColour(colour: string | null | undefined): string {
  return colour && HEX_RE.test(colour) ? colour : '#4A58E8';
}

/** The studio's own words for one language, or null when it uses ours (message) / has none (sign-off). */
function ownWords(words: Partial<EmailTextSet> | null | undefined, slot: EmailTextSlot, he: boolean): string {
  const w = words?.[slot];
  return cleanEmailText(he ? w?.he : w?.en, emailSlotMax(slot));
}

/** The sign-off paragraph(s) under the button, when the studio wrote one. */
function signoffHtml(signoff: string): string {
  return signoff ? emailWordsHtml(signoff) : '';
}

/**
 * Our standard words for each email the studio can edit (owner, 17 Dec 2026). The message is the
 * paragraph after "Hello <name>,"; the sign-off is empty (none) unless the studio writes one.
 * Class list: the classes it picked are added in their own line, so the words don't name them.
 */
export function standardEmailWords(key: EmailTextKey, studio: string, studioWords: StudioWords = GENERAL_WORDS): EmailTextSet {
  // A photographer's gallery email speaks of photos; everyone else's of files.
  const list = studioWords.photography && key === 'gallery_ready' ? 'standard_photographer' : 'standard';
  const words = (language: Language) => copy(language, `lead_share.${list}.${key}`, { studio }, studioWords);
  const message: EmailWords = { en: words('en'), he: words('he') };
  return { message, signoff: emptyEmailWords() };
}

/**
 * "<Studio> sent you its enquiry form": the link only. No marketing content,
 * and no consent is implied by receiving it.
 */
export function formLinkEmail(input: {
  studio: string;
  recipientName?: string | null;
  formUrl: string;
  lang: Language;
  colour?: string | null;
  /** The studio's own message and sign-off (owner, 17 Dec 2026); greeting, button and link stay. */
  words?: Partial<EmailTextSet> | null;
}): BuiltEmail {
  const { studio, formUrl, lang } = input;
  const name = input.recipientName?.trim();
  const colour = input.colour && HEX_RE.test(input.colour) ? input.colour : '#4A58E8';
  const he = lang === 'he';
  const t = copyIn(lang);
  const subject = t('lead_share.form_subject', { studio });
  const greeting = greetingFor(lang, name);
  const line = ownWords(input.words, 'message', he) || standardEmailWords('form_link', studio).message[lang];
  const signoff = ownWords(input.words, 'signoff', he);
  const cta = t('lead_share.form_cta');
  const reply = t('lead_share.form_reply');
  const html = shell(
    lang,
    `<p>${escapeHtml(greeting)}</p>${emailWordsHtml(line)}${emailButtonHtml(formUrl, cta, colour)}` +
      `<p style="font-size:13px;color:#4B5563" dir="ltr">${escapeHtml(formUrl)}</p>${signoffHtml(signoff)}<p>${escapeHtml(reply)}</p>`,
  );
  const text = [greeting, line, formUrl, signoff, reply].filter(Boolean).join('\n\n') + '\n';
  return { subject, html, text };
}

/** The page a lead is sent to after an enquiry: the class list or the booking page. */
export type StudioLinkKind = 'class_link' | 'booking_link';

export const STUDIO_LINK_PATHS: Record<StudioLinkKind, '/classes' | '/book'> = {
  class_link: '/classes',
  booking_link: '/book',
};

/** At most this many classes in one class link (owner, 2 Dec 2026: choose one or more). */
export const MAX_LINK_CLASSES = 10;

/**
 * Pure: the class list link, to only the chosen classes when there are any
 * (`/classes?class=<id>,<id>`, which shows just those, with "See all classes").
 */
export function classLinkUrl(origin: string, offeringIds?: readonly string[] | null): string {
  const ids = [...new Set((offeringIds ?? []).filter(Boolean))].slice(0, MAX_LINK_CLASSES);
  return ids.length > 0 ? `${origin}/classes?class=${ids.join(',')}` : `${origin}/classes`;
}

/**
 * "<Studio>: our classes" / "<Studio>: book a time": the lead's next step for class
 * studios and appointment businesses (13 Nov 2026, fewer steps), the way photographers
 * send a quote. The studio may write its own message and sign-off (17 Dec 2026); the
 * greeting, the classes it picked, the button and the link stay automatic.
 */
export function studioLinkEmail(input: {
  studio: string;
  recipientName?: string | null;
  url: string;
  kind: StudioLinkKind;
  /** Kept for callers; every email is English first, then Hebrew (owner, 2 Dec 2026). */
  lang: Language;
  colour?: string | null;
  /** The classes the studio chose for them (class link only); named in the email. */
  classNames?: readonly string[] | null;
  /** The studio's own message and sign-off (owner, 17 Dec 2026). */
  words?: Partial<EmailTextSet> | null;
  /** What the studio calls an appointment (studioWordsOf). */
  studioWords?: StudioWords;
}): BuiltEmail {
  const { studio, url, kind } = input;
  const chosen = (input.classNames ?? []).map((n) => n.trim()).filter(Boolean);
  const name = input.recipientName?.trim();
  const colour = input.colour && HEX_RE.test(input.colour) ? input.colour : '#4A58E8';
  const classes = kind === 'class_link';
  const part = (he: boolean) => {
    const language: Language = he ? 'he' : 'en';
    const t = copyIn(language, input.studioWords);
    const greeting = greetingFor(language, name);
    const own = ownWords(input.words, 'message', he);
    // Our words name the classes in the sentence; with her own words they get their own line.
    const classLine = own && classes && chosen.length > 0 ? classLineFor(language, chosen) : null;
    const line = own
      ? own
      : classes && chosen.length > 0
        ? t('lead_share.picked', { studio, list: chosen.join(', ') })
        : standardEmailWords(kind, studio, input.studioWords).message[language];
    const signoff = ownWords(input.words, 'signoff', he);
    const cta = t(classes ? 'lead_share.cta_classes' : 'lead_share.cta_book');
    const reply = t('lead_share.reply');
    const subject = t(classes ? 'lead_share.subject_classes' : 'lead_share.subject_book', { studio });
    const link = he ? withLangHe(url) : url;
    return { greeting, line, classLine, signoff, cta, reply, subject, link };
  };
  const en = part(false);
  const he = part(true);
  const block = (p: typeof en, dir: 'ltr' | 'rtl') =>
    `<div dir="${dir}"><p>${escapeHtml(p.greeting)}</p>${emailWordsHtml(p.line)}` +
    (p.classLine ? `<p><b>${escapeHtml(p.classLine)}</b></p>` : '') +
    `${emailButtonHtml(p.link, p.cta, colour)}` +
    `<p style="font-size:13px;color:#4B5563" dir="ltr">${escapeHtml(p.link)}</p>${signoffHtml(p.signoff)}<p>${escapeHtml(p.reply)}</p></div>`;
  const html = shell(
    'en',
    `<p dir="rtl" style="font-size:13px;color:#4B5563">${escapeHtml(HEBREW_BELOW)}</p>` +
      block(en, 'ltr') +
      '<hr style="border:none;border-top:1px solid #E5E7EB;margin:20px 0">' +
      block(he, 'rtl'),
  );
  const textPart = (p: typeof en) => [p.greeting, p.line, p.classLine, p.link, p.signoff, p.reply].filter(Boolean).join('\n\n') + '\n';
  const text = `${HEBREW_BELOW}\n\n${textPart(en)}\n* * *\n\n${textPart(he)}`;
  return { subject: `${en.subject} | ${he.subject}`, html, text };
}

/** A class an enrol link can point to: its id and the term (season) it runs in. */
export interface EnrolLinkClass {
  id: string;
  season_id?: string | null;
}

/**
 * Pure: where an enrol reminder sends the family (owner, 13 Dec 2026).
 * One class with its term: straight into enrolment with that class picked
 * (`/enrol?class=<id>&term=<season id>`). Several classes: the class list showing
 * just those, each with its own Enrol button. None: the enrol page, which starts
 * with the class picker.
 */
export function enrolLinkUrl(origin: string, classes?: ReadonlyArray<EnrolLinkClass> | null): string {
  const list = (classes ?? []).filter((c) => !!c?.id);
  if (list.length === 1 && list[0].season_id) {
    const params = new URLSearchParams({ class: list[0].id, term: list[0].season_id });
    return `${origin}/enrol?${params.toString()}`;
  }
  if (list.length > 0) return classLinkUrl(origin, list.map((c) => c.id));
  return `${origin}/enrol`;
}

/** The standard enrol reminder paragraph naming the child or children (owner, 16 Dec 2026). */
export function enrolStandardTextFor(studio: string, who: string): { en: string; he: string } {
  const words = (language: Language) => copy(language, 'lead_share.enrol_standard_named', { studio, who });
  return { en: words('en'), he: words('he') };
}

/** "Noa", "Noa and Tamar", "Noa, Tamar and Ella" (the joining word: lead_share.and_join). */
export function joinChildNames(names: readonly string[], he: boolean): string {
  if (names.length <= 1) return names[0] ?? '';
  const rest = names.slice(0, -1).join(', ');
  const last = names[names.length - 1];
  return copy(he ? 'he' : 'en', 'lead_share.and_join', { rest, last });
}

/** "Hello Noa," or "Hello," in a language. */
function greetingFor(language: Language, name: string | null | undefined): string {
  return name ? copy(language, 'lead_share.greeting_named', { name }) : copy(language, 'lead_share.greeting');
}

/** "Class: Ballet 1" / "Classes: Ballet 1, Jazz". */
function classLineFor(language: Language, chosen: readonly string[]): string {
  return copy(language, chosen.length === 1 ? 'lead_share.class_line_one' : 'lead_share.class_line_many', { list: chosen.join(', ') });
}

/**
 * "Reminder to enrol" (owner, 13 Dec 2026: a ready email that is always there to
 * send). Fixed text with the enrol link as a button; English first, then Hebrew,
 * like the other link emails. Names the classes when the studio chose some.
 */
export function enrolReminderEmail(input: {
  studio: string;
  recipientName?: string | null;
  url: string;
  colour?: string | null;
  classNames?: readonly string[] | null;
  /** Automatic reminders: when the class next meets, already worded per language. */
  nextClass?: { en: string; he: string } | null;
  /** Automatic reminders: a one-click link that stops them (and any other news from the studio). */
  stopUrl?: string | null;
  /**
   * The studio's own message and sign-off (owner, 16 and 17 Dec 2026). Greeting, class line,
   * button, link and stop line stay automatic around them.
   */
  words?: Partial<EmailTextSet> | null;
  /** The child or children it is about (owner, 16 Dec 2026: every reminder names them). */
  childNames?: readonly string[] | null;
}): BuiltEmail {
  const { studio, url } = input;
  const kids = [...new Set((input.childNames ?? []).map((n) => n.trim()).filter(Boolean))];
  const stopUrl = input.stopUrl?.trim() || null;
  const chosen = (input.classNames ?? []).map((n) => n.trim()).filter(Boolean);
  const name = input.recipientName?.trim();
  const colour = input.colour && HEX_RE.test(input.colour) ? input.colour : '#4A58E8';
  const part = (he: boolean) => {
    const language: Language = he ? 'he' : 'en';
    const t = copyIn(language);
    const greeting = greetingFor(language, name);
    const own = ownWords(input.words, 'message', he);
    const who = kids.length ? joinChildNames(kids, he) : '';
    const line =
      own || (who ? enrolStandardTextFor(studio, who)[language] : standardEmailWords('enrol_reminder', studio).message[language]);
    // The studio's own words may not name the child: say who it is for.
    const forLine = own && who ? t('lead_share.for_line', { who }) : null;
    const signoff = ownWords(input.words, 'signoff', he);
    const classLine = chosen.length === 0 ? null : classLineFor(language, chosen);
    const cta = t('lead_share.cta_enrol');
    const reply = t('lead_share.reply');
    const subject = t(who ? 'lead_share.subject_enrol_named' : 'lead_share.subject_enrol', { studio, who });
    const link = he ? withLangHe(url) : url;
    const nextLine = input.nextClass ? t('lead_share.next_class', { when: input.nextClass[language] }) : null;
    // [[LAWYER: confirm]] stop line of the automatic enrol reminders (AWAITING-LAWYER-REVIEW.md row 54).
    const stopLine = stopUrl
      ? he
        ? 'לא רוצים לקבל מאיתנו תזכורות ועדכונים? אפשר להפסיק כאן:'
        : "Don't want reminders or news from us? Stop them here:"
      : null;
    return { greeting, line, forLine, classLine, nextLine, signoff, cta, reply, subject, link, stopLine };
  };
  const en = part(false);
  const he = part(true);
  const block = (p: typeof en, dir: 'ltr' | 'rtl') =>
    `<div dir="${dir}"><p>${escapeHtml(p.greeting)}</p>${emailWordsHtml(p.line)}` +
    (p.forLine ? `<p><b>${escapeHtml(p.forLine)}</b></p>` : '') +
    (p.classLine ? `<p><b>${escapeHtml(p.classLine)}</b></p>` : '') +
    (p.nextLine ? `<p>${escapeHtml(p.nextLine)}</p>` : '') +
    `${emailButtonHtml(p.link, p.cta, colour)}` +
    `<p style="font-size:13px;color:#4B5563" dir="ltr">${escapeHtml(p.link)}</p>${signoffHtml(p.signoff)}<p>${escapeHtml(p.reply)}</p>` +
    (p.stopLine && stopUrl
      ? `<p style="font-size:12px;color:#6B7280">${escapeHtml(p.stopLine)} <a href="${escapeHtml(stopUrl)}" style="color:#6B7280">${escapeHtml(stopUrl)}</a></p>`
      : '') +
    '</div>';
  const html = shell(
    'en',
    `<p dir="rtl" style="font-size:13px;color:#4B5563">${escapeHtml(HEBREW_BELOW)}</p>` +
      block(en, 'ltr') +
      '<hr style="border:none;border-top:1px solid #E5E7EB;margin:20px 0">' +
      block(he, 'rtl'),
  );
  const textPart = (p: typeof en) =>
    [p.greeting, p.line, p.forLine, p.classLine, p.nextLine, p.link, p.signoff, p.reply, p.stopLine && stopUrl ? `${p.stopLine} ${stopUrl}` : null]
      .filter(Boolean)
      .join('\n\n');
  const text = `${HEBREW_BELOW}\n\n${textPart(en)}\n\n* * *\n\n${textPart(he)}\n`;
  return { subject: `${en.subject} | ${he.subject}`, html, text };
}

const HEBREW_BELOW = 'עברית בהמשך ⬇';

/** The same link with lang=he, so the Hebrew button opens the page in Hebrew. */
function withLangHe(url: string): string {
  try {
    const u = new URL(url);
    u.searchParams.set('lang', 'he');
    return u.toString();
  } catch {
    return url;
  }
}

/** "How to add <Studio>'s enquiry form to the website": the code plus steps per builder. */
export function websiteInstructionsEmail(input: {
  studio: string;
  formOrigin: string;
  lang: Language;
}): BuiltEmail {
  const { studio, formOrigin, lang } = input;
  const t = copyIn(lang);
  const iframe = embedIframe(formOrigin, t('lead_share.website_iframe_title', { studio }));
  const subject = t('lead_share.website_subject', { studio });
  const intro = t('lead_share.website_intro', { studio });
  const stepsTitle = t('lead_share.website_steps_title');
  const outro = t('lead_share.website_outro');
  const steps = WEBSITE_PLATFORMS.map(
    (p) =>
      `<p style="margin:12px 0 4px"><b>${WEBSITE_PLATFORM_NAMES[p]}</b></p><ol style="margin:0">` +
      WEBSITE_STEPS[lang][p].map((s) => `<li>${escapeHtml(s)}</li>`).join('') +
      '</ol>',
  ).join('');
  const html = shell(
    lang,
    `<p>${escapeHtml(intro)}</p>` +
      `<pre dir="ltr" style="white-space:pre-wrap;word-break:break-all;background:#F3F4F6;padding:12px;border-radius:6px;font-size:13px">${escapeHtml(iframe)}</pre>` +
      `<p>${escapeHtml(stepsTitle)}</p>${steps}<p>${escapeHtml(outro)}</p>`,
  );
  const textSteps = WEBSITE_PLATFORMS.map(
    (p) => `${WEBSITE_PLATFORM_NAMES[p]}\n${WEBSITE_STEPS[lang][p].map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
  ).join('\n\n');
  const text = `${intro}\n\n${iframe}\n\n${stepsTitle}\n\n${textSteps}\n\n${outro}\n`;
  return { subject, html, text };
}

/**
 * "Send a test email to me" (owner, 29 Dec 2026: "every email should have a test button"). One
 * email the studio can edit, in one language, with the words exactly as typed (saved or not), to
 * the signed-in admin only. Its subject starts with "[Test]" and a note says it is a test: the
 * client's name, details, links and buttons are added only in the real email, so nothing is made.
 */
export function emailTextTestEmail(input: {
  key: EmailTextKey;
  studio: string;
  recipientName?: string | null;
  words: Partial<EmailTextSet> | null;
  lang: Language;
  colour?: string | null;
  studioWords?: StudioWords;
  /** The studio's own page: the example button and link open it (owner, 29 Dec 2026). */
  exampleUrl: string;
}): BuiltEmail {
  const { key, studio, lang, exampleUrl } = input;
  const t = copyIn(lang, input.studioWords);
  const subject = t('email_test.subject', { name: t(`email_test.name.${key}`), studio });
  const greeting = greetingFor(lang, input.recipientName?.trim());
  const line = cleanEmailText(input.words?.message?.[lang], emailSlotMax('message')) || standardEmailWords(key, studio, input.studioWords).message[lang];
  const signoff = cleanEmailText(input.words?.signoff?.[lang], emailSlotMax('signoff'));
  const note = t('email_test.note');
  const button = t('email_test.button');
  const colour = emailColour(input.colour);
  const html = shell(
    lang,
    `<p style="background:#FEF3C7;border-radius:6px;padding:8px 10px;font-size:13px">${escapeHtml(note)}</p>` +
      `<p>${escapeHtml(greeting)}</p>${emailWordsHtml(line)}` +
      `${emailButtonHtml(exampleUrl, button, colour)}` +
      `<p style="font-size:13px;color:#4B5563">${escapeHtml(t('email_test.link', { url: exampleUrl }))}</p>${signoffHtml(signoff)}`,
  );
  const text = [note, greeting, line, t('email_test.link', { url: exampleUrl }), signoff].filter(Boolean).join('\n\n') + '\n';
  return { subject, html, text };
}
