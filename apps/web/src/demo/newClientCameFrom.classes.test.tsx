/**
 * "new client form is missing where it came from" (owner, 29 Dec 2026), for a studio with classes:
 * "Add a student", enrolling someone new, and the client's page. The answer is about the parent,
 * who is the client. The real forms and services run on the dance example's in-browser database.
 * Run: pnpm -C apps/web test newClientCameFrom.classes
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';

vi.mock('./seed', async () => import('./ballet/seed'));
vi.mock('@/lib/supabase', async () => import('./supabase'));
vi.mock('@/hooks/useTenant', async () => (await import('../__tests__/helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('../__tests__/helpers/fakeTenantState')).languageHookMock());

import { demoClient, signInAs } from './demoClient';
import type { Row } from './fakeSupabase';
import { CLASS, SEASON_ID } from './ballet/seed';
import i18n from '@/i18n/i18n';
import { renderInApp, setLanguage, setTenant } from '../__tests__/helpers/verticalHarness';
import { AddClientDialog } from '@/features/client-actions/AddClientDialog';
import { EnrolmentStepper } from '@/features/enrolment/components/EnrolmentStepper';
import { StudentSlideOver } from '@/features/students/components/StudentSlideOver';

const db = () => demoClient.db as Record<string, Row[]>;
const t = (key: string, o?: Record<string, unknown>) => i18n.t(key, o);
const byName = (name: string) => db().people.find((p) => p.name === name);
const from = () => screen.getByLabelText(t('client_sources.from_label'));
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const born = `${new Date().getFullYear() - 7}-01-15`;

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
});
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  demoClient.pace = 0;
  signInAs('admin');
  setTenant('dance', db().tenants[0]);
  db().client_sources = [];
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe.each(['en', 'he'] as const)('a studio with classes, in %s', { timeout: 15_000 }, (language) => {
  beforeEach(() => setLanguage(language));

  it('Add a student: the parent is saved with the answer, a new source typed included', async () => {
    renderInApp(<AddClientDialog onClose={() => {}} />);
    type(t('client_actions.add.child_name'), `Child ${language}`);
    type(t('client_actions.add.parent_name'), `Parent ${language}`);
    type(t('client_actions.add.email'), `parent-${language}@example.test`);
    fireEvent.change(from(), { target: { value: '__add_new__' } });
    type(t('client_sources.new_name_label'), 'School fair');
    type(t('client_sources.who_label'), 'Aunt Rivka');
    fireEvent.click(screen.getByRole('button', { name: t('client_actions.add.save') }));

    await waitFor(() => expect(byName(`Child ${language}`)).toBeTruthy());
    const source = db().client_sources.find((s) => s.name === 'School fair')!;
    expect(byName(`Parent ${language}`)).toMatchObject({ came_from_source_id: source.id, referred_by_name: 'Aunt Rivka' });
    expect(byName(`Child ${language}`)!.came_from_source_id ?? null).toBeNull();
  });

  it('Add a student for a parent the studio has: only what their page is missing is filled', async () => {
    const parent = byName('Yael Cohen')!;
    Object.assign(parent, { came_from_channel: 'facebook', came_from_source_id: null, referred_by_name: null, referred_by_person_id: null });
    renderInApp(<AddClientDialog onClose={() => {}} />);
    type(t('client_actions.add.child_name'), `Sister ${language}`);
    type(t('client_actions.add.parent_name'), String(parent.name));
    // Answered before the email is typed: the answer they have stays, who sent them is added.
    fireEvent.change(from(), { target: { value: 'c:phone' } });
    type(t('client_sources.who_label'), 'Dana');
    type(t('client_actions.add.email'), String(parent.email));
    fireEvent.click(screen.getByRole('button', { name: t('client_actions.add.save') }));
    await waitFor(() => expect(byName(`Sister ${language}`)).toBeTruthy());
    expect(parent).toMatchObject({ came_from_channel: 'facebook', referred_by_name: 'Dana' });
  });

  it('enrolling a new child: the parent is saved with the answer', async () => {
    renderInApp(<EnrolmentStepper enrollmentIntent={{ mode: 'admin', from: '/admin/people', classId: CLASS.grade1Sun, seasonId: SEASON_ID }} />);
    fireEvent.click(await screen.findByText(t('pages.enrolment.add_child_to_family')));
    fireEvent.change(document.querySelector('input[type="email"]')!, { target: { value: `enrol-${language}@example.test` } });
    const [parentName, childName] = [...document.querySelectorAll<HTMLInputElement>(`input[placeholder="${t('form.person.name')}"]`)];
    fireEvent.change(parentName, { target: { value: `Enrol parent ${language}` } });
    fireEvent.change(childName, { target: { value: `Enrol child ${language}` } });
    type(t('form.person.date_of_birth'), born);
    fireEvent.change(from(), { target: { value: 'c:website' } });
    fireEvent.submit(childName.closest('form')!);
    await waitFor(() => expect(byName(`Enrol child ${language}`)).toBeTruthy());
    expect(byName(`Enrol parent ${language}`)).toMatchObject({ came_from_channel: 'website' });
  });

  it("a child's page shows the parent's answer, and changing it changes the parent's", async () => {
    const child = byName('Shira Cohen')!;
    const parent = byName('Yael Cohen')!;
    Object.assign(parent, { came_from_channel: 'instagram', came_from_source_id: null, referred_by_name: 'Dana', referred_by_person_id: null });
    renderInApp(<StudentSlideOver personId={String(child.id)} onClose={() => {}} />);
    const section = await waitFor(() => {
      const found = document.querySelector(`section[aria-label="${t('client_sources.came_from')}"]`);
      expect(found).toBeTruthy();
      return found!;
    });
    expect(section.textContent).toContain(t('pages.crm.leads.channel_instagram'));
    fireEvent.click(section.querySelector('button')!);
    fireEvent.change(from(), { target: { value: 'c:phone' } });
    fireEvent.submit(section.querySelector('form')!);
    await waitFor(() => expect(parent.came_from_channel).toBe('phone'));
    expect(child.came_from_channel ?? null).toBeNull();
  });
});
