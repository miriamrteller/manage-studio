/**
 * "new client form is missing where it came from" (owner, 29 Dec 2026). Every form where a studio
 * without classes adds a client asks it, and what is answered is on the client afterwards: a new
 * project, a payment from someone not in the list, and a new lead. The real forms and services run
 * on the example studio's in-browser database, in English and Hebrew.
 * Why it wasn't caught: "came from" was built onto leads, the import and the client's page, and
 * nothing listed the forms that add a client. new-client-came-from-guard.test.ts now does.
 * Run: pnpm -C apps/web test newClientCameFrom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';

vi.mock('@/lib/supabase', async () => import('./supabase'));
vi.mock('@/hooks/useTenant', async () => (await import('../__tests__/helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('../__tests__/helpers/fakeTenantState')).languageHookMock());

import { demoClient, signInAs } from './demoClient';
import type { Row } from './fakeSupabase';
import i18n from '@/i18n/i18n';
import { renderInApp, setLanguage, setTenant } from '../__tests__/helpers/verticalHarness';
import { JobCreateForm } from '@/features/jobs/components/JobCreateForm';
import { RecordAnyPaymentForm } from '@/features/finance/components/RecordAnyPaymentForm';
import { LeadsList } from '@/features/crm/components/LeadsList';

const db = () => demoClient.db as Record<string, Row[]>;
const t = (key: string, o?: Record<string, unknown>) => i18n.t(key, o);
const byName = (name: string) => db().people.find((p) => p.name === name);
const from = () => screen.getByLabelText(t('client_sources.from_label'));
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

/** "Add a new one…", a name typed, "Add" not pressed. */
function typeNewSource(name: string) {
  fireEvent.change(from(), { target: { value: '__add_new__' } });
  type(t('client_sources.new_name_label'), name);
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  demoClient.pace = 0;
  signInAs('admin');
  setTenant('photographer', db().tenants[0]);
  db().client_sources = [];
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe.each(['en', 'he'] as const)('a new client, in %s', (language) => {
  beforeEach(() => setLanguage(language));

  async function openProject(name: string, email: string) {
    const view = renderInApp(<JobCreateForm prefill={{ clientMode: 'new' }} />);
    await waitFor(() => expect(document.querySelector<HTMLSelectElement>('#job-package')!.value).not.toBe(''));
    type(new RegExp(`^${t('pages.jobs.client_name')}`), name);
    type(t('pages.jobs.client_email'), email);
    return view;
  }
  const create = () => fireEvent.submit(document.querySelector('form')!, { submitter: null });

  it('with a project: where they came from and who sent them are on the client', async () => {
    await openProject(`Noa ${language}`, `noa-${language}@example.test`);
    fireEvent.change(from(), { target: { value: 'c:instagram' } });
    type(t('client_sources.who_label'), 'Aunt Rivka ');
    create();
    await waitFor(() => expect(byName(`Noa ${language}`)).toBeTruthy());
    expect(byName(`Noa ${language}`)).toMatchObject({
      came_from_channel: 'instagram', came_from_source_id: null, referred_by_name: 'Aunt Rivka', referred_by_person_id: null,
    });
  });

  it('left empty, the client is added all the same', async () => {
    await openProject(`Plain ${language}`, `plain-${language}@example.test`);
    create();
    await waitFor(() => expect(byName(`Plain ${language}`)).toBeTruthy());
    expect(byName(`Plain ${language}`)!.came_from_channel ?? null).toBeNull();
  });

  it('a new source typed without pressing Add is added to the list and saved', async () => {
    await openProject(`Fair ${language}`, `fair-${language}@example.test`);
    typeNewSource(' Spring   fair ');
    create();
    await waitFor(() => expect(byName(`Fair ${language}`)).toBeTruthy());
    const source = db().client_sources.find((s) => s.name === 'Spring fair')!;
    expect(byName(`Fair ${language}`)).toMatchObject({ came_from_source_id: source.id, came_from_channel: null });
  });

  it('what was typed is there again after the form is closed', async () => {
    const view = await openProject(`Kept ${language}`, `kept-${language}@example.test`);
    typeNewSource('Market');
    type(t('client_sources.who_label'), 'Aunt Rivka');
    await act(async () => { await new Promise((r) => setTimeout(r, 600)); });
    view.unmount();
    renderInApp(<JobCreateForm prefill={{ clientMode: 'new' }} />);
    await waitFor(() => expect(screen.getByLabelText(t('client_sources.new_name_label'))).toHaveValue('Market'));
    expect(screen.getByLabelText(t('client_sources.who_label'))).toHaveValue('Aunt Rivka');
  });

  it("the email of a client who has an answer: it's shown, not asked again, and stays theirs", async () => {
    const client = db().people.find((p) => p.email)!;
    Object.assign(client, { came_from_channel: 'facebook', came_from_source_id: null, referred_by_name: 'Dana', referred_by_person_id: null });
    await openProject('Someone', String(client.email).toUpperCase());
    await waitFor(() => expect(screen.getByText((words) => words.startsWith(t('client_sources.already_client', { name: client.name })))).toBeTruthy());
    expect(screen.getByRole('link', { name: t('client_sources.change_on_page') })).toBeTruthy();
    expect(screen.queryByLabelText(t('client_sources.from_label'))).toBeNull();
    const { data } = await demoClient.rpc('create_job', {
      p_offering_id: document.querySelector<HTMLSelectElement>('#job-package')!.value,
      p_client_name: 'Someone', p_client_email: client.email,
      p_came_from: { came_from_channel: 'phone', came_from_source_id: null, referred_by_person_id: null, referred_by_name: 'Other' },
    });
    expect((data as Row).person_id).toBe(client.id);
    expect(client).toMatchObject({ came_from_channel: 'facebook', referred_by_name: 'Dana' });
  });

  it('who recorded a payment and is not in the list yet', async () => {
    renderInApp(<RecordAnyPaymentForm onRecorded={() => {}} />);
    press(t('finance.record_payment.any.not_in_list'));
    type(t('finance.record_payment.any.new_name'), `Payer ${language}`);
    typeNewSource('Radio');
    fireEvent.change(document.querySelector('input[inputmode="decimal"]')!, { target: { value: '120' } });
    // What the studio sells loads first: Save waits for it (bug 30 Dec 2026).
    await waitFor(() => expect(screen.getByRole('button', { name: t('finance.record_payment.submit') })).not.toBeDisabled());
    press(t('finance.record_payment.submit'));
    await waitFor(() => expect(byName(`Payer ${language}`)).toBeTruthy());
    const source = db().client_sources.find((s) => s.name === 'Radio')!;
    expect(byName(`Payer ${language}`)).toMatchObject({ came_from_source_id: source.id });
  });

  it("a payment with a client's email is that client's, and fills only what was empty", async () => {
    const client = db().people.find((p) => p.email)!;
    Object.assign(client, { came_from_channel: null, came_from_source_id: null, referred_by_name: null, referred_by_person_id: null });
    const people = db().people.length;
    renderInApp(<RecordAnyPaymentForm onRecorded={() => {}} />);
    press(t('finance.record_payment.any.not_in_list'));
    type(t('finance.record_payment.any.new_name'), 'Same person');
    fireEvent.change(document.querySelector('input[type="email"]')!, { target: { value: client.email } });
    fireEvent.change(from(), { target: { value: 'c:phone' } });
    fireEvent.change(document.querySelector('input[inputmode="decimal"]')!, { target: { value: language === 'en' ? '77' : '78' } });
    // What the studio sells loads first: Save waits for it (bug 30 Dec 2026).
    await waitFor(() => expect(screen.getByRole('button', { name: t('finance.record_payment.submit') })).not.toBeDisabled());
    press(t('finance.record_payment.submit'));
    await waitFor(() => expect(db().payments.some((p) => p.person_id === client.id && p.total_amount_minor === (language === 'en' ? 7700 : 7800))).toBe(true));
    expect(db().people.length).toBe(people);
    expect(client.came_from_channel).toBe('phone');
  });

  it('a new lead: a source typed without pressing Add is saved with it', async () => {
    renderInApp(<LeadsList />);
    fireEvent.click(await screen.findByRole('button', { name: t('pages.crm.leads.add') }));
    fireEvent.change(document.querySelector('#lead-name')!, { target: { value: `Lead ${language}` } });
    typeNewSource('Podcast');
    press(t('pages.crm.leads.save'));
    await waitFor(() => expect(db().leads.some((l) => l.name === `Lead ${language}`)).toBe(true));
    const source = db().client_sources.find((s) => s.name === 'Podcast')!;
    expect(db().leads.find((l) => l.name === `Lead ${language}`)).toMatchObject({ channel: 'other', source_id: source.id });
  });

  it("when the source can't be added, nothing is saved, it says so, and the typing stays", async () => {
    await openProject(`Stuck ${language}`, `stuck-${language}@example.test`);
    typeNewSource('Broken');
    const real = demoClient.from.bind(demoClient);
    vi.spyOn(demoClient, 'from').mockImplementation(((table: string) => {
      if (table === 'client_sources') throw new Error('offline');
      return real(table);
    }) as typeof demoClient.from);
    create();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(byName(`Stuck ${language}`)).toBeUndefined();
    expect(screen.getByLabelText(t('client_sources.new_name_label'))).toHaveValue('Broken');
  });
});
