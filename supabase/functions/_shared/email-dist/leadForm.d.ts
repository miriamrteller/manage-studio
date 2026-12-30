/**
 * Enquiry-form questions per studio (docs/plans/LEADS.md, step 2b).
 *
 * Two kinds of extra question on /inquire and /embed/inquire:
 *  - READY-MADE questions per kind of studio. A studio switches each on or off
 *    (and required or not). Several map to real lead columns the pipeline uses
 *    (child_name, child_birth_date, event_date, offering_id); the rest are
 *    stored in leads.answers under their key.
 *  - the studio's own questions, stored in leads.answers. No limit studios notice (owner,
 *    24 Dec 2026: fully customisable, with advice to keep it short); MAX_CUSTOM_QUESTIONS is
 *    only a safety cap.
 *
 * The built-in fields (name, email, phone, message) can be reworded and put in
 * any order with the questions; phone and message can also be hidden or made
 * required, name and email always stay. The studio must be able to reply, so a
 * phone number or an email is required (leadContactProblem).
 * The form's own words (title, line under it, hint in the message box, Send
 * button, thank-you) can be reworded too. Marketing consent wording is legal
 * text and stays fixed; source tags and Turnstile are not configurable.
 *
 * Pure and dependency-free: the web app and the crm-lead-capture Edge Function
 * (via the email-dist bundle) run the same rules.
 */
import { type Language } from './i18n/languages.js';
export interface Bilingual {
    en: string;
    he: string;
}
export type LeadFormKind = 'classes' | 'photography' | 'general';
/** What decides the ready-made set: the studio's own ticks and preset, never its skin. */
export interface LeadFormKindInput {
    /** The Classes tick (tenants.teaches_classes). */
    teachesClasses?: boolean | null;
    /** tenants.payment_flow: 'project' or 'both' = the Projects tick. */
    paymentFlow?: string | null;
    /** tenants.business_preset. */
    preset?: string | null;
}
/**
 * Which ready-made set fits the studio (audit N8, owner rule 22 Dec 2026: a skin changes
 * wording only). Classes ticked: the class questions. Projects only: the project questions
 * (kind of event, date, place, budget). Otherwise the preset decides, as before.
 */
export declare function leadFormKindFor(input: LeadFormKindInput): LeadFormKind;
export type QuestionType = 'short_text' | 'long_text' | 'select' | 'multi_select' | 'number' | 'date';
export type PresetKey = 'child_name' | 'child_age' | 'child_birth_date' | 'class_interest' | 'experience' | 'preferred_days' | 'event_type' | 'event_date' | 'event_location' | 'budget_range' | 'service_interest' | 'preferred_date' | 'start_when';
/** Lead column a ready-made answer is written to; others go to leads.answers. */
export type LeadColumn = 'child_name' | 'child_birth_date' | 'event_date' | 'offering_id';
export interface PresetDef {
    key: PresetKey;
    type: QuestionType;
    label: Bilingual;
    column?: LeadColumn;
    /** Fixed options (select / multi_select). class_interest is filled from the studio's own classes. */
    options?: Array<{
        value: string;
        label: Bilingual;
    }>;
    /** class_interest: options are the studio's public classes. */
    fromClasses?: boolean;
    min?: number;
    max?: number;
    /** Wording that fits how the studio works, when it differs by kind (e.g. "start" for classes). */
    labelByKind?: Partial<Record<LeadFormKind, Bilingual>>;
}
export declare const PRESET_QUESTIONS: Record<PresetKey, PresetDef>;
/** The ready-made question's wording for this kind of studio (before the studio's own wording). */
export declare function presetLabel(def: PresetDef, kind: LeadFormKind): Bilingual;
/** The exact-date box shown under the "when" question when the studio offers one. */
export declare const EXACT_DATE_SUFFIX = "_date";
export declare const EXACT_DATE_LABEL: Bilingual;
export declare const PRESETS_BY_KIND: Record<LeadFormKind, PresetKey[]>;
/**
 * The ready-made questions a studio can switch: its kind's set, then the extra
 * ones its skin gave it (`extra`). Questions switched on for another kind (for
 * example after a change of skin) stay hidden.
 */
