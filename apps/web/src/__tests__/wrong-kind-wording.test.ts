/**
 * Bug: "the whole notification section has cross business references" (owner, 24 Dec 2026), and
 * the same mistake found elsewhere: Leads, client discounts, Email clients, payments, waivers,
 * person search, client preferences and Home said "class", "enrolment" or "family" to studios
 * without classes. Each such text now has a _general wording, chosen with useWorkModes().
 *
 * This checks every _general wording: it exists in English and Hebrew next to the class wording
 * it stands in for, says nothing about classes, families or quotes, and is really used by a screen
 * (so a studio without classes gets it).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

const CLASS_WORDS = {
  en: /\b(class|classes|levels?|enrol\w*|pupils?|famil\w*|parents?|quotes?)\b/i,
  he: /שיעור|הרשמה|נרשמ|חוג|משפח|הורה|הורים|הצע(ת|ות) מחיר/,
};
const PLURAL = /_(zero|one|two|few|many|other)$/;

function flatten(obj: unknown, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') flatten(v, key, out);
    else if (typeof v === 'string') out[key] = v;
  }
  return out;
}

function sourceText(dir: string): string {
  let all = '';
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (name === '__tests__' || name === 'i18n') continue;
    if (statSync(path).isDirectory()) all += sourceText(path);
    else if (/\.tsx?$/.test(name)) all += readFileSync(path, 'utf8');
  }
  return all;
}

const EN = flatten(en);
const HE = flatten(he);
// The texts fixed for this bug. A new one goes here too.
const FIXED = [
  'auto_emails.kind_service_short',
  'client_actions.discount.hint',
  'client_actions.discount.hint_now',
  'client_actions.discount.now_label',
  'client_actions.discount.now_done',
  'client_actions.discount.now_failed',
  'client_actions.email.leads_left_out',
  'client_actions.email.purpose_service',
  'email_texts.hint_form_reminder',
  'finance.record_payment.amount_hint',
  'finance.record_payment.confirm_success',
  'finance.charge_type.initial',
  'finance.payments.col_class',
  'finance.payments.col_engagement',
  'pages.admin.needs_you.nothing',
  'pages.crm.leads.description',
  'pages.crm.leads.interest_placeholder',
  'pages.crm.leads.stage_won',
  'pages.crm.named_forms.intro',
  'pages.crm.named_forms.offering',
  'pages.crm.tabs.forms_hint',
  'pages.crm.get_leads.howto_sms',
  'pages.portal.preferences.notify_offering_cancellation',
  'pages.waivers.activate_confirm',
  'pages.waivers.v1_limit_note',
  'payment_choice.takbull_monthly_note',
  'payment_choice.ypay_monthly_note',
  'person_search.placeholder',
  'settings.offline_payments.instructions_hint',
];
const GENERAL = Object.keys(EN).filter((k) => FIXED.some((f) => k === `${f}_general` || k.startsWith(`${f}_general_`)));
const base = (key: string) => key.replace(PLURAL, '').replace(/_general$/, '');

describe('wording for studios without classes (wrong-kind wording bug)', () => {
  const source = sourceText(resolve(__dirname, '..'));

  it('finds the wordings', () => {
    for (const f of FIXED) expect(GENERAL.some((k) => base(k) === f), `${f}_general is missing`).toBe(true);
  });

  it.each(GENERAL)('%s says nothing about classes, in English and Hebrew', (key) => {
    expect(EN[key]).not.toMatch(CLASS_WORDS.en);
    expect(HE[key], `${key} is missing in he.json`).toBeTruthy();
    expect(HE[key]).not.toMatch(CLASS_WORDS.he);
  });

  it.each(GENERAL)('%s stands next to the class wording it replaces', (key) => {
    const original = key.replace('_general', '');
    expect(EN[original] ?? EN[`${base(key)}_one`] ?? EN[base(key)], `no ${original} in en.json`).toBeTruthy();
  });

  it.each(GENERAL)('%s is used by a screen', (key) => {
    expect(source.includes(`'${base(key)}_general'`), `nothing in apps/web/src uses '${base(key)}_general'`).toBe(true);
  });
});
