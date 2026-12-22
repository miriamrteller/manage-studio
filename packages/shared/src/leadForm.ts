/**
 * Enquiry-form questions per studio (docs/plans/LEADS.md, step 2b).
 *
 * Two kinds of extra question on /inquire and /embed/inquire:
 *  - READY-MADE questions per kind of studio. A studio switches each on or off
 *    (and required or not). Several map to real lead columns the pipeline uses
 *    (child_name, child_birth_date, event_date, offering_id); the rest are
 *    stored in leads.answers under their key.
 *  - up to MAX_CUSTOM_QUESTIONS free questions, stored in leads.answers.
 *
 * The built-in fields (name, email, phone, message, marketing consent, source
 * tags, Turnstile) are not configurable and always stay.
 *
 * Pure and dependency-free: the web app and the crm-lead-capture Edge Function
 * (via the email-dist bundle) run the same rules.
 */
import type { Language } from './i18n/languages.js';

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
export function leadFormKindFor(input: LeadFormKindInput): LeadFormKind {
  if (input.teachesClasses) return 'classes';
  if (input.paymentFlow === 'project' || input.paymentFlow === 'both') return 'photography';
  if ((input.preset ?? 'programs') === 'programs') return 'classes';
  return 'general';
}

export type QuestionType = 'short_text' | 'long_text' | 'select' | 'multi_select' | 'number' | 'date';

export type PresetKey =
  | 'child_name'
  | 'child_age'
  | 'child_birth_date'
  | 'class_interest'
  | 'experience'
  | 'preferred_days'
  | 'event_type'
  | 'event_date'
  | 'event_location'
  | 'budget_range'
  | 'service_interest'
  | 'preferred_date';

/** Lead column a ready-made answer is written to; others go to leads.answers. */
export type LeadColumn = 'child_name' | 'child_birth_date' | 'event_date' | 'offering_id';

export interface PresetDef {
  key: PresetKey;
  type: QuestionType;
  label: Bilingual;
  column?: LeadColumn;
  /** Fixed options (select / multi_select). class_interest is filled from the studio's own classes. */
  options?: Array<{ value: string; label: Bilingual }>;
  /** class_interest: options are the studio's public classes. */
  fromClasses?: boolean;
  min?: number;
  max?: number;
}

const DAYS: Array<{ value: string; label: Bilingual }> = [
  { value: 'sun', label: { en: 'Sunday', he: 'ראשון' } },
  { value: 'mon', label: { en: 'Monday', he: 'שני' } },
  { value: 'tue', label: { en: 'Tuesday', he: 'שלישי' } },
  { value: 'wed', label: { en: 'Wednesday', he: 'רביעי' } },
  { value: 'thu', label: { en: 'Thursday', he: 'חמישי' } },
  { value: 'fri', label: { en: 'Friday', he: 'שישי' } },
];

export const PRESET_QUESTIONS: Record<PresetKey, PresetDef> = {
  child_name: { key: 'child_name', type: 'short_text', column: 'child_name', label: { en: "Child's name", he: 'שם הילד/ה' } },
  child_age: { key: 'child_age', type: 'number', min: 1, max: 99, label: { en: "Child's age", he: 'גיל הילד/ה' } },
  child_birth_date: {
    key: 'child_birth_date',
    type: 'date',
    column: 'child_birth_date',
    label: { en: "Child's date of birth", he: 'תאריך הלידה של הילד/ה' },
  },
  class_interest: {
    key: 'class_interest',
    type: 'select',
    column: 'offering_id',
    fromClasses: true,
    label: { en: 'Class or level of interest', he: 'החוג או הרמה שמעניינים אתכם' },
  },
  experience: {
    key: 'experience',
    type: 'select',
    label: { en: 'Previous experience', he: 'ניסיון קודם' },
    options: [
      { value: 'none', label: { en: 'None yet', he: 'אין עדיין' } },
      { value: 'some', label: { en: 'Up to a year', he: 'עד שנה' } },
      { value: 'more', label: { en: 'More than a year', he: 'יותר משנה' } },
    ],
  },
  preferred_days: { key: 'preferred_days', type: 'multi_select', options: DAYS, label: { en: 'Preferred days', he: 'ימים מועדפים' } },
  event_type: {
    key: 'event_type',
    type: 'select',
    label: { en: 'Type of event', he: 'סוג האירוע' },
    options: [
      { value: 'wedding', label: { en: 'Wedding', he: 'חתונה' } },
      { value: 'bar_bat_mitzvah', label: { en: 'Bar or bat mitzvah', he: 'בר/בת מצווה' } },
      { value: 'family', label: { en: 'Family session', he: 'צילומי משפחה' } },
      { value: 'business', label: { en: 'Business or product', he: 'עסקי או מוצר' } },
      { value: 'other', label: { en: 'Other', he: 'אחר' } },
    ],
  },
  event_date: { key: 'event_date', type: 'date', column: 'event_date', label: { en: 'Event date', he: 'תאריך האירוע' } },
  event_location: { key: 'event_location', type: 'short_text', label: { en: 'Location', he: 'מיקום' } },
  budget_range: {
    key: 'budget_range',
    type: 'select',
    label: { en: 'Budget range', he: 'טווח תקציב' },
    options: [
      { value: 'under_2000', label: { en: 'Under ₪2,000', he: 'עד ₪2,000' } },
      { value: '2000_5000', label: { en: '₪2,000–5,000', he: '₪2,000–5,000' } },
      { value: '5000_10000', label: { en: '₪5,000–10,000', he: '₪5,000–10,000' } },
      { value: 'over_10000', label: { en: 'Over ₪10,000', he: 'מעל ₪10,000' } },
    ],
  },
  service_interest: { key: 'service_interest', type: 'short_text', label: { en: 'Service you are interested in', he: 'השירות שמעניין אתכם' } },
  preferred_date: { key: 'preferred_date', type: 'date', label: { en: 'Preferred date', he: 'תאריך מועדף' } },
};

