/**
 * Move students to another class (owner, 15 Dec 2026): tick students (or the
 * whole class) on Students, pick the new class, Move. Money stays as agreed;
 * a full class or ages that don't fit only show a note. The parents' email is
 * English then Hebrew.
 * Run: pnpm -C apps/web test move-students
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const invoke = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o && 'count' in o ? `${k}:${o.count}` : k),
    i18n: { language: 'en' },
  }),
}));
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke }, from } }));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', name: 'Bella Ballet', currency: 'ILS' }) }));

const SUN = '11111111-1111-4111-8111-111111111111';
const TUE = '22222222-2222-4222-8222-222222222222';
const CLOSED = '33333333-3333-4333-8333-333333333333';
vi.mock('@/features/classes/hooks/useClasses', () => ({
  useClasses: () => ({
    classes: [
      { id: SUN, name: 'Ballet 5-6', day_of_week: 0, start_time: '16:00:00', max_capacity: 12, min_age: 5, max_age: 6, status: 'active' },
      { id: TUE, name: 'Ballet 5-6 Tue', day_of_week: 2, start_time: '17:00:00', max_capacity: 3, min_age: 5, max_age: 6, status: 'active' },
      { id: CLOSED, name: 'Old class', day_of_week: 4, start_time: '16:00:00', max_capacity: 10, status: 'cancelled' },
    ],
    isLoading: false,
  }),
}));

import { MoveStudentsDialog } from '@/features/classes/components/MoveStudentsDialog';
import { countByClass, likeliestFromClass, outsideAges, spacesLeft } from '@/features/classes/moveStudents';
import { classMoveEmail, keptMonthlyAmount, whenText } from '../../../../supabase/functions/_shared/class-move.ts';

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

/** A query builder that resolves to `rows` however it is chained. */
function builder(rows: unknown[]) {
  const result = Promise.resolve({ data: rows, error: null });
  const b: Record<string, unknown> = {};
  for (const name of ['select', 'eq', 'in', 'is', 'order']) b[name] = () => b;
  b.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => result.then(ok, bad);
  return b;
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

const enrolments = [
  { person_id: 'p1', offering_id: SUN },
  { person_id: 'p2', offering_id: SUN },
  { person_id: 'p3', offering_id: SUN },
  { person_id: 'p4', offering_id: TUE },
  { person_id: 'p5', offering_id: TUE },
];

beforeEach(() => {
  invoke.mockReset();
  from.mockReset();
  from.mockImplementation(() => builder(enrolments));
});

describe('move rules', () => {
  it('counts students per class and finds the likeliest From', () => {
    const counts = countByClass(enrolments);
    expect(counts.get(SUN)).toBe(3);
    expect(counts.get(TUE)).toBe(2);
    const of = new Map([['p1', [SUN]], ['p2', [SUN, TUE]], ['p4', [TUE]], ['p6', [SUN]]]);
    expect(likeliestFromClass(of)).toBe(SUN);
    expect(likeliestFromClass(of, TUE)).toBe(TUE);
    expect(likeliestFromClass(of, CLOSED)).toBe(SUN);
  });

  it('spaces left and ages are notes only', () => {
    expect(spacesLeft(12, 9)).toBe(3);
    expect(spacesLeft(null, 9)).toBeNull();
    expect(spacesLeft(3, 5)).toBe(-2);
    const today = new Date(2026, 11, 15);
    expect(outsideAges([{ date_of_birth: '2021-01-01' }, { date_of_birth: '2018-01-01' }, {}], 5, 6, today)).toBe(1);
    expect(outsideAges([{ date_of_birth: '2018-01-01' }], null, null, today)).toBe(0);
  });

  it('keeps the monthly price the student paid', () => {
    expect(keptMonthlyAmount({ oldClassPriceMinor: 30000, newClassPriceMinor: 35000, studentAmountMinor: null, discountMinor: 0 })).toBe(30000);
    expect(keptMonthlyAmount({ oldClassPriceMinor: 30000, newClassPriceMinor: 25000, studentAmountMinor: null, discountMinor: 3000 })).toBe(27000);
    // Same price, or the student already has their own amount: nothing to save.
    expect(keptMonthlyAmount({ oldClassPriceMinor: 30000, newClassPriceMinor: 30000, studentAmountMinor: null, discountMinor: 0 })).toBeNull();
    expect(keptMonthlyAmount({ oldClassPriceMinor: 30000, newClassPriceMinor: 35000, studentAmountMinor: 20000, discountMinor: 0 })).toBeNull();
  });

  it('emails the parents in English then Hebrew with the new day and time', () => {
    const to = { name: 'Ballet 5-6 Tue', day_of_week: 2, start_time: '17:00:00', location: 'Studio B' };
    expect(whenText(to, 'en')).toBe('Tuesday at 5:00');
    expect(whenText(to, 'he')).toBe('יום שלישי ב-17:00');
    const email = classMoveEmail({
      parentName: 'Dana Levi',
      studentName: 'Noa Levi',
      from: { name: 'Ballet 5-6', day_of_week: 0, start_time: '16:00:00', location: null },
      to,
      studio: 'Bella Ballet',
    });
    expect(email.subject).toBe('Class change: Ballet 5-6 Tue | שינוי חוג: Ballet 5-6 Tue');
    expect(email.body).toContain('Hi Dana,');
    expect(email.body).toContain('Noa is moving from Ballet 5-6 to Ballet 5-6 Tue.');
    expect(email.body).toContain('From the next class: Tuesday at 5:00.');
    expect(email.body).toContain('מהשיעור הבא: יום שלישי ב-17:00.');
    expect(email.body.indexOf('Hi Dana')).toBeLessThan(email.body.indexOf('מהשיעור הבא'));
  });
});

describe('MoveStudentsDialog', () => {
  it('starts on the filtered class, lists the other open classes with spaces, and moves the ticked students', async () => {
    invoke.mockResolvedValue({ data: { ok: true, moved: 2, skipped: [], emailed: 2, emailFailed: 0 }, error: null });
    const onMoved = vi.fn();
    wrap(
      <MoveStudentsDialog
        fromClassId={SUN}
        students={[
          { id: 'p1', name: 'A', date_of_birth: null },
          { id: 'p2', name: 'B', date_of_birth: null },
          { id: 'p9', name: 'Not in a class', date_of_birth: null },
        ]}
        onMoved={onMoved}
        onClose={() => {}}
      />,
    );
    const fromSelect = (await screen.findByLabelText('move_students.from')) as HTMLSelectElement;
    await waitFor(() => expect(fromSelect.value).toBe(SUN));
    expect(screen.getByText('move_students.not_in_from:1')).toBeTruthy();

    const toSelect = screen.getByLabelText('move_students.to') as HTMLSelectElement;
    const optionTexts = [...toSelect.options].map((o) => o.textContent);
    expect(optionTexts.some((t) => t?.includes('Ballet 5-6 Tue') && t.includes('move_students.spaces_left:1'))).toBe(true);
    expect(optionTexts.some((t) => t?.includes('Old class'))).toBe(false);

    fireEvent.change(toSelect, { target: { value: TUE } });
    // 2 moving, 1 space left: a note, never a block.
    expect(screen.getByText('move_students.over_capacity:1')).toBeTruthy();
    expect(screen.getByText('move_students.money_stays')).toBeTruthy();
    const notify = screen.getByLabelText('move_students.notify') as HTMLInputElement;
    expect(notify.checked).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'move_students.submit:2' }));
    await waitFor(() => expect(invoke).toHaveBeenCalled());
    expect(invoke).toHaveBeenCalledWith('move-students', {
      body: { from_offering_id: SUN, to_offering_id: TUE, person_ids: ['p1', 'p2'], notify: true },
    });
    expect(await screen.findByText(/move_students\.done:2/)).toBeTruthy();
    expect(onMoved).toHaveBeenCalled();
  });

  it('moves the whole class without listing people, and can skip the email', async () => {
    invoke.mockResolvedValue({ data: { ok: true, moved: 3, skipped: [], emailed: 0, emailFailed: 0 }, error: null });
    wrap(<MoveStudentsDialog wholeClass fromClassId={SUN} onClose={() => {}} />);
    const submit = await screen.findByRole('button', { name: 'move_students.submit:3' });
    fireEvent.change(screen.getByLabelText('move_students.to'), { target: { value: TUE } });
    fireEvent.click(screen.getByLabelText('move_students.notify'));
    fireEvent.click(submit);
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith('move-students', {
        body: { from_offering_id: SUN, to_offering_id: TUE, notify: false },
      }),
    );
  });
});
