import { describe, expect, it } from 'vitest';
import { exampleAnswer } from './assistant';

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

  it("asks nothing about records while the studio can't ask about them", () => {
    const r = exampleAnswer('Who still owes me money?', opts({ studioData: false }));
    expect(r.lookup).toBeNull();
    expect(r.answer).not.toContain('owes');
  });

  it("opens the help guide for the studio's kind of business", () => {
    expect(exampleAnswer('How do I record a payment?', opts()).guideIds).toEqual(['class_payments']);
    expect(exampleAnswer('How do I record a payment?', opts({ vertical: 'photographer' })).guideIds).toEqual(['payments']);
    expect(exampleAnswer('איך רושמים תלמידה לחוג?', opts({ language: 'he' })).guideIds).toEqual(['enrol_student']);
    expect(exampleAnswer('איך שולחים גלריה?', opts({ language: 'he', vertical: 'photographer' })).showMe).toBe('send_gallery');
  });

  it('offers the questions it knows for anything else, and every one of them is answered', () => {
    for (const language of ['en', 'he']) {
      for (const vertical of ['dance-studio', 'photographer']) {
        const r = exampleAnswer('What is the weather tomorrow?', opts({ language, vertical }));
        expect(r.lookup).toBeNull();
        expect(r.guideIds).toEqual([]);
        const [intro, ...examples] = r.answer.split('\n');
        expect(intro).toMatch(language === 'he' ? /הדוגמה הזו מכירה רק כמה שאלות/ : /^This example only knows a few questions\. Try one of these:/);
        expect(examples.length).toBeGreaterThanOrEqual(5);
        for (const e of examples) {
          // The app swaps a recognised name for "[person N]" before asking.
          const q = e.replace(/^• /, '').replace('Shira Cohen', '[person 1]').replace('Yael Cohen', '[person 2]');
          const a = exampleAnswer(q, opts({ language, vertical }));
          expect(a.lookup ?? (a.guideIds.length ? a.guideIds : null), q).not.toBeNull();
        }
      }
    }
  });
});
