/**
 * Bug (26 Dec 2026): on the live sign-up wizard, the reserved address "test" said "This address
 * is already taken", though no studio had it; and the wizard said "You can change everything later
 * in Settings", which isn't true for the type of business or the web address.
 * check_subdomain_available answers false for taken AND reserved names, so one message covers both.
 */
import { describe, it, expect } from 'vitest';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

describe('sign-up wizard wording is true', () => {
  it('an unavailable address never claims another studio has it', () => {
    expect(en.studio_setup.address_taken).not.toMatch(/taken/i);
    expect(he.studio_setup.address_taken).not.toMatch(/תפוסה/);
  });

  it('never promises that everything can be changed later', () => {
    expect(en.self_serve.wizard_description).not.toMatch(/change everything/i);
    expect(he.self_serve.wizard_description).not.toMatch(/לשנות הכול/);
    expect(en.self_serve.wizard_description).toMatch(/type of business/);
  });

  it('sign-up never promises that the invoicing software can be changed any time (owner, 30 Dec 2026)', () => {
    for (const [words, promise] of [
      [en, /any ?time|can change/i],
      [he, /בכל (זמן|רגע)|אפשר לשנות/],
    ] as const) {
      for (const text of [...Object.values(words.card_payments.invoicing), words.card_payments.business_number_hint]) {
        expect(text).not.toMatch(promise);
      }
    }
    // True because the database refuses it (supabase/tests/card-onboarding, "connected").
    expect(en.card_payments.invoicing.hint).toMatch(/connected, you can’t change it in Settings/);
    expect(he.card_payments.invoicing.hint).toMatch(/אי אפשר להחליף אותה בהגדרות/);
  });
});