export declare function presetKeysFor(config: Pick<LeadFormConfig, 'extra'>, kind: LeadFormKind): PresetKey[];
/** Safety cap only (the stored form is size-limited); studios are advised, never stopped, past SUGGESTED_MAX_QUESTIONS. */
export declare const MAX_CUSTOM_QUESTIONS = 20;
/** Questions besides name, email and phone that we suggest at most (advice, never a limit). */
export declare const SUGGESTED_MAX_QUESTIONS = 5;
export declare const MAX_CUSTOM_OPTIONS = 12;
export declare const MAX_LABEL_LENGTH = 120;
export declare const MAX_TEXT_ANSWER = 1000;
export declare const CUSTOM_TYPES: QuestionType[];
/** Answer types whose box can show a hint (placeholder) before anything is typed. */
export declare const PLACEHOLDER_TYPES: readonly QuestionType[];
/** True when a question of this type can show a hint in its box. */
export declare function takesPlaceholder(type: QuestionType): boolean;
export interface PresetSetting {
    enabled: boolean;
    required: boolean;
    /** The studio's own wording of the ready-made question (e.g. "Daughter's first name"). */
    label?: Bilingual;
    /** The studio's own wording of the fixed answers, by answer value (the values never change). */
    options?: Partial<Record<string, Bilingual>>;
    /** Hint shown in the empty box (text and number questions only). */
    placeholder?: Bilingual;
    /** The "when" question: also show a box to pick an exact date. */
    exactDate?: boolean;
}
/**
 * The built-in fields every enquiry form has, in their usual order. Name always stays, and so
 * does email; phone and email stand together (a phone number or an email is enough).
 */
export type BuiltinField = 'name' | 'email' | 'phone' | 'message';
export declare const BUILTIN_FIELDS: readonly BuiltinField[];
/** Built-in fields the studio can hide or make required. */
export type OptionalBuiltin = 'phone' | 'message';
export declare const OPTIONAL_BUILTINS: readonly OptionalBuiltin[];
export interface BuiltinSetting {
    enabled: boolean;
    required: boolean;
}
/** The form's own words a studio can change. Each falls back to OpalSwift's wording. */
export declare const FORM_TEXT_KEYS: readonly ["title", "subtitle", "name", "name_placeholder", "email", "email_placeholder", "phone", "phone_placeholder", "message", "message_placeholder", "submit", "sent_title", "sent_message"];
export type FormTextKey = (typeof FORM_TEXT_KEYS)[number];
export declare const MAX_FORM_TEXT_LENGTH = 300;
export interface CustomQuestion {
    /** Stable id; answers are stored under `c_<id>`. */
    id: string;
    type: QuestionType;
    label: Bilingual;
    required: boolean;
    /** select / multi_select only. */
    options?: Bilingual[];
    /** Hint shown in the empty box (text and number questions only). */
    placeholder?: Bilingual;
    /**
     * select only: the first answer ("Yes") asks for a free trial class. Straight
     * after sending, the person signs the studio's waiver, which books the trial.
     */
    trial?: boolean;
}
export interface LeadFormConfig {
    presets: Partial<Record<PresetKey, PresetSetting>>;
    custom: CustomQuestion[];
    /**
     * Ready-made questions this studio offers beyond its kind's set: chosen by its
     * skin when it was created (verticals.enquiry_presets). Absent for most studios.
     */
    extra?: PresetKey[];
    /** The studio's own words for the form (absent = OpalSwift's wording). */
    texts?: Partial<Record<FormTextKey, Bilingual>>;
    /** Phone and message: shown or hidden, required or not (absent = shown, not required). */
    builtins?: Partial<Record<OptionalBuiltin, BuiltinSetting>>;
    /**
     * The order of the fields: built-in names ('name', 'email', 'phone', 'message') and
     * question keys (preset keys, `c_<id>`). Fields not listed keep their usual place after them.
     */
    order?: string[];
}
export declare const EMPTY_LEAD_FORM: LeadFormConfig;
/**
 * Read a stored config (tenants.lead_form) safely: unknown keys, bad types,
 * questions beyond the cap and duplicate ids are dropped, never thrown.
 */
