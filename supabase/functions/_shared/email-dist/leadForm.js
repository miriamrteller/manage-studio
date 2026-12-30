/* @ts-self-types="./leadForm.d.ts" */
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
import { SUPPORTED_LANGUAGES, pickText } from './i18n/languages.js';
import { copy } from './i18n/copy.js';
import { isPhoneNumber } from './signerDetails.js';
/** One piece of wording from the copy files, in every language (copy-<lang>.json). */
function wording(key) {
    return Object.fromEntries(SUPPORTED_LANGUAGES.map((code) => [code, copy(code, key)]));
}
/**
 * Which ready-made set fits the studio (audit N8, owner rule 22 Dec 2026: a skin changes
 * wording only). Classes ticked: the class questions. Projects only: the project questions
 * (kind of event, date, place, budget). Otherwise the preset decides, as before.
 */
export function leadFormKindFor(input) {
    if (input.teachesClasses)
        return 'classes';
    if (input.paymentFlow === 'project' || input.paymentFlow === 'both')
        return 'photography';
    if ((input.preset ?? 'programs') === 'programs')
        return 'classes';
    return 'general';
}
const DAYS = [
    { value: 'sun', label: { en: 'Sunday', he: 'ראשון' } },
    { value: 'mon', label: { en: 'Monday', he: 'שני' } },
    { value: 'tue', label: { en: 'Tuesday', he: 'שלישי' } },
    { value: 'wed', label: { en: 'Wednesday', he: 'רביעי' } },
    { value: 'thu', label: { en: 'Thursday', he: 'חמישי' } },
    { value: 'fri', label: { en: 'Friday', he: 'שישי' } },
];
export const PRESET_QUESTIONS = {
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
    // Easy answers are quicker than exact ones (owner, 24 Dec 2026). The studio can also offer an exact date.
    start_when: {
        key: 'start_when',
        type: 'select',
        label: wording('lead_form.start_when.label'),
        labelByKind: {
            classes: wording('lead_form.start_when.label_classes'),
            photography: wording('lead_form.start_when.label_projects'),
        },
        options: ['month', 'three_months', 'not_sure'].map((value) => ({ value, label: wording(`lead_form.start_when.${value}`) })),
    },
};
/** The ready-made question's wording for this kind of studio (before the studio's own wording). */
export function presetLabel(def, kind) {
    return def.labelByKind?.[kind] ?? def.label;
}
/** The exact-date box shown under the "when" question when the studio offers one. */
export const EXACT_DATE_SUFFIX = '_date';
export const EXACT_DATE_LABEL = wording('lead_form.start_when.exact_date');
export const PRESETS_BY_KIND = {
    classes: ['child_name', 'child_age', 'child_birth_date', 'class_interest', 'experience', 'preferred_days', 'start_when'],
    photography: ['event_type', 'event_date', 'event_location', 'budget_range', 'start_when'],
    general: ['service_interest', 'preferred_date', 'start_when'],
};
/**
 * The ready-made questions a studio can switch: its kind's set, then the extra
 * ones its skin gave it (`extra`). Questions switched on for another kind (for
 * example after a change of skin) stay hidden.
 */
