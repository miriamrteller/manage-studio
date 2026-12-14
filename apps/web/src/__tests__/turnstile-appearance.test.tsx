// @vitest-environment jsdom
/**
 * The bot check runs out of sight on every form: Cloudflare shows the box only
 * when the person must tick it.
 * Run: pnpm -C apps/web test turnstile-appearance.test.tsx
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { TurnstileWidget } from '@/components/captcha/TurnstileWidget';

const renderSpy = vi.fn((_el: HTMLElement, _opts: Record<string, unknown>) => 'w-1');

afterEach(() => {
  renderSpy.mockClear();
  delete window.turnstile;
});

function stubTurnstile() {
  window.turnstile = { render: renderSpy, remove: vi.fn() };
}

describe('TurnstileWidget appearance', () => {
  it('by default asks Cloudflare to show the box only when interaction is needed', async () => {
    stubTurnstile();
    render(<TurnstileWidget siteKey="k" language="he" onToken={() => {}} />);
    await waitFor(() => expect(renderSpy).toHaveBeenCalled());
    expect(renderSpy.mock.calls[0][1]).toMatchObject({ sitekey: 'k', language: 'he', appearance: 'interaction-only' });
  });

  it('can still show the box all the time when asked', async () => {
    stubTurnstile();
    render(<TurnstileWidget siteKey="k" language="en" onToken={() => {}} appearance="always" />);
    await waitFor(() => expect(renderSpy).toHaveBeenCalled());
    expect(renderSpy.mock.calls[0][1]).toMatchObject({ appearance: 'always' });
  });
});
