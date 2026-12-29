// @vitest-environment jsdom
/**
 * The WhatsApp button is read out in the studio's own language, with who it writes to. It used to
 * say "Contact via WhatsApp" in English everywhere, Hebrew studios included.
 * Run: pnpm -C apps/web test whatsapp-button-name.test.tsx
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';

vi.mock('@/hooks/useTenant', async () => (await import('./helpers/fakeTenantState')).tenantHookMock());
vi.mock('@/hooks/useLanguage', async () => (await import('./helpers/fakeTenantState')).languageHookMock());

import { ContactButtons } from '../features/client-actions/ContactButtons';
import { WhatsAppButton } from '../components/ui/whatsapp-button';
import { renderInApp, setLanguage } from './helpers/verticalHarness';

afterEach(cleanup);

describe('WhatsApp button', () => {
  it.each([
    ['en', 'WhatsApp Dana', 'Message on WhatsApp'],
    ['he', 'WhatsApp אל Dana', 'הודעה ב־WhatsApp'],
  ])('says who it writes to, in %s', async (lang, named, plain) => {
    await setLanguage(lang as 'en' | 'he');
    renderInApp(<ContactButtons name="Dana" phone="050-000-0000" email={null} />);
    expect(screen.getByRole('link', { name: named })).toBeTruthy();
    cleanup();
    renderInApp(<WhatsAppButton phoneNumber="050-000-0000" variant="compact" />);
    expect(screen.getByRole('link', { name: plain })).toBeTruthy();
  });
});