export function presetKeysFor(config, kind) {
    const own = PRESETS_BY_KIND[kind];
    return [...own, ...(config.extra ?? []).filter((k) => !own.includes(k))];
}
/** Safety cap only (the stored form is size-limited); studios are advised, never stopped, past SUGGESTED_MAX_QUESTIONS. */
export const MAX_CUSTOM_QUESTIONS = 20;
/** Questions besides name, email and phone that we suggest at most (advice, never a limit). */
export const SUGGESTED_MAX_QUESTIONS = 5;
export const MAX_CUSTOM_OPTIONS = 12;
export const MAX_LABEL_LENGTH = 120;
export const MAX_TEXT_ANSWER = 1000;
const MAX_SHORT_ANSWER = 200;
export const CUSTOM_TYPES = ['short_text', 'long_text', 'select', 'multi_select', 'number', 'date'];
/** Answer types whose box can show a hint (placeholder) before anything is typed. */
export const PLACEHOLDER_TYPES = ['short_text', 'long_text', 'number'];
/** True when a question of this type can show a hint in its box. */
export function takesPlaceholder(type) {
    return PLACEHOLDER_TYPES.includes(type);
}
export const BUILTIN_FIELDS = ['name', 'phone', 'email', 'message'];
export const OPTIONAL_BUILTINS = ['phone', 'message'];
/** The form's own words a studio can change. Each falls back to OpalSwift's wording. */
export const FORM_TEXT_KEYS = [
    'title',
    'subtitle',
    'name',
    'name_placeholder',
    'email',
    'email_placeholder',
    'phone',
    'phone_placeholder',
    'message',
    'message_placeholder',
    'submit',
    'sent_title',
    'sent_message',
];
export const MAX_FORM_TEXT_LENGTH = 300;
export const EMPTY_LEAD_FORM = { presets: {}, custom: [] };
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const clean = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const ID_RE = /^[a-z0-9]{1,16}$/;
function cleanBilingual(v, max = MAX_LABEL_LENGTH) {
    if (!isObj(v))
        return null;
    const en = clean(v.en, max);
    const he = clean(v.he, max);
    if (!en && !he)
        return null;
    // One language filled is enough; the other falls back to it.
    return { en: en || he, he: he || en };
}
/**
 * Read a stored config (tenants.lead_form) safely: unknown keys, bad types,
 * questions beyond the cap and duplicate ids are dropped, never thrown.
 */
export function parseLeadFormConfig(raw) {
    if (!isObj(raw))
        return { presets: {}, custom: [] };
    const presets = {};
    if (isObj(raw.presets)) {
        for (const [key, value] of Object.entries(raw.presets)) {
            if (!(key in PRESET_QUESTIONS) || !isObj(value))
                continue;
            const enabled = value.enabled === true;
            const label = cleanBilingual(value.label);
            const placeholder = takesPlaceholder(PRESET_QUESTIONS[key].type) ? cleanBilingual(value.placeholder) : null;
            const fixed = PRESET_QUESTIONS[key].options ?? [];
            const options = {};
            if (isObj(value.options)) {
                for (const o of fixed) {
                    const wording = cleanBilingual(value.options[o.value]);
                    if (wording)
                        options[o.value] = wording;
                }
            }
            presets[key] = {
                enabled,
                required: enabled && value.required === true,
                ...(label ? { label } : {}),
                ...(Object.keys(options).length > 0 ? { options } : {}),
                ...(placeholder ? { placeholder } : {}),
                ...(key === 'start_when' && value.exactDate === true ? { exactDate: true } : {}),
            };
        }
    }
    const custom = [];
    const seen = new Set();
    if (Array.isArray(raw.custom)) {
        for (const q of raw.custom) {
            if (custom.length >= MAX_CUSTOM_QUESTIONS)
                break;
            if (!isObj(q) || typeof q.id !== 'string' || !ID_RE.test(q.id) || seen.has(q.id))
                continue;
            if (!CUSTOM_TYPES.includes(q.type))
                continue;
            const label = cleanBilingual(q.label);
            if (!label)
                continue;
            const type = q.type;
            const question = { id: q.id, type, label, required: q.required === true };
            if (type === 'select' || type === 'multi_select') {
                const options = (Array.isArray(q.options) ? q.options : [])
                    .map((o) => cleanBilingual(o))
                    .filter((o) => o !== null)
                    .slice(0, MAX_CUSTOM_OPTIONS);
                if (options.length === 0)
                    continue;
                question.options = options;
            }
            if (type === 'select' && q.trial === true)
                question.trial = true;
            if (takesPlaceholder(type)) {
                const placeholder = cleanBilingual(q.placeholder);
                if (placeholder)
                    question.placeholder = placeholder;
            }
            seen.add(q.id);
            custom.push(question);
        }
    }
    const extra = Array.isArray(raw.extra)
        ? Object.keys(PRESET_QUESTIONS).filter((k) => raw.extra.includes(k))
        : [];
    const texts = {};
    if (isObj(raw.texts)) {
        for (const key of FORM_TEXT_KEYS) {
            const wording = cleanBilingual(raw.texts[key], MAX_FORM_TEXT_LENGTH);
            if (wording)
                texts[key] = wording;
        }
    }
    const builtins = {};
    if (isObj(raw.builtins)) {
        for (const key of OPTIONAL_BUILTINS) {
            const value = raw.builtins[key];
            if (!isObj(value))
                continue;
            const enabled = value.enabled !== false;
            builtins[key] = { enabled, required: enabled && value.required === true };
        }
    }
    const order = Array.isArray(raw.order)
        ? [...new Set(raw.order.filter((k) => typeof k === 'string' && k.length > 0 && k.length <= 40))].slice(0, 60)
        : [];
    return {
        presets,
        custom,
        ...(extra.length > 0 ? { extra } : {}),
        ...(Object.keys(texts).length > 0 ? { texts } : {}),
        ...(Object.keys(builtins).length > 0 ? { builtins } : {}),
        ...(order.length > 0 ? { order } : {}),
    };
}
/**
 * How many questions the form asks besides name, email and phone (the number the editor's
 * advice counts against SUGGESTED_MAX_QUESTIONS): the message box when shown, the ready-made
 * questions switched on, and the studio's own.
 */
