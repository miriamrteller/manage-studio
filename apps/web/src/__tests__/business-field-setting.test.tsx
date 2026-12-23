// @vitest-environment jsdom
/**
 * Settings → Business, "Your field" (owner, 23 Dec 2026): the field is fixed once a studio has
 * signed up, so it is shown as plain text with one line about opening another account. There is
 * nothing to pick or save. The server refuses a change too (supabase/tests/field-change).
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

const h = vi.hoisted(() => ({ tenantSkin: 'dance-studio' as string | null }));

vi.mock('@/hooks/useTenant', () => ({ useTenant: () => ({ id: 'tenant-1', skin: h.tenantSkin }) }));
vi.mock('@/features/skins/useSkins', () => ({ useLiveSkins: () => ({ data: undefined }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'en' } }),
}));

import { BusinessFieldSetting } from '@/features/settings/components/BusinessFieldSetting';

afterEach(() => {
  cleanup();
  h.tenantSkin = 'dance-studio';
});

describe('Your field in Settings', () => {
  it('shows the field as text with the line about another account, and nothing to change', () => {
    render(<BusinessFieldSetting />);
    expect(screen.getByText('settings.business.field_legend')).toBeInTheDocument();
    expect(screen.getByText('settings.business.field_fixed')).toBeInTheDocument();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows nothing for a studio with no field yet', () => {
    h.tenantSkin = null;
    const { container } = render(<BusinessFieldSetting />);
    expect(container).toBeEmptyDOMElement();
  });
});
