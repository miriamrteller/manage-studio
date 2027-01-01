/**
 * Add client for studios that work by appointment only (owner yes, 31 Dec 2026; found by the
 * daily tester: such studios had no way to add a client by hand). One adult, saved once.
 * Run: pnpm -C apps/web test add-client-appointments
 */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ReactNode } from 'react';

const createAdultSolo = vi.hoisted(() => vi.fn());
const clientWithEmail = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', name: 'Test', subdomain: 'test' }) }));
vi.mock('@/features/enrolment/onboardingService', () => ({ EnrolmentOnboardingService: { createAdultSolo } }));
vi.mock('@/features/client-sources/clientSourceService', () => ({
  ClientSourceService: { clientWithEmail, columnsForNewClient: async () => null },
}));
vi.mock('@/features/client-sources/NewClientCameFrom', () => ({ NewClientCameFrom: () => null }));

import { AddAdultClientDialog } from '@/features/client-actions/AddAdultClientDialog';

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

beforeEach(() => {
  createAdultSolo.mockReset();
  clientWithEmail.mockReset();
  localStorage.clear();
});

const save = () => screen.getByText('client_actions.add.save').closest('button') as HTMLButtonElement;

describe('Add client, appointments only', () => {
  it('saves one adult with just a name', async () => {
    createAdultSolo.mockResolvedValue({ person: { id: 'p1', name: 'Test Adult' } });
    wrap(<AddAdultClientDialog onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText('client_actions.add_adult.name'), { target: { value: ' Test Adult ' } });
    fireEvent.click(save());
    await waitFor(() => expect(screen.getByText('client_actions.add_adult.added')).toBeTruthy());
    expect(createAdultSolo).toHaveBeenCalledTimes(1);
    expect(createAdultSolo).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }), {
      name: 'Test Adult',
      came_from: null,
    });
    expect(screen.getByText('client_actions.add_adult.open')).toBeTruthy();
  });

  it('refuses to save without a name', () => {
    wrap(<AddAdultClientDialog onClose={() => {}} />);
    expect(save().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('client_actions.add_adult.name'), { target: { value: '   ' } });
    expect(save().disabled).toBe(true);
  });

  it('opens the client the studio already has with that email instead of making a second', async () => {
    clientWithEmail.mockResolvedValue({ id: 'p9', name: 'Test Existing' });
    wrap(<AddAdultClientDialog onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText('client_actions.add_adult.name'), { target: { value: 'Test Existing' } });
    fireEvent.change(screen.getByLabelText('client_actions.add_adult.email'), { target: { value: 'Test@Journeys.test' } });
    fireEvent.click(save());
    await waitFor(() => expect(screen.getByText('client_actions.add_adult.already')).toBeTruthy());
    expect(clientWithEmail).toHaveBeenCalledWith('t1', 'test@journeys.test');
    expect(createAdultSolo).not.toHaveBeenCalled();
  });

  it('on a failure says so and keeps what was typed', async () => {
    createAdultSolo.mockRejectedValue(new Error('network down'));
    wrap(<AddAdultClientDialog onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText('client_actions.add_adult.name'), { target: { value: 'Test Adult' } });
    fireEvent.change(screen.getByLabelText('client_actions.add_adult.phone'), { target: { value: '0500000000' } });
    fireEvent.click(save());
    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect((screen.getByLabelText('client_actions.add_adult.name') as HTMLInputElement).value).toBe('Test Adult');
    expect((screen.getByLabelText('client_actions.add_adult.phone') as HTMLInputElement).value).toBe('0500000000');
  });

  it('a second press while saving adds nothing more', async () => {
    let finish: (v: unknown) => void = () => {};
    createAdultSolo.mockReturnValue(new Promise((r) => (finish = r)));
    wrap(<AddAdultClientDialog onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText('client_actions.add_adult.name'), { target: { value: 'Test Adult' } });
    fireEvent.click(save());
    await waitFor(() => expect(save().disabled).toBe(true));
    fireEvent.click(save());
    finish({ person: { id: 'p1', name: 'Test Adult' } });
    await waitFor(() => expect(screen.getByText('client_actions.add_adult.added')).toBeTruthy());
    expect(createAdultSolo).toHaveBeenCalledTimes(1);
  });

  it('Clients shows Add client when the studio has neither classes nor projects', () => {
    const src = readFileSync(resolve(__dirname, '../features/students/components/StudentsList.tsx'), 'utf8');
    expect(src).toMatch(/addAdultOn = useIsReleased\(\)\('add_client_appointments'\) && !canAdd/);
    expect(src).toMatch(/\{addAdultOn && \(/);
  });
});
