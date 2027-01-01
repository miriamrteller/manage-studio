import type { Bilingual, StoredAnswer } from './leadForm.js';
import { copy } from './i18n/copy.js';
import { parseLanguage, SUPPORTED_LANGUAGES, type Language } from './i18n/languages.js';

/**
 * The email box beside "Try it free" (owner, 29 Dec 2026). Someone who leaves an email on
 * opalswift.com, or asks for the sign-up link, is one lead in HQ's Leads, and the lead says how
 * far they got. The words are signup_lead.* in i18n/copy-<language>.json; the website's own copy
 * of the tick (apps/marketing/public/start-box.js) is held equal by a test.
 */

/** How far they got, in order. A lead only ever moves forward. */
export const SIGNUP_LEAD_STEPS = ['email', 'link', 'studio'] as const;
export type SignupLeadStep = (typeof SIGNUP_LEAD_STEPS)[number];

/** leads.answers key that holds it. */
export const SIGNUP_LEAD_KEY = 'opalswift_trial';

/** The words in every language (signup_lead.* in i18n/copy-<language>.json). */
function words(key: string, vars?: (language: Language) => Record<string, string>): Bilingual {
  return Object.fromEntries(
    SUPPORTED_LANGUAGES.map((code) => [code, copy(code, `signup_lead.${key}`, vars?.(code))]),
  ) as unknown as Bilingual;
}

/** `trialEndsOn`: the last free day in words, per language ("studio" only). */
export function signupLeadAnswer(step: SignupLeadStep, trialEndsOn?: Bilingual): StoredAnswer {
  return {
    label: { en: 'OpalSwift', he: 'OpalSwift' },
    value: step,
    display: [words(`step.${step}`, (language) => ({ day: trialEndsOn?.[language] ?? '' }))],
  };
}

type Answers = Record<string, unknown> | null | undefined;

export function signupLeadStep(answers: Answers): SignupLeadStep | null {
  const value = (answers?.[SIGNUP_LEAD_KEY] as { value?: unknown } | undefined)?.value;
  return (SIGNUP_LEAD_STEPS as readonly unknown[]).includes(value) ? (value as SignupLeadStep) : null;
}

/** True when `step` is further than what the lead already says. */
export function signupLeadMovesOn(answers: Answers, step: SignupLeadStep): boolean {
  const now = signupLeadStep(answers);
  return now === null || SIGNUP_LEAD_STEPS.indexOf(step) > SIGNUP_LEAD_STEPS.indexOf(now);
}

/**
 * The tick under the box: unticked, optional, and never needed for the free trial
 * (Communications Law §30A; docs/legal/08-marketing-consent.md). The exact words and this
 * version are kept with each yes. Change the version whenever the words change.
 */
export const NEWS_CONSENT_VERSION = 'opalswift-news-2026-12-29';
export const NEWS_CONSENT_WORDING: Bilingual = words('news_consent');

/**
 * The founders page (opalswift.com/founders, owner, 1 Jan 2027): the email is saved as soon as it
 * is typed, and again with the name and phone once they agree to the privacy policy and press the
 * button. Kept beside the free-trial step, which only starts when they ask for the sign-up link.
 */
export const FOUNDER_LEAD_KEY = 'opalswift_founder';
export const FOUNDER_NEWS_CONSENT_VERSION = 'opalswift-founder-news-2027-01-01';
export const FOUNDER_NEWS_CONSENT_WORDING: Bilingual = words('founder.news_consent');

export function founderLeadAnswer(finished: boolean): StoredAnswer {
  const value = finished ? 'finished' : 'typed';
  return { label: words('founder.label'), value, display: [words(`founder.${value}`)] };
}

/** How far a lead got on the founders page, or null when it never was there. */
export function founderLeadStep(answers: Answers): 'typed' | 'finished' | null {
  const value = (answers?.[FOUNDER_LEAD_KEY] as { value?: unknown } | undefined)?.value;
  return value === 'typed' || value === 'finished' ? value : null;
}

/** ?news=<language> on the sign-up link: they ticked it, in that language's words. */
export const NEWS_CONSENT_PARAM = 'news';

/** The language of the ticked words in a link's address, or null when there was no tick. */
export function newsConsentInUrl(url: string | null | undefined): Language | null {
  try {
    return parseLanguage(new URL(String(url ?? '')).searchParams.get(NEWS_CONSENT_PARAM));
  } catch {
    return null;
  }
}

/**
 * The website pages a sign-up or an enquiry comes from. Each has its name for the Leads list in
 * signup_lead.page.<page>. Stored as leads.campaign "site:<page>", like any other campaign tag.
 */
export const SIGNUP_PAGES: readonly string[] = [
  'home', 'adviser', 'art-class', 'beautician', 'classes',
  'dance-teacher', 'designer', 'driving-instructor', 'event-planner', 'interior',
  'music-teacher', 'personal-trainer', 'photographer', 'private-tutor', 'swim-coach',
  'therapist', 'trades', 'translator', 'workshops', 'signup',
  'contact', 'founders',
];

const SITE_PREFIX = 'site:';

/** leads.campaign for a website page; a page we don't know is left out, never guessed. */
export function siteCampaign(page: string | null | undefined): string | null {
  const key = String(page ?? '').trim().toLowerCase();
  return SIGNUP_PAGES.includes(key) ? `${SITE_PREFIX}${key}` : null;
}

/** A campaign tag as people read it: a website page by its name, anything else as typed. */
export function campaignText(campaign: string, lang: Language): string {
  const page = campaign.startsWith(SITE_PREFIX) ? campaign.slice(SITE_PREFIX.length) : '';
  return SIGNUP_PAGES.includes(page) ? copy(lang, `signup_lead.page.${page}`) : campaign;
}