export declare function parseLeadFormConfig(raw: unknown): LeadFormConfig;
/**
 * How many questions the form asks besides name, email and phone (the number the editor's
 * advice counts against SUGGESTED_MAX_QUESTIONS): the message box when shown, the ready-made
 * questions switched on, and the studio's own.
 */
export declare function questionCount(config: LeadFormConfig, kind: LeadFormKind): number;
/**
 * A built-in field as the studio set it: phone and message are shown and not required unless
 * changed. Email always shows; it is required on its own only when the form has no phone box
 * (otherwise a phone number will do: leadContactProblem).
 */
export declare function builtinSetting(config: Pick<LeadFormConfig, 'builtins'>, field: BuiltinField): BuiltinSetting;
/** Why the studio couldn't answer this enquiry: what is missing or wrong in the contact details. */
export type LeadContactProblem = 'contact_required' | 'email_required' | 'email_invalid' | 'phone_invalid';
/**
 * How the studio can reach the person (owner, 29 Dec 2026: a phone number or an email, so people
 * who message on WhatsApp don't have to give an email). `emailNeeded`: this enquiry can only go on
 * by email (a free trial or a booking request is confirmed by email, or the form has no phone box).
 * The app and crm-lead-capture both ask this.
 */
export declare function leadContactProblem(values: {
    email?: string | null;
    phone?: string | null;
}, emailNeeded?: boolean): LeadContactProblem | null;
/** The studio's own words for one part of the form, or null for OpalSwift's wording. */
export declare function formText(config: Pick<LeadFormConfig, 'texts'>, key: FormTextKey, lang: Language): string | null;
/**
 * Every field the form shows, in the studio's order: shown built-in fields and the given
 * question keys. Keys in `order` come first in that order; anything not listed (a new
 * question, or a studio that never reordered) keeps its usual place: built-in fields first,
 * then the questions, each after the field it followed before. Phone and email always stand
 * together, where the first of them comes: one of the two is enough.
 */
export declare function orderedFields(config: Pick<LeadFormConfig, 'builtins' | 'order'>, questionKeys: readonly string[]): string[];
/**
 * The order after moving a field one place up (-1) or down (1) among the listed ones. Phone and
 * email move together, and anything else moves past both; between themselves they swap.
 */
export declare function moveField(order: readonly string[], key: string, delta: 1 | -1, isListed: (key: string) => boolean): string[];
/**
 * Built-in fields the studio made required but were left empty (crm-lead-capture refuses
 * these with invalid_answers, like a required question). The name and how to reach the person
 * (leadContactProblem) are checked on their own, with their own messages.
 */
export declare function missingBuiltins(config: Pick<LeadFormConfig, 'builtins'>, values: {
    phone?: string | null;
    message?: string | null;
}): OptionalBuiltin[];
/** Problems that stop the studio saving its config (shown in Settings). */
export declare function leadFormConfigErrors(config: LeadFormConfig): string[];
/** One question as the public form renders it. */
export interface FormQuestion {
    /** Answer key: a preset key, or `c_<id>` for a custom question. */
    key: string;
    type: QuestionType;
    label: Bilingual;
    required: boolean;
    options: Array<{
        value: string;
        label: Bilingual;
    }>;
    min?: number;
    max?: number;
    column?: LeadColumn;
    /** A trial question: its first answer ("0") asks for a free trial class. */
    trial?: boolean;
    /** Hint shown in the empty box. */
    placeholder?: Bilingual;
}
export interface ClassOption {
    id: string;
    name: string;
    /** 0 = Sunday. With start_time, tells apart two classes with the same name (audit C18). */
    day_of_week?: number | null;
    start_time?: string | null;
}
/**
 * The class's name in a dropdown. When two classes share a name, the day and start time are
 * added ("Primary · Monday 16:00"), so parents can tell them apart (audit C18).
 */