export const PRESETS_BY_KIND: Record<LeadFormKind, PresetKey[]> = {
  classes: ['child_name', 'child_age', 'child_birth_date', 'class_interest', 'experience', 'preferred_days'],
  photography: ['event_type', 'event_date', 'event_location', 'budget_range'],
  general: ['service_interest', 'preferred_date'],
};

/**
 * The ready-made questions a studio can switch: its kind's set, then the extra
 * ones its skin gave it (`extra`). Questions switched on for another kind (for
 * example after a change of skin) stay hidden.
 */
export function presetKeysFor(config: Pick<LeadFormConfig, 'extra'>, kind: LeadFormKind): PresetKey[] {
  const own = PRESETS_BY_KIND[kind];
  return [...own, ...(config.extra ?? []).filter((k) => !own.includes(k))];
}

export const MAX_CUSTOM_QUESTIONS = 5;
export const MAX_CUSTOM_OPTIONS = 12;
export const MAX_LABEL_LENGTH = 120;
export const MAX_TEXT_ANSWER = 1000;
const MAX_SHORT_ANSWER = 200;
export const CUSTOM_TYPES: QuestionType[] = ['short_text', 'long_text', 'select', 'multi_select', 'number'];

export interface PresetSetting {
  enabled: boolean;
  required: boolean;
  /** The studio's own wording of the ready-made question (e.g. "Daughter's first name"). */
  label?: Bilingual;
}

export interface CustomQuestion {
  /** Stable id; answers are stored under `c_<id>`. */
  id: string;
  type: Exclude<QuestionType, 'date'>;
  label: Bilingual;
  required: boolean;
  /** select / multi_select only. */
  options?: Bilingual[];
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
}