export function questionCount(config, kind) {
    const presets = presetKeysFor(config, kind).filter((k) => config.presets[k]?.enabled).length;
    return (builtinSetting(config, 'message').enabled ? 1 : 0) + presets + config.custom.length;
}
/**
 * A built-in field as the studio set it: phone and message are shown and not required unless
 * changed. Email always shows; it is required on its own only when the form has no phone box
 * (otherwise a phone number will do: leadContactProblem).
 */
export function builtinSetting(config, field) {
    if (field === 'name')
        return { enabled: true, required: true };
    if (field === 'email')
        return { enabled: true, required: !builtinSetting(config, 'phone').enabled };
    return config.builtins?.[field] ?? { enabled: true, required: false };
}
/**
 * How the studio can reach the person (owner, 29 Dec 2026: a phone number or an email, so people
 * who message on WhatsApp don't have to give an email). `emailNeeded`: this enquiry can only go on
 * by email (a free trial or a booking request is confirmed by email, or the form has no phone box).
 * The app and crm-lead-capture both ask this.
 */
export function leadContactProblem(values, emailNeeded = false) {
    const email = (values.email ?? '').trim();
    const phone = (values.phone ?? '').trim();
    if (email)
        return email.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? null : 'email_invalid';
    if (emailNeeded)
        return 'email_required';
    if (!phone)
        return 'contact_required';
    return isPhoneNumber(phone) ? null : 'phone_invalid';
}
/** The studio's own words for one part of the form, or null for OpalSwift's wording. */
export function formText(config, key, lang) {
    const wording = config.texts?.[key];
    if (!wording)
        return null;
    return pickText(wording, lang) || null;
}
/**
 * Every field the form shows, in the studio's order: shown built-in fields and the given
 * question keys. Keys in `order` come first in that order; anything not listed (a new
 * question, or a studio that never reordered) keeps its usual place: built-in fields first,
 * then the questions, each after the field it followed before. Phone and email always stand
 * together, where the first of them comes: one of the two is enough.
 */
