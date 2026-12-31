// @vitest-environment jsdom
/**
 * News and offers to leads (29 Dec 2026): the Leads list says who agreed, how far a sign-up got
 * and which page they came from, in English and Hebrew; Notifications offers an advertisement to
 * leads, only to those who agreed, always with a stop link that is theirs.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter } from 'react-router-dom';

const h = vi.hoisted(() => ({
  leads: [] as Array<Record<string, unknown>>,
  classes: false,
  rpc: vi.fn(),
  invoke: vi.fn(),
  agreed: [] as Array<{ email: string }>,
}));
vi.mock('@/features/crm/hooks/useLeads', () => ({
  useLeads: () => ({
    leads: h.leads, isLoading: false, error: null, createLead: vi.fn(), isCreating: false, updateStage: vi.fn(), isUpdatingStage: false,
    enrolmentsById: new Map(), linkToEnrolment: vi.fn(), linkError: null, isLinking: false, dismissSuggestion: vi.fn(),
    deleteLead: vi.fn(), deleteError: null, isDeleting: false,
  }),
}));
vi.mock('@/features/client-actions/trialService', async (orig) => ({
  ...(await orig<typeof import('@/features/client-actions/trialService')>()),
  useLeadTrials: () => ({ data: null, refresh: vi.fn() }),
}));
vi.mock('@/features/crm/hooks/useNamedForms', () => ({ useNamedForms: () => ({ forms: [] }) }));
vi.mock('@/hooks/useWorkModes', () => ({ useWorkModes: () => ({ classes: h.classes, projects: false, appointments: true, families: false }) }));
vi.mock('@/hooks/useHasFeature', () => ({ useHasFeature: () => ({ hasFeature: () => false, isLoading: false }) }));
vi.mock('@/features/scheduling/useBookingEnabled', () => ({ useBookingEnabled: () => true }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => false }));
vi.mock('@/features/client-sources/useClientSources', () => ({
  useClientSources: () => ({ rows: [], options: [], labelOf: () => null, hiddenChannels: new Set(), isLoading: false }),
}));
vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: h.rpc,
    functions: { invoke: h.invoke },
    from: () => {
      // As the API answers: only the rows asked for, never more than 1,000.
      let [from, to] = [0, 999];
      const q = {
        select: () => q, eq: () => q, not: () => q, order: () => q,
        range: (a: number, b: number) => { [from, to] = [a, Math.min(b, a + 999)]; return q; },
        then: (r: (v: unknown) => unknown) => r({ data: h.agreed.slice(from, to + 1), count: h.agreed.length, error: null }),
      };
      return q;
    },
  },
}));

import i18n from '@/i18n/i18n';
import { LeadsList } from '@/features/crm/components/LeadsList';
import { previewRecipients, sendBlast } from '@/features/notifications-admin/services/notificationBlastService';
import { buildMarketingFooter } from '../../../../supabase/functions/_shared/marketing';
import { isUnsubscribePayload } from '../../../../supabase/functions/_shared/unsubscribe-token';
import { signupLeadAnswer } from '@shared/signupLead';

const lead = (over: Record<string, unknown>) => ({
  id: 'l1', name: 'Maya', email: 'maya@example.test', phone: null, channel: 'website', interest: null, note: null, stage: 'new',
  last_contacted_at: null, next_follow_up_at: null, converted_account_id: null, converted_engagement_id: null, suggested_engagement_id: null,
  answers: {}, form_id: null, campaign: null, child_name: null, child_birth_date: null, event_date: null, offering_id: null,
  marketing_consent: false, created_at: '2026-12-29T10:00:00Z', ...over,
});
const show = () => render(<I18nextProvider i18n={i18n}><MemoryRouter><LeadsList /></MemoryRouter></I18nextProvider>);

beforeEach(() => {
  h.classes = false;
  h.leads = [
    lead({ marketing_consent: true, campaign: 'site:home', answers: { opalswift_trial: signupLeadAnswer('email') } }),
    lead({ id: 'l2', name: 'Noa', email: 'noa@example.test', campaign: 'site:dance-teacher', stage: 'trial_booked', answers: { opalswift_trial: signupLeadAnswer('studio', { en: '12 January', he: '12 בינואר' }) } }),
    lead({ id: 'l3', name: 'Phone only', email: null, phone: '0500000000' }),
  ];
});
afterEach(async () => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  await i18n.changeLanguage('en');
});
const row = (name: string) => within(screen.getAllByRole('row').find((r) => r.textContent?.includes(name)) as HTMLElement);

describe('the Leads list', () => {
  it('says how far they got, the page, and whether they agreed to news', () => {
    show();
    expect(row('Maya').getByText('✓ Agreed to news and offers')).toBeInTheDocument();
    expect(row('Maya').getByText('Home page')).toBeInTheDocument();
    expect(row('Maya').getAllByText('Free trial: left an email').length).toBeGreaterThan(0);
    expect(row('Noa').getByText("Didn't agree to news")).toBeInTheDocument();
    expect(row('Noa').getByText('Dance teachers page')).toBeInTheDocument();
    expect(row('Noa').getByRole('combobox')).toHaveDisplayValue('On free trial');
    // Nothing to email, so nothing about email.
    expect(row('Phone only').queryByText(/agree/i)).not.toBeInTheDocument();
  });

  it('in Hebrew', async () => {
    await i18n.changeLanguage('he');
    show();
    expect(row('Maya').getByText('✓ אישרו לקבל עדכונים והצעות')).toBeInTheDocument();
    expect(row('Maya').getByText('דף הבית')).toBeInTheDocument();
    expect(row('Noa').getByText('לא אישרו לקבל עדכונים')).toBeInTheDocument();
    expect(row('Noa').getAllByText('ניסיון חינם: הסטודיו פתוח עד 12 בינואר').length).toBeGreaterThan(0);
    expect(row('Noa').getByRole('combobox')).toHaveDisplayValue('בתקופת ניסיון');
  });

  it('where there are classes a trial is still a trial class', () => {
    h.classes = true;
    show();
    expect(row('Noa').getByRole('combobox')).toHaveDisplayValue('Trial booked');
  });
});

describe('Notifications to leads', () => {
  const rows = ['yes@example.test', 'no@example.test'].map((recipient_email) => ({ recipient_email, recipient_name: null, person_id: null, account_member_id: null, account_name: null, class_names: null }));
  it('an advertisement lists only the leads who agreed; a service message lists everyone', async () => {
    h.rpc.mockResolvedValue({ data: rows, error: null });
    h.agreed = [{ email: 'YES@example.test' }];
    expect((await previewRecipients({ scope: 'leads', purpose: 'marketing' })).map((r) => r.recipient_email)).toEqual(['yes@example.test']);
    expect(await previewRecipients({ scope: 'leads', purpose: 'service' })).toHaveLength(2);
  });

  it('someone who agreed is on the list however many leads agreed before them', async () => {
    h.agreed = [...Array.from({ length: 1000 }, (_, i) => ({ email: `p${i}@example.test` })), { email: 'yes@example.test' }];
    expect((await previewRecipients({ scope: 'leads', purpose: 'marketing' })).map((r) => r.recipient_email)).toEqual(['yes@example.test']);
    // The leads' answers never narrow a list of clients. (Since 31 Dec 2026 a client advertisement
    // is narrowed by the client's own answer, as send-notification does; here both clients said yes.)
    const clients = rows.map((r, i) => ({ ...r, person_id: `p${i}` }));
    h.rpc.mockImplementation(async (name: string) =>
      name === 'preview_marketing_optins' ? { data: ['p0', 'p1'], error: null } : { data: clients, error: null },
    );
    expect(await previewRecipients({ scope: 'all', purpose: 'marketing' })).toHaveLength(2);
  });

  it('is sent as an advertisement, so the server checks each answer again', async () => {
    h.invoke.mockResolvedValue({ data: { sent: 1, failed: 0, total: 1 }, error: null });
    await sendBlast({ id: 't1' } as never, { scope: 'leads', purpose: 'marketing', subject: 's', body: 'b' }, ['yes@example.test']);
    expect(h.invoke.mock.calls[0][1].body).toMatchObject({ scope: 'leads', purpose: 'marketing' });
  });

  it("the stop link in a lead's email is that lead's own", async () => {
    vi.stubGlobal('Deno', { env: { get: (k: string) => (k === 'APP_ROOT_DOMAIN' ? 'opalswift.com' : undefined) } });
    const service = { rpc: async () => ({ data: 'secret', error: null }) };
    const tid = '00000000-0000-4000-8000-0000000000f0';
    const leadId = '00000000-0000-4000-8000-000000000001';
    const footer = await buildMarketingFooter(service as never, { subdomain: 'hq', custom_domain: null, address: 'Jerusalem', phone: null }, { tenantId: tid, leadId, language: 'he', studioName: 'OpalSwift' });
    const token = /unsubscribe\/([^.\s]+)\./.exec(footer)?.[1] ?? '';
    const payload = JSON.parse(Buffer.from(token, 'base64url').toString()) as unknown;
    expect(payload).toEqual({ v: 1, tid, lid: leadId, ch: 'email' });
    expect(isUnsubscribePayload(payload)).toBe(true);
  });
});
