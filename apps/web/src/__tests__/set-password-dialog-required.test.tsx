// @vitest-environment jsdom
/**
 * Studio admins with no password must set one: the dialog has no cancel
 * button, and Escape or a click outside does not close it. Saving closes it.
 * Run: pnpm -C apps/web test set-password-dialog-required.test.tsx
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';

const h = vi.hoisted(() => ({ setLoginPassword: vi.fn(async () => {}) }));

vi.mock('@/hooks/useAuth', () => ({ useAuthSession: () => ({ session: null, isLoading: false }) }));
vi.mock('@/hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ user: { email: 'owner@studio.test' } }) }));
vi.mock('@/features/auth/lib/setLoginPassword', () => ({ setLoginPassword: h.setLoginPassword }));

import i18n from '@/i18n/i18n';
import { SetPasswordDialog } from '@/components/shared/SetPasswordDialog';

function show(required: boolean, onOpenChange = vi.fn()) {
  render(
    <I18nextProvider i18n={i18n}>
      <SetPasswordDialog open required={required} onOpenChange={onOpenChange} cancelLabel="Not now" />
    </I18nextProvider>,
  );
  return onOpenChange;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('set-password dialog, required', () => {
  it('has no cancel button and ignores Escape', () => {
    const onOpenChange = show(true);
    expect(screen.queryByRole('button', { name: 'Not now' })).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('closes once the password is saved', async () => {
    const onOpenChange = show(true);
    const [password, confirm] = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="password"]'));
    fireEvent.change(password, { target: { value: 'Rememberable-2026' } });
    fireEvent.change(confirm, { target: { value: 'Rememberable-2026' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(h.setLoginPassword).toHaveBeenCalled();
  });

  it('when not required, cancel and Escape still close it', () => {
    const onOpenChange = show(false);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy();
  });
});
