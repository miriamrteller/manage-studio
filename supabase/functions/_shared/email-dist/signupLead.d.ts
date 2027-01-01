import type { Bilingual, StoredAnswer } from './leadForm.js';
import { type Language } from './i18n/languages.js';
/**
 * The email box beside "Try it free" (owner, 29 Dec 2026). Someone who leaves an email on
 * opalswift.com, or asks for the sign-up link, is one lead in HQ's Leads, and the lead says how
 * far they got. The words are signup_lead.* in i18n/copy-<language>.json; the website's own copy
 * of the tick (apps/marketing/public/start-box.js) is held equal by a test.
 */
/** How far they got, in order. A lead only ever moves forward. */
export declare const SIGNUP_LEAD_STEPS: readonly ["email", "link", "studio"];
export type SignupLeadStep = (typeof SIGNUP_LEAD_STEPS)[number];
/** leads.answers key that holds it. */
export declare const SIGNUP_LEAD_KEY = "opalswift_trial";
/** `trialEndsOn`: the last free day in words, per language ("studio" only). */
export declare function signupLeadAnswer(step: SignupLeadStep, trialEndsOn?: Bilingual): StoredAnswer;
type Answers = Record<string, unknown> | null | undefined;
export declare function signupLeadStep(answers: Answers): SignupLeadStep | null;
/** True when `step` is further than what the lead already says. */
export declare function signupLeadMovesOn(answers: Answers, step: SignupLeadStep): boolean;
/**
 * The tick under the box: unticked, optional, and never needed for the free trial
 * (Communications Law §30A; docs/legal/08-marketing-consent.md). The exact words and this
 * version are kept with each yes. Change the version whenever the words change.
 */
export declare const NEWS_CONSENT_VERSION = "opalswift-news-2026-12-29";
export declare const NEWS_CONSENT_WORDING: Bilingual;
/**
 * The founders page (opalswift.com/founders, owner, 1 Jan 2027): the email is saved as soon as it
 * is typed, and again with the name and phone once they agree to the privacy policy and press the
 * button. Kept beside the free-trial step, which only starts when they ask for the sign-up link.
 */
export declare const FOUNDER_LEAD_KEY = "opalswift_founder";
export declare const FOUNDER_NEWS_CONSENT_VERSION = "opalswift-founder-news-2027-01-01";
export declare const FOUNDER_NEWS_CONSENT_WORDING: Bilingual;
export declare function founderLeadAnswer(finished: boolean): StoredAnswer;
/** How far a lead got on the founders page, or null when it never was there. */
export declare function founderLeadStep(answers: Answers): 'typed' | 'finished' | null;
/** ?news=<language> on the sign-up link: they ticked it, in that language's words. */
export declare const NEWS_CONSENT_PARAM = "news";
/** The language of the ticked words in a link's address, or null when there was no tick. */
export declare function newsConsentInUrl(url: string | null | undefined): Language | null;
/**
 * The website pages a sign-up or an enquiry comes from. Each has its name for the Leads list in
 * signup_lead.page.<page>. Stored as leads.campaign "site:<page>", like any other campaign tag.
 */
export declare const SIGNUP_PAGES: readonly string[];
/** leads.campaign for a website page; a page we don't know is left out, never guessed. */
export declare function siteCampaign(page: string | null | undefined): string | null;
/** A campaign tag as people read it: a website page by its name, anything else as typed. */
export declare function campaignText(campaign: string, lang: Language): string;
export {};
//# sourceMappingURL=signupLead.d.ts.map