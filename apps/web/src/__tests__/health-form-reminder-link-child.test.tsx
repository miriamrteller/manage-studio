// @vitest-environment jsdom
/**
 * Bug (23 Dec 2026): a parent opened the health form from the reminder email
 * (/enrol/complete?wt=) and it was refused. The page never knew the form was
 * for a child, so it showed no child fields, no parent's tick and not the
 * child's name, while accept-waiver (from the stored date of birth) required
 * them. Keep this test: it guards both the page and the fallback.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import EnrolCompletePage from '@/pages/EnrolCompletePage';
import { signerChildRequired } from '@shared/signerDetails';
import { readFormStudent } from '@/features/enrolment/lib/formStudent';
import { renderInApp, setLanguage, setTenant } from './helpers/verticalHarness';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());

const invoke = vi.fn();
vi.mock('@/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ user: null, isLoading: false, isProfileChecked: true }),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    functions: { invoke: (...args: unknown[]) => invoke(...args) },
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null } })),
      signInWithOtp: vi.fn(async () => ({ error: null })),
    },
    rpc: vi.fn(async () => ({ data: null, error: null })),
    from: vi.fn(),
  },
}));

const TEMPLATE = { id: '11111111-1111-4111-8111-111111111111', version: 1, name: 'Health form', content: 'Text' };
const PERSON_ID = '22222222-2222-4222-8222-222222222222';
const OFFERING_ID = '33333333-3333-4333-8333-333333333333';
const CHILD_DOB = '2020-03-04';

function mockGuestFetch(body: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })),
  );
}

function renderPage() {
  return renderInApp(<EnrolCompletePage />, {
    path: '/enrol/complete',
    initialEntry: '/enrol/complete?engagementId=eng-1&wt=token-1',
  });
}

function fillAdultFields() {
  fireEvent.change(screen.getByLabelText('ID number (teudat zehut)', { exact: false }), { target: { value: '000000018' } });
  fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '050-000-0001' } });
  fireEvent.change(screen.getByLabelText('Home address'), { target: { value: '1 Example Street' } });
  fireEvent.click(screen.getByRole('checkbox', { name: /agree|accept|read/i }));
}

beforeEach(async () => {
  await setLanguage('en');
  setTenant('dance');
  invoke.mockReset();
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} unobserve() {} takeRecords() { return []; } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('health form from the reminder email, for a child', () => {
  it("names the child and class, and asks for the child's details and the parent's tick", async () => {
    invoke.mockImplementation(async (name: string) =>
      name === 'waiver-viewed' ? { data: { view_token: 'vt', viewed_at_ts: 1 }, error: null } : { data: { evidence_id: 'ev-1' }, error: null });
    mockGuestFetch({
      personId: PERSON_ID,
      offeringId: OFFERING_ID,
      template: TEMPLATE,
      signerPrefill: { full_name: 'Parent Example', phone: null },
      student: { name: 'Child Example', dateOfBirth: CHILD_DOB, childRequired: true },
      className: 'Kita 3-5',
    });
    renderPage();

    expect(await screen.findByText('Child Example')).toBeInTheDocument();
    expect(screen.getByText('Kita 3-5')).toBeInTheDocument();
    // The parent's name is the signer's; the child's details are their own fields, prefilled.
    expect((screen.getByLabelText('Full legal name') as HTMLInputElement).value).toBe('Parent Example');
    expect((screen.getByLabelText("Child's full name") as HTMLInputElement).value).toBe('Child Example');
    expect((screen.getByLabelText("Child's date of birth") as HTMLInputElement).value).toBe(CHILD_DOB);

    fillAdultFields();
    fireEvent.click(screen.getByRole('checkbox', { name: /parent or legal guardian/i }));
    fireEvent.click(screen.getByRole('button', { name: /sign/i }));

    await waitFor(() => expect(invoke).toHaveBeenCalledWith('accept-waiver', expect.anything()));
    const call = invoke.mock.calls.find((c) => c[0] === 'accept-waiver')!;
    const body = (call[1] as { body: Record<string, unknown> }).body;
    expect(body.guardian_confirmed).toBe(true);
    expect((body.signer_details as { child?: unknown }).child).toEqual({ full_name: 'Child Example', date_of_birth: CHILD_DOB });
  });

  it("when the server says the child's details are missing, the form shows them instead of a dead end", async () => {
    const refusal = new Response(
      JSON.stringify({ error: 'signer_details_invalid', fields: { 'child.full_name': 'child_name_required', 'child.date_of_birth': 'child_dob_required' } }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    );
    invoke.mockImplementation(async (name: string) =>
      name === 'waiver-viewed'
        ? { data: { view_token: 'vt', viewed_at_ts: 1 }, error: null }
        : { data: null, error: Object.assign(new Error('Edge Function returned a non-2xx status code'), { context: refusal }) });
    // An older response without the student block.
    mockGuestFetch({ personId: PERSON_ID, offeringId: OFFERING_ID, template: TEMPLATE, signerPrefill: { full_name: 'Parent Example' } });
    renderPage();

    await screen.findByLabelText('Full legal name');
    expect(screen.queryByLabelText("Child's full name")).toBeNull();
    fillAdultFields();
    fireEvent.click(screen.getByRole('button', { name: /sign/i }));

    expect(await screen.findByText(/This form is for a child/)).toBeInTheDocument();
    expect(screen.getByLabelText("Child's full name")).toBeInTheDocument();
    expect(screen.getByLabelText("Child's date of birth")).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /parent or legal guardian/i })).toBeInTheDocument();
    expect(screen.getByText("Enter the child's full name.")).toBeInTheDocument();
  });
});

describe('one rule for "the form needs the child block"', () => {
  const today = new Date('2026-12-23T10:00:00Z');
  it('child, adult, no date of birth, and the 2 day margin at 18', () => {
    expect(signerChildRequired('2020-03-04', today)).toBe(true);
    expect(signerChildRequired('1990-01-01', today)).toBe(false);
    expect(signerChildRequired(null, today)).toBe(false);
    expect(signerChildRequired('2008-12-24', today)).toBe(false); // turns 18 tomorrow: inside the margin
    expect(signerChildRequired('2008-12-26', today)).toBe(true);
  });
  it('the page reads the student block safely', () => {
    expect(readFormStudent({ name: ' A ', dateOfBirth: '2020-03-04', childRequired: false })?.isMinor).toBe(true);
    expect(readFormStudent({ name: 'A', dateOfBirth: null, childRequired: true })?.isMinor).toBe(true);
    expect(readFormStudent({ name: 'A', dateOfBirth: 'bad', childRequired: false })).toEqual({ name: 'A', dateOfBirth: null, isMinor: false });
    expect(readFormStudent(null)).toBeUndefined();
  });
});
