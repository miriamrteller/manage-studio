// @vitest-environment jsdom
/**
 * Paste a message (owner, 23 Dec 2026): pasting fills the Add a student fields the message has,
 * marks them, keeps the window's own Save, and a message that can't be read leaves the form as
 * it was. Fakes only. Run: pnpm -C apps/web test paste-message
 */
import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { invoke, addChildWithParent, released, devSite } = vi.hoisted(() => ({
  invoke: vi.fn(),
  addChildWithParent: vi.fn(),
  released: { value: true },
  devSite: { value: true },
}));

vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke } } }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', name: 'Bella', subdomain: 'bella' }) }));
vi.mock('@/hooks/useWorkModes', () => ({ useWorkModes: () => ({ classes: true, appointments: false }) }));
vi.mock('@/features/enrolment/onboardingService', () => ({ EnrolmentOnboardingService: { addChildWithParent } }));
vi.mock('@/features/client-actions/SendLinkDialog', () => ({ SendLinkDialog: () => <div>link dialog</div> }));
vi.mock('@/features/whats-new/useEarlyFeatures', () => ({ useIsReleased: () => () => released.value }));
vi.mock('@/lib/devStudioPicker', () => ({ isDevStudioPickerOn: () => devSite.value }));

import { AddClientDialog } from '@/features/client-actions/AddClientDialog';

function wrap(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
});

const reading = {
  personName: 'Dana Stern',
  childName: 'Noa',
  birthDate: null,
  email: 'dana@example.com',
  phone: '050-1234567',
  choiceId: null,
  startsAt: null,
  location: null,
  other: 'Age 7, wants Sunday ballet',
};

function paste(text: string) {
  fireEvent.click(screen.getByText('paste_message.button'));
  fireEvent.change(screen.getByLabelText('paste_message.label'), { target: { value: text } });
  fireEvent.click(screen.getByText('paste_message.fill'));
}

describe('Paste a message in Add a student', () => {
  it('fills what the message has, marks it, and saves only on Save', async () => {
    invoke.mockResolvedValueOnce({ data: { reading }, error: null });
    wrap(<AddClientDialog onClose={() => {}} />);
    paste('Hi, I am Dana Stern, Noa is 7. 050-1234567 dana@example.com');

    await waitFor(() => expect(screen.getByLabelText('client_actions.add.child_name')).toHaveValue('Noa'));
    expect(invoke).toHaveBeenCalledWith('translate-email-text', {
      body: expect.objectContaining({ task: 'read_message', form: 'family', language: 'en' }),
    });
    expect(screen.getByLabelText('client_actions.add.parent_name')).toHaveValue('Dana Stern');
    expect(screen.getByLabelText('client_actions.add.email')).toHaveValue('dana@example.com');
    expect(screen.getByLabelText('client_actions.add.phone')).toHaveValue('050-1234567');
    expect(screen.getByLabelText('client_actions.add.birth_date')).toHaveValue('');
    expect(screen.getByLabelText('client_actions.add.child_name').className).toContain('border-primary');
    expect(screen.getByText('Age 7, wants Sunday ballet')).toBeTruthy();
    expect(addChildWithParent).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('client_actions.add.child_name'), { target: { value: 'Noa Levi' } });
    expect(screen.getByLabelText('client_actions.add.child_name').className).not.toContain('border-primary');
  });

  it('says so and leaves the form alone when the message has no details or the day is used up', async () => {
    invoke.mockResolvedValueOnce({ data: null, error: { context: new Response(JSON.stringify({ error: 'daily_limit' })) } });
    wrap(<AddClientDialog onClose={() => {}} />);
    paste('hello there');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('paste_message.daily_limit'));
    expect(screen.getByLabelText('client_actions.add.child_name')).toHaveValue('');
  });

  it('is hidden until released for the studio', () => {
    released.value = false;
    wrap(<AddClientDialog onClose={() => {}} />);
    expect(screen.queryByText('paste_message.button')).toBeNull();
    released.value = true;
  });

  it('shows only on the dev website until it is switched on for live', () => {
    devSite.value = false;
    wrap(<AddClientDialog onClose={() => {}} />);
    expect(screen.queryByText('paste_message.button')).toBeNull();
    devSite.value = true;
  });
});