export const EMPTY_LEAD_FORM: LeadFormConfig = { presets: {}, custom: [] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const clean = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const ID_RE = /^[a-z0-9]{1,16}$/;

function cleanBilingual(v: unknown): Bilingual | null {
  if (!isObj(v)) return null;
  const en = clean(v.en, MAX_LABEL_LENGTH);
  const he = clean(v.he, MAX_LABEL_LENGTH);
  if (!en && !he) return null;
  // One language filled is enough; the other falls back to it.
  return { en: en || he, he: he || en };
}

/**
 * Read a stored config (tenants.lead_form) safely: unknown keys, bad types,
 * questions beyond the cap and duplicate ids are dropped, never thrown.
 */
export function parseLeadFormConfig(raw: unknown): LeadFormConfig {
  if (!isObj(raw)) return { presets: {}, custom: [] };
  const presets: LeadFormConfig['presets'] = {};
  if (isObj(raw.presets)) {
    for (const [key, value] of Object.entries(raw.presets)) {
      if (!(key in PRESET_QUESTIONS) || !isObj(value)) continue;
      const enabled = value.enabled === true;
      const label = cleanBilingual(value.label);
      presets[key as PresetKey] = { enabled, required: enabled && value.required === true, ...(label ? { label } : {}) };
    }
  }
  const custom: CustomQuestion[] = [];
  const seen = new Set<string>();
  if (Array.isArray(raw.custom)) {
    for (const q of raw.custom) {
      if (custom.length >= MAX_CUSTOM_QUESTIONS) break;
      if (!isObj(q) || typeof q.id !== 'string' || !ID_RE.test(q.id) || seen.has(q.id)) continue;
      if (!CUSTOM_TYPES.includes(q.type as QuestionType)) continue;
      const label = cleanBilingual(q.label);
      if (!label) continue;
      const type = q.type as CustomQuestion['type'];
      const question: CustomQuestion = { id: q.id, type, label, required: q.required === true };
      if (type === 'select' || type === 'multi_select') {
        const options = (Array.isArray(q.options) ? q.options : [])
          .map(cleanBilingual)
          .filter((o): o is Bilingual => o !== null)
          .slice(0, MAX_CUSTOM_OPTIONS);
        if (options.length === 0) continue;
        question.options = options;
      }
      if (type === 'select' && q.trial === true) question.trial = true;
      seen.add(q.id);
      custom.push(question);
    }
  }
  const extra = Array.isArray(raw.extra)
    ? (Object.keys(PRESET_QUESTIONS) as PresetKey[]).filter((k) => (raw.extra as unknown[]).includes(k))
    : [];
  return extra.length > 0 ? { presets, custom, extra } : { presets, custom };
}

/** Problems that stop the studio saving its config (shown in Settings). */
export function leadFormConfigErrors(config: LeadFormConfig): string[] {
  const errors: string[] = [];
  if (config.custom.length > MAX_CUSTOM_QUESTIONS) errors.push('too_many_custom');
  config.custom.forEach((q, i) => {
    if (!q.label.en.trim() && !q.label.he.trim()) errors.push(`custom_${i}_label`);
    if ((q.type === 'select' || q.type === 'multi_select') && (!q.options || q.options.length === 0)) {
      errors.push(`custom_${i}_options`);
    }
  });
  return errors;
}

/** One question as the public form renders it. */
export interface FormQuestion {
  /** Answer key: a preset key, or `c_<id>` for a custom question. */
  key: string;
  type: QuestionType;
  label: Bilingual;
  required: boolean;
  options: Array<{ value: string; label: Bilingual }>;
  min?: number;
  max?: number;
  column?: LeadColumn;
  /** A trial question: its first answer ("0") asks for a free trial class. */
  trial?: boolean;
}

export interface ClassOption {
  id: string;
  name: string;
  /** 0 = Sunday. With start_time, tells apart two classes with the same name (audit C18). */
  day_of_week?: number | null;
  start_time?: string | null;
}

// 1 Jan 2023 was a Sunday: day_of_week 0..6 maps onto 1..7 Jan 2023.
function weekdayName(day: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2023, 0, 1 + day)));
}

/**
 * The class's name in a dropdown. When two classes share a name, the day and start time are
 * added ("Primary · Monday 16:00"), so parents can tell them apart (audit C18).
 */
export function classOptionLabels(classes: readonly ClassOption[]): Array<{ en: string; he: string }> {
  const count = new Map<string, number>();
  for (const c of classes) count.set(c.name.trim(), (count.get(c.name.trim()) ?? 0) + 1);
  return classes.map((c) => {
    if ((count.get(c.name.trim()) ?? 0) < 2 || c.day_of_week == null) return { en: c.name, he: c.name };
    const time = c.start_time ? ` ${c.start_time.slice(0, 5)}` : '';
    return {
      en: `${c.name} · ${weekdayName(c.day_of_week, 'en-GB')}${time}`,
      he: `${c.name} · ${weekdayName(c.day_of_week, 'he-IL')}${time}`,
    };
  });
}

/** The questions shown for this studio, in order: ready-made first, then custom. */
export function formQuestions(config: LeadFormConfig, kind: LeadFormKind, classes: ClassOption[] = []): FormQuestion[] {
  const out: FormQuestion[] = [];
  for (const key of presetKeysFor(config, kind)) {
    const setting = config.presets[key];
    if (!setting?.enabled) continue;
    const def = PRESET_QUESTIONS[key];
    const options = def.fromClasses
      ? (() => {
          const labels = classOptionLabels(classes);
          return classes.map((c, i) => ({ value: c.id, label: labels[i] }));
        })()
      : (def.options ?? []);
    // A class dropdown with no classes would be unanswerable: leave it out.
    if (def.fromClasses && options.length === 0) continue;
    out.push({ key, type: def.type, label: setting.label ?? def.label, required: setting.required, options, min: def.min, max: def.max, column: def.column });
  }
  for (const q of config.custom) {
    out.push({
      key: `c_${q.id}`,
      type: q.type,
      label: q.label,
      required: q.required,
      options: (q.options ?? []).map((o, i) => ({ value: String(i), label: o })),
      ...(q.trial ? { trial: true } : {}),
    });
  }
  return out;
}

/**
 * True when the answers ask for a free trial class: a trial question (among
 * the ones the form showed) answered with its first option.
 */
export function asksForTrial(questions: FormQuestion[], answers: unknown): boolean {
  const input = isObj(answers) ? answers : {};
  return questions.some((q) => q.trial === true && q.type === 'select' && input[q.key] === '0');
}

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

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/**
 * Check submitted answers against the questions. Unknown keys are ignored, so
 * a stale form can't write fields the studio has switched off.
 */