export function orderedFields(config, questionKeys) {
    const shownBuiltins = BUILTIN_FIELDS.filter((f) => builtinSetting(config, f).enabled);
    const all = [...shownBuiltins, ...questionKeys];
    const present = new Set(all);
    const saved = (config.order ?? []).filter((k) => present.has(k));
    const savedSet = new Set(saved);
    const out = [...saved];
    // Put each unlisted field straight after the field before it in the usual order.
    all.forEach((key, index) => {
        if (savedSet.has(key))
            return;
        const before = all.slice(0, index).reverse().find((k) => out.includes(k));
        const at = before ? out.indexOf(before) + 1 : 0;
        out.splice(at, 0, key);
    });
    return withReachTogether(out);
}
/** The two fields that say how to reach the person. */
const REACH = ['phone', 'email'];
function withReachTogether(order) {
    const reach = order.filter((k) => REACH.includes(k));
    if (reach.length < 2)
        return order;
    return order.flatMap((k) => (k === reach[0] ? reach : k === reach[1] ? [] : [k]));
}
/**
 * The order after moving a field one place up (-1) or down (1) among the listed ones. Phone and
 * email move together, and anything else moves past both; between themselves they swap.
 */
export function moveField(order, key, delta, isListed) {
    const listed = order.filter(isListed);
    const at = listed.indexOf(key);
    if (at < 0)
        return [...order];
    const blockOf = (k) => (REACH.includes(k) ? listed.filter((l) => REACH.includes(l)) : [k]);
    let moving = blockOf(key);
    let other;
    if (moving.includes(listed[at + delta] ?? '')) {
        moving = [key];
        other = [listed[at + delta]];
    }
    else {
        const next = listed[delta < 0 ? listed.indexOf(moving[0]) - 1 : listed.indexOf(moving[moving.length - 1]) + 1];
        if (next === undefined)
            return [...order];
        other = blockOf(next);
    }
    const start = Math.min(listed.indexOf(moving[0]), listed.indexOf(other[0]));
    const moved = [...listed];
    moved.splice(start, moving.length + other.length, ...(delta < 0 ? [...moving, ...other] : [...other, ...moving]));
    // Fields that aren't listed keep their place.
    const queue = [...moved];
    return order.map((k) => (isListed(k) ? (queue.shift() ?? k) : k));
}
/**
 * Built-in fields the studio made required but were left empty (crm-lead-capture refuses
 * these with invalid_answers, like a required question). The name and how to reach the person
 * (leadContactProblem) are checked on their own, with their own messages.
 */
export function missingBuiltins(config, values) {
    return OPTIONAL_BUILTINS.filter((f) => {
        const setting = builtinSetting(config, f);
        return setting.enabled && setting.required && !(values[f] ?? '').trim();
    });
}
/** Problems that stop the studio saving its config (shown in Settings). */
export function leadFormConfigErrors(config) {
    const errors = [];
    if (config.custom.length > MAX_CUSTOM_QUESTIONS)
        errors.push('too_many_custom');
    config.custom.forEach((q, i) => {
        if (!q.label.en.trim() && !q.label.he.trim())
            errors.push(`custom_${i}_label`);
        if ((q.type === 'select' || q.type === 'multi_select') && (!q.options || q.options.length === 0)) {
            errors.push(`custom_${i}_options`);
        }
    });
    return errors;
}
// 1 Jan 2023 was a Sunday: day_of_week 0..6 maps onto 1..7 Jan 2023.
function weekdayName(day, locale) {
    return new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2023, 0, 1 + day)));
}
/**
 * The class's name in a dropdown. When two classes share a name, the day and start time are
 * added ("Primary · Monday 16:00"), so parents can tell them apart (audit C18).
 */
