import { describe, expect, it } from 'vitest';
import { exampleAnswer } from './assistant';
import { buildSeed as photographerSeed } from './seed';
import { buildSeed as balletSeed } from './ballet/seed';
import { buildSeed as appointmentsSeed } from './appointments/seed';
import { buildSeed as therapistSeed } from './therapist/seed';
import { buildSeed as trainerSeed } from './trainer/seed';

/** Every example studio on the website, with its kind of business from its own data. */
const EXAMPLE_STUDIOS = [
  ['photographer', photographerSeed],
  ['dance', balletSeed],
  ['appointments', appointmentsSeed],
  ['therapist', therapistSeed],
  ['trainer', trainerSeed],
].map(([name, seed]) => [name as string, String((seed as () => Record<string, Array<Record<string, unknown>>>)().tenants[0].skin)] as const);

const opts = (over: Partial<Parameters<typeof exampleAnswer>[1]> = {}) => ({
  studioData: true,
  language: 'en',
  vertical: 'dance-studio',
  clients: { paid: 'Shira Cohen', contact: 'Yael Cohen' },
  summary: (id: string) => `summary of ${id}`,
  ...over,
});

describe('Ask OpalSwift example answers (no AI)', () => {
  it('turns record questions into the lookups the live version runs', () => {
    expect(exampleAnswer('Who still owes me money?', opts()).lookup).toEqual({ kind: 'who_owes', person: null, period: 'this_month' });
    expect(exampleAnswer('How much came in last month?', opts()).lookup).toEqual({ kind: 'income', person: null, period: 'last_month' });
    expect(exampleAnswer('Has [person 1] paid?', opts()).lookup).toEqual({ kind: 'person_money', person: 1, period: 'this_month' });
    expect(exampleAnswer("What is [person 2]'s phone number?", opts()).lookup?.kind).toBe('contact');
    expect(exampleAnswer('מי עדיין חייב לי כסף?', opts({ language: 'he' })).lookup?.kind).toBe('who_owes');
    expect(exampleAnswer('כמה כסף נכנס בחודש שעבר?', opts({ language: 'he' })).lookup).toMatchObject({ kind: 'income', period: 'last_month' });
    expect(exampleAnswer('מה מצב התשלומים של [person 1]?', opts({ language: 'he' })).lookup?.kind).toBe('person_money');
  });

  it("asks about one client only once the app swaps names, but always answers who owes and money in", () => {
    expect(exampleAnswer('Has [person 1] paid?', opts({ studioData: false })).lookup).toBeNull();
    expect(exampleAnswer('Who still owes me money?', opts({ studioData: false })).lookup?.kind).toBe('who_owes');
    expect(exampleAnswer('How much came in this month?', opts({ studioData: false })).lookup?.kind).toBe('income');
  });

  it("opens the help guide for the studio's kind of business", () => {
    expect(exampleAnswer('How do I record a payment?', opts()).guideIds).toEqual(['class_payments']);
    expect(exampleAnswer('How do I record a payment?', opts({ vertical: 'photographer' })).guideIds).toEqual(['payments']);
    expect(exampleAnswer('איך רושמים תלמידה לחוג?', opts({ language: 'he' })).guideIds).toEqual(['enrol_student']);
    expect(exampleAnswer('איך שולחים גלריה?', opts({ language: 'he', vertical: 'photographer' })).showMe).toBe('send_gallery');
  });

  // Bug (27 Dec 2026): the beauty example said "Try one of these:" with nothing under it. It has no
  // help guides and, before 1 Jan, no questions about records, and the test only covered the
  // dance and photographer studios. Now every example studio is checked, from its own seed.
  it.each(EXAMPLE_STUDIOS)('%s: anything else lists questions to press, and every one is answered', (_name, vertical) => {
    for (const language of ['en', 'he']) {
      for (const studioData of [true, false]) {
        const r = exampleAnswer('What is the weather tomorrow?', opts({ language, vertical, studioData }));
        expect(r.lookup).toBeNull();
        expect(r.answer).toMatch(language === 'he' ? /הדוגמה הזו מכירה רק כמה שאלות/ : /^This example only knows a few questions\. Try one of these:$/);
        expect(r.suggestions?.length ?? 0, `${vertical} ${language} studioData=${studioData}`).toBeGreaterThanOrEqual(2);
        for (const s of r.suggestions ?? []) {
          // The app swaps a recognised name for "[person N]" before asking.
          const q = studioData ? s.replace('Shira Cohen', '[person 1]').replace('Yael Cohen', '[person 2]') : s;
          const a = exampleAnswer(q, opts({ language, vertical, studioData }));
          expect(a.lookup ?? (a.guideIds.length ? a.guideIds : null), q).not.toBeNull();
        }
      }
    }
  });
});
