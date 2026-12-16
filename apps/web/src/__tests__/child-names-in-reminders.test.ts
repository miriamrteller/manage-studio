/** Owner, 16 Dec 2026: every reminder names the child or children involved. */
import { describe, expect, it } from 'vitest';
import {
  buildEnrolmentUnpaidEmailCopy,
  buildRenewalDunningEmailCopy,
  classForChild,
} from '../../../../supabase/functions/_shared/collections/build-dunning-email-context.ts';
import { formQuestions, parseLeadFormConfig } from '@shared/index';

describe('payment reminders name the child', () => {
  it('classForChild', () => {
    expect(classForChild('Kita 3-5', 'Noa Levi', 'en')).toBe("Noa's Kita 3-5");
    expect(classForChild('Kita 3-5', 'נועה', 'he')).toBe('Kita 3-5 של נועה');
    expect(classForChild('Kita 3-5', null, 'en')).toBe('Kita 3-5');
  });
  it('unpaid enrolment', () => {
    const copy = buildEnrolmentUnpaidEmailCopy({
      language: 'en', className: 'Kita 3-5', studentName: 'Noa Levi', childName: 'Noa Levi', attemptCount: 1, dueDate: '1 Jan',
      offline: { cancelAfterDays: 7 },
    });
    expect(copy.subject).toBe("Complete enrollment — Noa's Kita 3-5");
    expect(copy.intro).toContain("Payment for Noa's Kita 3-5 is still outstanding");
  });
  it("the parent's own place stays as it was", () => {
    const copy = buildRenewalDunningEmailCopy({
      language: 'en', className: 'Women', studentName: 'Dana', attemptCount: 1, nextActionAt: null,
    });
    expect(copy.subject).toBe('Payment failed — Women');
  });
});

describe("a studio's own wording of a ready-made question", () => {
  it('is kept and shown on the form', () => {
    const config = parseLeadFormConfig({
      presets: { child_name: { enabled: true, required: false, label: { en: "Daughter's first name", he: 'השם הפרטי של הבת' } } },
      custom: [],
    });
    expect(config.presets.child_name?.label?.en).toBe("Daughter's first name");
    const q = formQuestions(config, 'classes').find((x) => x.key === 'child_name');
    expect(q?.label.he).toBe('השם הפרטי של הבת');
    expect(q?.column).toBe('child_name');
  });
  it('falls back to the standard wording', () => {
    const config = parseLeadFormConfig({ presets: { child_name: { enabled: true } }, custom: [] });
    expect(formQuestions(config, 'classes').find((x) => x.key === 'child_name')?.label.en).toBe("Child's name");
  });
});