export function classOptionLabels(classes) {
    const count = new Map();
    for (const c of classes)
        count.set(c.name.trim(), (count.get(c.name.trim()) ?? 0) + 1);
    return classes.map((c) => {
        if ((count.get(c.name.trim()) ?? 0) < 2 || c.day_of_week == null)
            return { en: c.name, he: c.name };
        const time = c.start_time ? ` ${c.start_time.slice(0, 5)}` : '';
        return {
            en: `${c.name} · ${weekdayName(c.day_of_week, 'en-GB')}${time}`,
            he: `${c.name} · ${weekdayName(c.day_of_week, 'he-IL')}${time}`,
        };
    });
}
/** The questions shown for this studio, in order: ready-made first, then custom. */
export function formQuestions(config, kind, classes = []) {
    const out = [];
    for (const key of presetKeysFor(config, kind)) {
        const setting = config.presets[key];
        if (!setting?.enabled)
            continue;
        const def = PRESET_QUESTIONS[key];
        const options = def.fromClasses
            ? (() => {
                const labels = classOptionLabels(classes);
                return classes.map((c, i) => ({ value: c.id, label: labels[i] }));
            })()
            : (def.options ?? []).map((o) => ({ value: o.value, label: setting.options?.[o.value] ?? o.label }));
        // A class dropdown with no classes would be unanswerable: leave it out.
        if (def.fromClasses && options.length === 0)
            continue;
        out.push({
            key,
            type: def.type,
            label: setting.label ?? presetLabel(def, kind),
            required: setting.required,
            options,
            min: def.min,
            max: def.max,
            column: def.column,
            ...(setting.placeholder ? { placeholder: setting.placeholder } : {}),
        });
        // "Or pick a date" straight after the easy answers, when the studio offers it. Never required.
        if (setting.exactDate) {
            out.push({ key: `${key}${EXACT_DATE_SUFFIX}`, type: 'date', label: EXACT_DATE_LABEL, required: false, options: [] });
        }
    }
    for (const q of config.custom) {
        out.push({
            key: `c_${q.id}`,
            type: q.type,
            label: q.label,
            required: q.required,
            options: (q.options ?? []).map((o, i) => ({ value: String(i), label: o })),
            ...(q.trial ? { trial: true } : {}),
            ...(q.placeholder ? { placeholder: q.placeholder } : {}),
        });
    }
    return out;
}
/**
 * True when the answers ask for a free trial class: a trial question (among
 * the ones the form showed) answered with its first option.
 */
