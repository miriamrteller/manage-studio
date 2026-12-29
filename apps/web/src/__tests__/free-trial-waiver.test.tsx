// @vitest-environment jsdom
/**
 * Free trial class from the enquiry form (owner, 28 Nov 2026): a select question
 * marked as a trial question; "Yes" (its first answer) means the person signs
 * the studio's form straight after sending, which books the free trial.
 * Run: pnpm -C apps/web test free-trial-waiver
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { asksForTrial, formQuestions, parseLeadFormConfig, type LeadFormConfig } from '@shared/index';

const h = vi.hoisted(() => ({
  invoke: vi.fn(async (..._args: unknown[]): Promise<{ data: unknown; error: unknown }> => ({ data: { outcome: 'created' }, error: null })),
  rpc: vi.fn(async (name: string): Promise<{ data: unknown; error: unknown }> => {
    if (name === 'get_lead_form') return { data: h.form, error: null };
    return { data: [], error: null };
  }),
  update: vi.fn(),
  form: {} as unknown,
  waiverProps: null as Record<string, unknown> | null,
  tenant: { id: 't-1', name: 'Creative Ballet', subdomain: 'creativeballet', vertical: 'dance-studio', business_preset: 'programs' },
}));
vi.mock('@/hooks/useCurrentUser', () => ({
  useCurrentUser: () => ({ user: null, isLoading: false, isProfileChecked: true }),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    functions: { invoke: h.invoke },
    rpc: h.rpc,
    from: () => ({
      select: () => ({ eq: () => ({ single: async () => ({ data: { lead_form: h.form }, error: null }) }) }),
      update: (values: unknown) => {
        h.update(values);
        return { eq: async () => ({ error: null }) };
      },
    }),
  },
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => (o && 'count' in o ? `${k}:${o.count}` : k),
    i18n: { language: 'en' },
  }),
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => h.tenant }));
vi.mock('@/lib/resolveTenantSubdomain', () => ({ resolveTenantSubdomain: () => 'creativeballet' }));
vi.mock('@/legal/useLegalDocument', () => ({ useLegalLang: () => 'en' }));
vi.mock('@/components/PrivacyNotice', () => ({ PrivacyNotice: () => null }));
vi.mock('@/lib/query-client', () => ({ default: { invalidateQueries: vi.fn(async () => undefined) } }));
// The signing form itself is covered by its own tests: here it only reports what it was given.
vi.mock('@/features/enrolment/components/WaiverStep', () => ({
  WaiverStep: (props: Record<string, unknown> & { onComplete: (id: string) => void }) => {
    h.waiverProps = props;
    return (
      <button type="button" onClick={() => props.onComplete('ev-1')}>
        sign-form
      </button>
    );
  },
}));

import { InquiryForm } from '@/features/crm/components/InquiryForm';
import { TrialWaiver } from '@/features/crm/components/TrialWaiver';
import { LeadFormSettings } from '@/features/settings/components/LeadFormSettings';

function wrap(ui: ReactNode) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/f/classes']}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const trialConfig: LeadFormConfig = {
  presets: {},
  custom: [
    {
      id: 'trial',
      type: 'select',
      label: { en: 'Book the free trial class?', he: 'להזמין שיעור ניסיון חינם?' },
      required: false,
      options: [{ en: 'Yes, please', he: 'כן, בבקשה' }, { en: 'No, thanks', he: 'לא, תודה' }],
      trial: true,
    },
  ],
};

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);
function reply(status: number, body: unknown) {
  return Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => body });
}

afterEach(() => {
  vi.clearAllMocks();
  h.form = {};
  h.waiverProps = null;
});

describe('trial questions in the shared rules', () => {
  it('keeps the trial mark on a select question only', () => {
    const parsed = parseLeadFormConfig({
      presets: {},
      custom: [
        { ...trialConfig.custom[0] },
        { id: 'days', type: 'multi_select', label: { en: 'Days' }, options: [{ en: 'Sun' }], trial: true },
      ],
    });
    expect(parsed.custom[0].trial).toBe(true);
    expect(parsed.custom[1].trial).toBeUndefined();
    expect(formQuestions(parsed, 'classes')[0].trial).toBe(true);
  });

  it('only the first answer asks for the trial', () => {
    const qs = formQuestions(trialConfig, 'classes');
    expect(asksForTrial(qs, { c_trial: '0' })).toBe(true);
    expect(asksForTrial(qs, { c_trial: '1' })).toBe(false);
    expect(asksForTrial(qs, {})).toBe(false);
    // A question without the mark never asks, whatever the answer.
    const plain = formQuestions({ presets: {}, custom: [{ ...trialConfig.custom[0], trial: undefined }] }, 'classes');
    expect(asksForTrial(plain, { c_trial: '0' })).toBe(false);
  });
});

describe('the enquiry form', () => {
  async function sendWithYes() {
    h.form = trialConfig;
    wrap(<InquiryForm />);
    const question = await screen.findByLabelText(/Book the free trial class/);
    fireEvent.change(screen.getByLabelText(/pages.crm.inquire.name/), { target: { value: 'Dana' } });
    fireEvent.change(screen.getByLabelText(/pages.crm.inquire.email/), { target: { value: 'dana@example.com' } });
    fireEvent.change(question, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'pages.crm.inquire.submit' }));
  }

  it('after "Yes", the signing step follows the thank-you, with the link the server gave', async () => {
    h.invoke.mockResolvedValueOnce({ data: { outcome: 'created', trial: { token: 'tok-1', booked: false } }, error: null });
    fetchMock.mockReturnValueOnce(reply(200, { booked: false, prefill: { who: 'child', name: '', date_of_birth: '', sender_name: 'Dana' } }));
    await sendWithYes();
    expect(await screen.findByText('pages.crm.trial.title')).toBeTruthy();
    expect(screen.getByText('pages.crm.inquire.sent_title')).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[0] as [string, { headers: Record<string, string>; body: string }];
    expect(url).toMatch(/\/functions\/v1\/lead-trial-waiver$/);
    expect(init.headers.Authorization).toBe('WaiverToken tok-1');
    expect(JSON.parse(init.body)).toEqual({ action: 'load' });
  });

  it('a studio with no form to sign: the trial is booked straight away', async () => {
    h.invoke.mockResolvedValueOnce({ data: { outcome: 'created', trial: { token: null, booked: true } }, error: null });
    await sendWithYes();
    expect(await screen.findByTestId('trial-booked')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('no trial in the answer: just the thank-you', async () => {
    await sendWithYes();
    await screen.findByText('pages.crm.inquire.sent_title');
    expect(screen.queryByText('pages.crm.trial.title')).toBeNull();
  });
});

describe('the signing step', () => {
  it('prefills from the form, makes the participant, then signing books the trial', async () => {
    fetchMock
      .mockReturnValueOnce(reply(200, { booked: false, prefill: { who: 'child', name: 'Noa', date_of_birth: '2019-03-04', sender_name: 'Dana' } }))
      .mockReturnValueOnce(reply(200, {
        personId: 'p-child',
        isMinor: true,
        template: { id: '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b', version: 1, name: 'Health declaration', content: 'Text', language: 'en' },
        signerPrefill: { full_name: 'Dana', phone: null },
      }));
    wrap(<TrialWaiver token="tok-1" />);
    const name = (await screen.findByLabelText('pages.crm.trial.child_name')) as HTMLInputElement;
    expect(name.value).toBe('Noa');
    expect((screen.getByLabelText('pages.crm.trial.child_dob') as HTMLInputElement).value).toBe('2019-03-04');
    fireEvent.click(screen.getByRole('button', { name: 'pages.crm.trial.continue' }));

    fireEvent.click(await screen.findByRole('button', { name: 'sign-form' }));
    const start = JSON.parse((fetchMock.mock.calls[1] as [string, { body: string }])[1].body);
    expect(start).toEqual({ action: 'start', who: 'child', name: 'Noa', date_of_birth: '2019-03-04', language: 'en' });
    expect(h.waiverProps).toMatchObject({
      personId: 'p-child',
      waiverToken: 'tok-1',
      isMinorStudent: true,
      studentName: 'Noa',
      studentDateOfBirth: '2019-03-04',
      guestSignerPrefill: { fullName: 'Dana', phone: null },
    });
    expect(await screen.findByText('pages.crm.trial.booked_title')).toBeTruthy();
  });

  // Bug kind (29 Dec 2026): typing that disappears.
  it('a failed connection keeps the details typed, says so, and pressing again goes on; going back keeps the signing form', async () => {
    fetchMock
      .mockReturnValueOnce(reply(200, { booked: false, prefill: { who: 'child', name: '', date_of_birth: '', sender_name: 'Dana' } }))
      .mockImplementationOnce(() => Promise.reject(new Error('offline')))
      .mockReturnValueOnce(reply(200, {
        personId: 'p-child', isMinor: true,
        template: { id: '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b', version: 1, name: 'Health declaration', content: 'Text', language: 'en' },
      }));
    wrap(<TrialWaiver token="tok-1" />);
    fireEvent.change(await screen.findByLabelText('pages.crm.trial.child_name'), { target: { value: 'Noa' } });
    fireEvent.change(screen.getByLabelText('pages.crm.trial.child_dob'), { target: { value: '2019-03-04' } });
    fireEvent.click(screen.getByRole('button', { name: 'pages.crm.trial.continue' }));
    expect(await screen.findByText('pages.crm.trial.start_failed')).toBeTruthy();
    expect((screen.getByLabelText('pages.crm.trial.child_name') as HTMLInputElement).value).toBe('Noa');
    fireEvent.click(screen.getByRole('button', { name: 'pages.crm.trial.continue' }));
    const form = await screen.findByRole('button', { name: 'sign-form' });
    act(() => (h.waiverProps as { onPrevious: () => void }).onPrevious());
    expect(screen.getByRole('button', { name: 'pages.crm.trial.continue' })).toBeVisible();
    // The same signing form, out of sight, not a new one.
    expect(document.contains(form)).toBe(true);
    expect(form).not.toBeVisible();
  });

  it('coming themselves: their own name from the form', async () => {
    fetchMock.mockReturnValueOnce(reply(200, { booked: false, prefill: { who: 'child', name: '', date_of_birth: '', sender_name: 'Dana' } }));
    wrap(<TrialWaiver token="tok-1" />);
    fireEvent.click(await screen.findByLabelText('pages.crm.trial.who_self'));
    expect((screen.getByLabelText('pages.crm.trial.your_name') as HTMLInputElement).value).toBe('Dana');
  });

  it('fields the server refuses are marked', async () => {
    fetchMock
      .mockReturnValueOnce(reply(200, { booked: false, prefill: { who: 'child', name: 'Noa', date_of_birth: '2019-03-04', sender_name: 'Dana' } }))
      .mockReturnValueOnce(reply(400, { error: 'invalid_participant', fields: ['date_of_birth'] }));
    wrap(<TrialWaiver token="tok-1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'pages.crm.trial.continue' }));
    expect(await screen.findByText('pages.crm.trial.dob_invalid')).toBeTruthy();
    expect(screen.getByLabelText('pages.crm.trial.child_dob').getAttribute('aria-invalid')).toBe('true');
  });

  it('already signed: says the trial is booked', async () => {
    fetchMock.mockReturnValueOnce(reply(200, { booked: true }));
    wrap(<TrialWaiver token="tok-1" />);
    expect(await screen.findByTestId('trial-booked')).toBeTruthy();
  });

  it('an expired link says so', async () => {
    fetchMock.mockReturnValueOnce(reply(401, { error: 'WaiverToken invalid or expired' }));
    wrap(<TrialWaiver token="tok-1" />);
    expect(await screen.findByText('pages.crm.trial.link_expired')).toBeTruthy();
  });
});

describe('Lead settings', () => {
  it('a select question can be marked as the free trial question', async () => {
    h.form = { presets: {}, custom: [{ ...trialConfig.custom[0], trial: undefined }] };
    wrap(<LeadFormSettings />);
    const tick = await screen.findByRole('checkbox', { name: /settings.lead_form.trial/ });
    fireEvent.click(tick);
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(h.update).toHaveBeenCalled());
    const saved = (h.update.mock.calls[0][0] as { lead_form: LeadFormConfig }).lead_form;
    expect(saved.custom[0].trial).toBe(true);
  });
});