export function validateLeadAnswers(questions: FormQuestion[], raw: unknown): ValidatedAnswers {
  const input = isObj(raw) ? raw : {};
  const result: ValidatedAnswers = { ok: true, invalid: [], columns: {}, answers: {} };
  for (const q of questions) {
    const value = input[q.key];
    const empty =
      value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
    if (empty) {
      if (q.required) result.invalid.push(q.key);
      continue;
    }
    const parsed = parseAnswer(q, value);
    if (parsed === null) {
      result.invalid.push(q.key);
      continue;
    }
    if (q.column) {
      result.columns[q.column] = String(parsed.value);
      // Keep a readable copy for the lead detail (e.g. the class name).
      if (q.column === 'offering_id' && parsed.display) {
        result.answers[q.key] = { label: q.label, value: parsed.value, display: parsed.display };
      }
      continue;
    }
    result.answers[q.key] = { label: q.label, ...parsed };
  }
  result.ok = result.invalid.length === 0;
  return result;
}

function parseAnswer(q: FormQuestion, value: unknown): { value: AnswerValue; display?: Bilingual[] } | null {
  switch (q.type) {
    case 'short_text':
    case 'long_text': {
      const text = typeof value === 'string' ? value.trim() : '';
      const max = q.type === 'short_text' ? MAX_SHORT_ANSWER : MAX_TEXT_ANSWER;
      return text && text.length <= max ? { value: text } : null;
    }
    case 'number': {
      const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
      if (!Number.isFinite(n)) return null;
      if (q.min !== undefined && n < q.min) return null;
      if (q.max !== undefined && n > q.max) return null;
      if (Math.abs(n) > 1e9) return null;
      return { value: n };
    }
    case 'date':
      return typeof value === 'string' && validDate(value) ? { value } : null;
    case 'select': {
      const option = q.options.find((o) => o.value === value);
      return option ? { value: option.value, display: [option.label] } : null;
    }
    case 'multi_select': {
      if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) return null;
      const picked = q.options.filter((o) => (value as string[]).includes(o.value));
      if (picked.length !== new Set(value).size) return null;
      return { value: picked.map((o) => o.value), display: picked.map((o) => o.label) };
    }
  }
  return null;
}

/** Readable text of a stored answer in one language. */
export function answerText(answer: StoredAnswer, lang: Language): string {
  if (answer.display && answer.display.length > 0) return answer.display.map((d) => d[lang] || d.en).join(', ');
  return Array.isArray(answer.value) ? answer.value.join(', ') : String(answer.value);
}

// ── Named forms (/f/<slug>, step 2d) ────────────────────────────────────────

/** Mirrors the lead_forms CHECK constraints. */
export const RESERVED_FORM_SLUGS = [
  'new', 'edit', 'admin', 'api', 'embed', 'inquire', 'f', 'form', 'forms',
  'settings', 'default', 'all', 'www', 'app', 'login', 'signup', 'null', 'undefined',
] as const;
export const FORM_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

/** Why a slug can't be used, or null when it is fine (uniqueness is checked separately). */
export function formSlugProblem(slug: string): 'empty' | 'format' | 'reserved' | null {
  if (!slug) return 'empty';
  if (!FORM_SLUG_RE.test(slug)) return 'format';
  if ((RESERVED_FORM_SLUGS as readonly string[]).includes(slug)) return 'reserved';
  return null;
}

/** A slug suggestion from a name ("Grade 2 – Sunday" → "grade-2-sunday"); Hebrew-only names give "". */
export function suggestFormSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

/** Open = switched on and not past its last day (the last day itself is still open). */
export function leadFormIsOpen(form: { active: boolean; ends_on: string | null }, today: string): boolean {
  return form.active && (!form.ends_on || form.ends_on >= today);
}

/** The questions a named form asks: its chosen keys, in the studio's order; null keys = all. */
export function questionsForForm(questions: FormQuestion[], keys: readonly string[] | null | undefined): FormQuestion[] {
  if (!keys) return questions;
  const wanted = new Set(keys);
  return questions.filter((q) => wanted.has(q.key));
}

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

export function parseNamedForm(raw: unknown): NamedFormPublic | null {
  if (!isObj(raw)) return null;
  if (raw.status === 'closed') return { status: 'closed' };
  if (raw.status !== 'open' || typeof raw.id !== 'string') return null;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
  return {
    status: 'open',
    id: raw.id,
    slug: str(raw.slug) ?? undefined,
    title_en: str(raw.title_en),
    title_he: str(raw.title_he),
    intro_en: str(raw.intro_en),
    intro_he: str(raw.intro_he),
    image_url: str(raw.image_url),
    question_keys: Array.isArray(raw.question_keys) ? raw.question_keys.filter((k): k is string => typeof k === 'string') : null,
    offering_id: str(raw.offering_id),
  };
}
