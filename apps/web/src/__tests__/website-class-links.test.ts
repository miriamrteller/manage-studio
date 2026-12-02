import { describe, expect, it, vi } from 'vitest';

vi.mock('@/features/enrolment/components', () => ({ EnrolmentStepper: () => null }));

import { enrolIntentFromLink } from '@/pages/EnrolPage';
import { answersFromLink } from '@/features/crm/components/InquiryForm';

const CLASS = '11111111-2222-3333-4444-555555555555';
const TERM = '331b0706-e502-4af4-80f1-d62a392c492f';

describe('enrol link for one class (/enrol?class=&term=)', () => {
  it('chooses the class and term from the link', () => {
    expect(enrolIntentFromLink(new URLSearchParams(`class=${CLASS}&term=${TERM}`))).toEqual({
      classId: CLASS,
      seasonId: TERM,
      from: '/enrol',
    });
  });
  it('ignores a link without both ids, or with ids that are not ids', () => {
    expect(enrolIntentFromLink(new URLSearchParams(`class=${CLASS}`))).toBeNull();
    expect(enrolIntentFromLink(new URLSearchParams(`class=abc&term=${TERM}`))).toBeNull();
    expect(enrolIntentFromLink(new URLSearchParams(''))).toBeNull();
  });
});

describe('form answers from the link (/f/trial?c_cls=2)', () => {
  const questions = [
    { key: 'c_cls', type: 'select', options: [{ value: '0' }, { value: '1' }, { value: '2' }] },
    { key: 'c_trial', type: 'select', options: [{ value: '0' }, { value: '1' }] },
    { key: 'c_date', type: 'short_text', options: [] },
  ];
  it('picks real answers of select questions on the form', () => {
    expect(answersFromLink(questions, new URLSearchParams('c_cls=2&c_trial=0'))).toEqual({ c_cls: '2', c_trial: '0' });
  });
  it('ignores unknown answers, other questions and text questions', () => {
    expect(answersFromLink(questions, new URLSearchParams('c_cls=9&c_other=1&c_date=x'))).toEqual({});
  });
  it('picks one or several classes for a question that takes several (?c_cls=1 or ?c_cls=0,2)', () => {
    const multi = [{ key: 'c_cls', type: 'multi_select', options: [{ value: '0' }, { value: '1' }, { value: '2' }] }];
    expect(answersFromLink(multi, new URLSearchParams('c_cls=1'))).toEqual({ c_cls: ['1'] });
    expect(answersFromLink(multi, new URLSearchParams('c_cls=0,2,9,2'))).toEqual({ c_cls: ['0', '2'] });
    expect(answersFromLink(multi, new URLSearchParams('c_cls=9'))).toEqual({});
  });
});
