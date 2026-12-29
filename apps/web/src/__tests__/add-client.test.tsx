/**
 * Add (owner, 2 Dec 2026): add a student and parent with no class, then offer the next step in
 * the same window: the free trial (when wired), a class link, or Done.
 * Run: pnpm -C apps/web test add-client
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const addChildWithParent = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));
vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 't1', name: 'Bella', subdomain: 'bella' }) }));
vi.mock('@/hooks/useWorkModes', () => ({ useWorkModes: () => ({ classes: true, appointments: false }) }));
vi.mock('@/features/enrolment/onboardingService', () => ({ EnrolmentOnboardingService: { addChildWithParent } }));
vi.mock('@/features/client-actions/SendLinkDialog', () => ({
  SendLinkDialog: ({ initialChoice }: { initialChoice?: string }) => <div>link dialog {initialChoice}</div>,
}));

import { AddClientDialog, canSaveClient } from '@/features/client-actions/AddClientDialog';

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

function fill() {
  fireEvent.change(screen.getByLabelText('client_actions.add.child_name'), { target: { value: ' Wenna ' } });
  fireEvent.change(screen.getByLabelText('client_actions.add.parent_name'), { target: { value: 'Nesy Pemberly' } });
  fireEvent.change(screen.getByLabelText('client_actions.add.email'), { target: { value: 'Nesy@Example.com' } });
}

describe('Add a student', () => {
  it('needs both names, nothing else', () => {
    expect(canSaveClient({ childName: 'a', parentName: '' })).toBe(false);
    expect(canSaveClient({ childName: ' ', parentName: 'b' })).toBe(false);
    expect(canSaveClient({ childName: 'a', parentName: 'b' })).toBe(true);
  });

  it('saves without a birthday, then offers the free trial for the person just added', async () => {
    addChildWithParent.mockResolvedValue({ child: { id: 'p1' }, accountId: 'a1', existingFamily: false });
    const trial = vi.fn(() => <div>trial step</div>);
    wrap(<AddClientDialog onClose={() => {}} trial={trial} />);
    fill();
    fireEvent.click(screen.getByText('client_actions.add.save'));
    await waitFor(() => expect(screen.getByText('client_actions.add.trial')).toBeTruthy());
    expect(addChildWithParent).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }), {
      child_name: ' Wenna ',
      child_date_of_birth: null,
      parent_name: 'Nesy Pemberly',
      parent_email: 'Nesy@Example.com',
      parent_phone: null,
      came_from: null,
    });
    fireEvent.click(screen.getByText('client_actions.add.trial'));
    expect(screen.getByText('trial step')).toBeTruthy();
    expect(trial).toHaveBeenCalledWith(
      expect.objectContaining({ personId: 'p1', childName: 'Wenna', email: 'nesy@example.com', childBirthDate: null }),
      expect.any(Function),
    );
  });

  it('without the trial step, offers the class link and Done', async () => {
    addChildWithParent.mockResolvedValue({ child: { id: 'p2' }, accountId: 'a1', existingFamily: true });
    wrap(<AddClientDialog onClose={() => {}} />);
    fill();
    fireEvent.click(screen.getByText('client_actions.add.save'));
    await waitFor(() => expect(screen.getByText('client_actions.add.added_to_family')).toBeTruthy());
    expect(screen.queryByText('client_actions.add.trial')).toBeNull();
    expect(screen.getByText('client_actions.add.done')).toBeTruthy();
    fireEvent.click(screen.getByText('client_actions.link.button'));
    expect(screen.getByText('link dialog class_link')).toBeTruthy();
  });
});