export function asksForTrial(questions, answers) {
    const input = isObj(answers) ? answers : {};
    return questions.some((q) => q.trial === true && q.type === 'select' && input[q.key] === '0');
}
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function validDate(value) {
    if (!DATE_RE.test(value))
        return false;
    const d = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
/**
 * Check submitted answers against the questions. Unknown keys are ignored, so
 * a stale form can't write fields the studio has switched off.
 */
export function validateLeadAnswers(questions, raw) {
    const input = isObj(raw) ? raw : {};
    const result = { ok: true, invalid: [], columns: {}, answers: {} };
    for (const q of questions) {
        const value = input[q.key];
        const empty = value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
        if (empty) {
            if (q.required)
                result.invalid.push(q.key);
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
function parseAnswer(q, value) {
    switch (q.type) {
        case 'short_text':
        case 'long_text': {
            const text = typeof value === 'string' ? value.trim() : '';
            const max = q.type === 'short_text' ? MAX_SHORT_ANSWER : MAX_TEXT_ANSWER;
            return text && text.length <= max ? { value: text } : null;
        }
        case 'number': {
            const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
            if (!Number.isFinite(n))
                return null;
            if (q.min !== undefined && n < q.min)
                return null;
            if (q.max !== undefined && n > q.max)
                return null;
            if (Math.abs(n) > 1e9)
                return null;
            return { value: n };
        }
        case 'date':
            return typeof value === 'string' && validDate(value) ? { value } : null;
        case 'select': {
            const option = q.options.find((o) => o.value === value);
            return option ? { value: option.value, display: [option.label] } : null;
        }
        case 'multi_select': {
            if (!Array.isArray(value) || value.some((v) => typeof v !== 'string'))
                return null;
            const picked = q.options.filter((o) => value.includes(o.value));
            if (picked.length !== new Set(value).size)
                return null;
            return { value: picked.map((o) => o.value), display: picked.map((o) => o.label) };
        }
    }
    return null;
}
/** Readable text of a stored answer in one language. */
export function answerText(answer, lang) {
    if (answer.display && answer.display.length > 0)
        return answer.display.map((d) => d[lang] || d.en).join(', ');
    return Array.isArray(answer.value) ? answer.value.join(', ') : String(answer.value);
}
/** Ready-made questions that say what the enquiry is about ("Type of event", "Service ..."). */
export const INTEREST_ANSWER_KEYS = ['event_type', 'service_interest', 'class_interest'];
/** OpalSwift's own sign-up leads: how far they got (signupLead.ts SIGNUP_LEAD_KEY). */
const SIGNUP_ANSWER_KEY = 'opalswift_trial';
/**
 * What a lead is interested in: what was typed in (leads.interest), else the answer to the form's
 * "what is it about" question. One place for the Leads list and the Send quote form (workflow
 * audit, 24 Dec 2026: an enquiry's "Family session" showed as "Interested in —").
 */
export function leadInterestText(lead, lang) {
    const typed = lead.interest?.trim();
    if (typed)
        return typed;
    for (const key of [SIGNUP_ANSWER_KEY, ...INTEREST_ANSWER_KEYS]) {
        const answer = lead.answers?.[key];
        if (answer) {
            const text = answerText(answer, lang).trim();
            if (text)
                return text;
        }
    }
    return null;
}
// ── Named forms (/f/<slug>, step 2d) ────────────────────────────────────────
/** Mirrors the lead_forms CHECK constraints. */
export const RESERVED_FORM_SLUGS = [
    'new', 'edit', 'admin', 'api', 'embed', 'inquire', 'f', 'form', 'forms',
    'settings', 'default', 'all', 'www', 'app', 'login', 'signup', 'null', 'undefined',
];
export const FORM_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
/** Why a slug can't be used, or null when it is fine (uniqueness is checked separately). */
export function formSlugProblem(slug) {
    if (!slug)
        return 'empty';
    if (!FORM_SLUG_RE.test(slug))
        return 'format';
    if (RESERVED_FORM_SLUGS.includes(slug))
        return 'reserved';
    return null;
}
/** A slug suggestion from a name ("Grade 2 – Sunday" → "grade-2-sunday"); Hebrew-only names give "". */
export function suggestFormSlug(name) {
    return name
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40)
        .replace(/-+$/g, '');
}
/** Open = switched on and not past its last day (the last day itself is still open). */
export function leadFormIsOpen(form, today) {
    return form.active && (!form.ends_on || form.ends_on >= today);
}
/** The questions a named form asks: its chosen keys, in the studio's order; null keys = all. */
export function questionsForForm(questions, keys) {
    if (!keys)
        return questions;
    const wanted = new Set(keys);
    // A "when" question brings its exact-date box with it.
    return questions.filter((q) => wanted.has(q.key) || (q.key.endsWith(EXACT_DATE_SUFFIX) && wanted.has(q.key.slice(0, -EXACT_DATE_SUFFIX.length))));
}
export function parseNamedForm(raw) {
    if (!isObj(raw))
        return null;
    if (raw.status === 'closed')
        return { status: 'closed' };
    if (raw.status !== 'open' || typeof raw.id !== 'string')
        return null;
    const str = (v) => (typeof v === 'string' && v.trim() ? v : null);
    return {
        status: 'open',
        id: raw.id,
        slug: str(raw.slug) ?? undefined,
        title_en: str(raw.title_en),
        title_he: str(raw.title_he),
        intro_en: str(raw.intro_en),
        intro_he: str(raw.intro_he),
        image_url: str(raw.image_url),
        question_keys: Array.isArray(raw.question_keys) ? raw.question_keys.filter((k) => typeof k === 'string') : null,
        offering_id: str(raw.offering_id),
    };
}
