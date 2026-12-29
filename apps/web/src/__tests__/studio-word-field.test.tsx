// @vitest-environment jsdom
/**
 * "What do you call your projects?" in the set-up and in Settings > How you work: the same list,
 * a preview in the word's own grammar, and a typed word that is never lost without a word about it.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { StudioWordField } from '@/features/settings/components/StudioWordField';
import i18n, { loadLanguages } from '@/i18n/i18n';
import { WORD_IDS, type WordChoice } from '@shared/config/studio-words';

vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }));

const onChange = vi.fn<(choice: WordChoice) => void>();
const show = (props: Partial<Parameters<typeof StudioWordField>[0]> = {}) =>
  render(<StudioWordField kind="project" value={undefined} skin="generic" onChange={onChange} {...props} />);
const options = () => within(screen.getByRole('combobox')).getAllByRole('option').map((o) => o.textContent);

beforeAll(() => loadLanguages(['en', 'he']));
beforeEach(async () => {
  onChange.mockReset();
  await i18n.changeLanguage('en');
});

describe('the dropdown', () => {
  it('offers every word on the list, then your own; starts on the field\'s word and saves nothing by itself', () => {
    show();
    expect(options()).toHaveLength(WORD_IDS.length + 1);
    expect(options().slice(0, 4)).toEqual(['Projects', 'Shoots', 'Jobs', 'Appointments']);
    expect(screen.getByRole('combobox')).toHaveValue('projects');
    expect(onChange).not.toHaveBeenCalled();
  });
  it('a photographer starts on Shoots', () => {
    show({ skin: 'photographer' });
    expect(screen.getByRole('combobox')).toHaveValue('shoots');
  });
  it('leaves out the word the other way of working uses', () => {
    show({ taken: 'appointments' });
    expect(options()).not.toContain('Appointments');
  });
  it('picking a word gives it back', () => {
    show();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'jobs' } });
    expect(onChange).toHaveBeenCalledWith({ word: 'jobs' });
  });
});

describe('the preview', () => {
  it('says what the menu, the button and the clients read', () => {
    const { container } = show({ value: { word: 'events' } });
    expect(container).toHaveTextContent('Your menu says Events and the button says New event. In Hebrew: אירועים. Your clients read "Your event".');
  });
  it('office words: clients read a booking', () => {
    const { container } = show({ value: { word: 'jobs' } });
    expect(container).toHaveTextContent('Your clients read "Your booking".');
  });
  it('in Hebrew the words agree', async () => {
    await i18n.changeLanguage('he');
    const { container } = show({ value: { word: 'jobs' } });
    expect(container).toHaveTextContent('בתפריט יופיע "עבודות" ובכפתור "עבודה חדשה"');
  });
  it('appointments', () => {
    const { container } = show({ kind: 'appointment', value: { word: 'treatments' } });
    expect(container).toHaveTextContent('Clients press "Book a treatment" and read "Your treatment". In Hebrew: טיפולים.');
  });
});

describe('an own word', () => {
  const type = (name: string, value: string) => fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
  const own = { en: { one: 'gig', many: 'gigs' }, he: { one: 'הופעה', many: 'הופעות', gender: 'f' as const } };

  it('fills in the other forms, asks for the rest, and is given once it is whole', () => {
    show();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'own' } });
    type('English, one', 'gig');
    expect(screen.getByRole('textbox', { name: 'English, many' })).toHaveValue('gigs');
    expect(screen.getByRole('status')).toHaveTextContent('Fill in all four to use your own word.');
    expect(onChange).not.toHaveBeenCalled();
    type('עברית, one', 'הופעה');
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByRole('radio', { name: 'הופעה חדשה' })).toBeChecked();
    expect(onChange).toHaveBeenLastCalledWith({ own });
    fireEvent.click(screen.getByRole('radio', { name: 'הופעה חדש' }));
    expect(onChange).toHaveBeenLastCalledWith({ own: { ...own, he: { ...own.he, gender: 'm' } } });
  });

  it('in Settings it is saved with its own button, so typing is never cut short', () => {
    show({ saveOwn: true });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'own' } });
    expect(screen.getByRole('button', { name: 'Save this word' })).toBeDisabled();
    type('English, one', 'gig');
    type('עברית, one', 'הופעה');
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save this word' }));
    expect(onChange).toHaveBeenCalledWith({ own });
  });

  it('a saved own word shows again, with nothing left to save', () => {
    show({ saveOwn: true, value: { own } });
    expect(screen.getByRole('combobox')).toHaveValue('own');
    expect(screen.getByRole('textbox', { name: 'English, many' })).toHaveValue('gigs');
    expect(screen.queryByRole('button', { name: 'Save this word' })).toBeNull();
  });

  it('shows the choice it is given back (Undo), without losing the place in the list', () => {
    const { rerender } = show({ saveOwn: true, value: { own } });
    const list = screen.getByRole('combobox');
    list.focus();
    rerender(<StudioWordField kind="project" value={{ word: 'jobs' }} skin="generic" onChange={onChange} saveOwn />);
    expect(screen.getByRole('combobox')).toBe(list);
    expect(list).toHaveFocus();
    expect(list).toHaveValue('jobs');
    expect(screen.queryByRole('textbox')).toBeNull();
    rerender(<StudioWordField kind="project" value={{ own }} skin="generic" onChange={onChange} saveOwn />);
    expect(list).toHaveValue('own');
    expect(screen.getByRole('textbox', { name: 'English, one' })).toHaveValue('gig');
  });
});