export declare function classOptionLabels(classes: readonly ClassOption[]): Array<{
    en: string;
    he: string;
}>;
/** The questions shown for this studio, in order: ready-made first, then custom. */
export declare function formQuestions(config: LeadFormConfig, kind: LeadFormKind, classes?: ClassOption[]): FormQuestion[];
/**
 * True when the answers ask for a free trial class: a trial question (among
 * the ones the form showed) answered with its first option.
 */
export declare function asksForTrial(questions: FormQuestion[], answers: unknown): boolean;
export type AnswerValue = string | number | string[];
export interface StoredAnswer {
    label: Bilingual;
    value: AnswerValue;
    /** Option labels for select answers, so the lead keeps them if the question changes later. */
    display?: Bilingual[];
}
export interface ValidatedAnswers {
    ok: boolean;
    /** Keys of questions that failed (missing when required, or invalid). */
    invalid: string[];
    columns: Partial<Record<LeadColumn, string>>;
    /** For leads.answers (everything except values written to columns). */
    answers: Record<string, StoredAnswer>;
}
/**
 * Check submitted answers against the questions. Unknown keys are ignored, so
 * a stale form can't write fields the studio has switched off.
 */
export declare function validateLeadAnswers(questions: FormQuestion[], raw: unknown): ValidatedAnswers;
/** Readable text of a stored answer in one language. */
export declare function answerText(answer: StoredAnswer, lang: Language): string;
/** Ready-made questions that say what the enquiry is about ("Type of event", "Service ..."). */
export declare const INTEREST_ANSWER_KEYS: readonly PresetKey[];
/**
 * What a lead is interested in: what was typed in (leads.interest), else the answer to the form's
 * "what is it about" question. One place for the Leads list and the Send quote form (workflow
 * audit, 24 Dec 2026: an enquiry's "Family session" showed as "Interested in —").
 */
export declare function leadInterestText(lead: {
    interest?: string | null;
    answers?: Record<string, StoredAnswer> | null;
}, lang: Language): string | null;
/** Mirrors the lead_forms CHECK constraints. */
export declare const RESERVED_FORM_SLUGS: readonly ["new", "edit", "admin", "api", "embed", "inquire", "f", "form", "forms", "settings", "default", "all", "www", "app", "login", "signup", "null", "undefined"];
export declare const FORM_SLUG_RE: RegExp;
/** Why a slug can't be used, or null when it is fine (uniqueness is checked separately). */
export declare function formSlugProblem(slug: string): 'empty' | 'format' | 'reserved' | null;
/** A slug suggestion from a name ("Grade 2 – Sunday" → "grade-2-sunday"); Hebrew-only names give "". */
export declare function suggestFormSlug(name: string): string;
/** Open = switched on and not past its last day (the last day itself is still open). */
export declare function leadFormIsOpen(form: {
    active: boolean;
    ends_on: string | null;
}, today: string): boolean;
/** The questions a named form asks: its chosen keys, in the studio's order; null keys = all. */
export declare function questionsForForm(questions: FormQuestion[], keys: readonly string[] | null | undefined): FormQuestion[];
/** What /f/<slug> needs (get_named_lead_form). */
export interface NamedFormPublic {
    status: 'open' | 'closed';
    id?: string;
    slug?: string;
    title_en?: string | null;
    title_he?: string | null;
    intro_en?: string | null;
    intro_he?: string | null;
    image_url?: string | null;
    question_keys?: string[] | null;
    offering_id?: string | null;
}
export declare function parseNamedForm(raw: unknown): NamedFormPublic | null;
//# sourceMappingURL=leadForm.d.ts.map