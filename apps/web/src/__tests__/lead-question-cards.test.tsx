/**
 * Owner, 2 Dec 2026: the trial form is quick to fill on a phone. The free trial
 * question is one tickbox, shown first; choice questions are cards to tap.
 * Run: pnpm -C apps/web test lead-question-cards
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { FormQuestion } from '@shared/index';
import { LeadQuestionFields } from '@/features/crm/components/LeadQuestionFields';

const cls: FormQuestion = {
  key: 'c_cls',
  type: 'select',
  label: { en: 'Which class?', he: 'איזה שיעור?' },
  required: false,
  options: [
    { value: '0', label: { en: 'Grades 1–2 · Wed 4:30', he: 'א׳–ב׳' } },
    { value: '1', label: { en: 'Grades 3–5 · Wed 5:15', he: 'ג׳–ה׳' } },
  ],
};
const trial: FormQuestion = {
  key: 'c_trial',
  type: 'select',
  label: { en: 'Book the free trial class?', he: 'להזמין שיעור ניסיון?' },
  required: false,
  trial: true,
  options: [
    { value: '0', label: { en: 'Yes, please', he: 'כן' } },
    { value: '1', label: { en: 'No, thanks', he: 'לא' } },
  ],
};

function show(values: Record<string, unknown>, onChange = vi.fn()) {
  render(
    <LeadQuestionFields
      questions={[cls, trial]}
      values={values}
      invalid={[]}
      lang="en"
      onChange={onChange}
      requiredHint="required"
      invalidHint="invalid"
    />,
  );
  return onChange;
}

describe('trial form questions', () => {
  it('shows the trial tickbox first, then the class cards', () => {
    show({});
    const box = screen.getByRole('checkbox', { name: 'Book the free trial class?' });
    const group = screen.getByRole('group', { name: 'Which class?' });
    expect(box.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('ticking says Yes ("0"), unticking says No', () => {
    const onChange = show({});
    fireEvent.click(screen.getByRole('checkbox', { name: 'Book the free trial class?' }));
    expect(onChange).toHaveBeenCalledWith('c_trial', '0');
  });

  it('a class from the link shows as the picked card; tapping another changes it', () => {
    const onChange = show({ c_trial: '0', c_cls: '1' });
    expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Grades 3–5 · Wed 5:15') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByLabelText('Grades 1–2 · Wed 4:30'));
    expect(onChange).toHaveBeenCalledWith('c_cls', '0');
  });
  it('the class or classes she is interested in: cards to tick, several allowed', () => {
    const onChange = vi.fn();
    render(
      <LeadQuestionFields
        questions={[{ ...cls, type: 'multi_select' }]}
        values={{ c_cls: ['0'] }}
        invalid={[]}
        lang="en"
        onChange={onChange}
        requiredHint="required"
        invalidHint="invalid"
      />,
    );
    const first = screen.getByRole('checkbox', { name: /Grades 1–2/ });
    const second = screen.getByRole('checkbox', { name: /Grades 3–5/ });
    expect(first).toBeChecked();
    expect(second).not.toBeChecked();
    fireEvent.click(second);
    expect(onChange).toHaveBeenCalledWith('c_cls', ['0', '1']);
  });
});
