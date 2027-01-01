// @vitest-environment jsdom
/**
 * /files#token (owner, 31 Dec 2026): the private link to a studio's files before it is deleted.
 * A code goes to the studio's own email; the right code opens the download; a wrong one, too many
 * tries or a link that has ended say so; a second press sends nothing more.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';

const h = vi.hoisted(() => ({ invoke: vi.fn(), assign: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: vi.fn(), functions: { invoke: h.invoke } } }));

import i18n from '@/i18n/i18n';
import StudioFilesPage from '@/pages/StudioFilesPage';

const TOKEN = 'abcdefghijklmnopqrstuvwxyz012345';
const fail = (status: number) => ({ data: null, error: { context: { status } } });

function renderIt() {
  return render(<I18nextProvider i18n={i18n}><StudioFilesPage /></I18nextProvider>);
}

beforeEach(async () => {
  window.location.hash = `#${TOKEN}`;
  Object.defineProperty(window, 'location', { value: { ...window.location, hash: `#${TOKEN}`, assign: h.assign }, writable: true });
  h.invoke.mockReset();
  h.assign.mockReset();
  await i18n.changeLanguage('en');
});
afterEach(cleanup);

async function askCode() {
  fireEvent.click(await screen.findByRole('button', { name: i18n.t('studio_files.send_code') }));
  return screen.findByLabelText(i18n.t('studio_files.code'));
}

describe('the files link', () => {
  it('sends a code, then the right code opens the download', async () => {
    h.invoke.mockResolvedValueOnce({ data: { ok: true }, error: null }).mockResolvedValueOnce({ data: { url: 'https://files.test/z' }, error: null });
    renderIt();
    const input = await askCode();
    expect(h.invoke).toHaveBeenCalledWith('run-platform-billing?files=code', { body: { token: TOKEN } });
    fireEvent.change(input, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: i18n.t('studio_files.download') }));
    await waitFor(() => expect(h.assign).toHaveBeenCalledWith('https://files.test/z'));
    expect(h.invoke).toHaveBeenLastCalledWith('run-platform-billing?files=get', { body: { token: TOKEN, code: '123456' } });
  });

  it('a wrong code says so and keeps the code typed', async () => {
    h.invoke.mockResolvedValueOnce({ data: { ok: true }, error: null }).mockResolvedValueOnce(fail(403));
    renderIt();
    const input = await askCode();
    fireEvent.change(input, { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: i18n.t('studio_files.download') }));
    expect(await screen.findByText(i18n.t('studio_files.wrong_code'))).toBeInTheDocument();
    expect(screen.getByLabelText(i18n.t('studio_files.code'))).toHaveValue('000000');
  });

  it('too many tries, an ended link and a failure each say what happened', async () => {
    h.invoke.mockResolvedValueOnce(fail(429));
    renderIt();
    fireEvent.click(await screen.findByRole('button', { name: i18n.t('studio_files.send_code') }));
    expect(await screen.findByText(i18n.t('studio_files.too_many'))).toBeInTheDocument();
    h.invoke.mockResolvedValueOnce({ data: { ok: true }, error: null }).mockResolvedValueOnce(fail(404));
    const input = await askCode();
    fireEvent.change(input, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: i18n.t('studio_files.download') }));
    expect(await screen.findByText(i18n.t('studio_files.not_found'))).toBeInTheDocument();
  });

  it('a second press sends one request', async () => {
    let release: (v: unknown) => void = () => {};
    h.invoke.mockImplementationOnce(() => new Promise((r) => { release = r; }));
    renderIt();
    const send = await screen.findByRole('button', { name: i18n.t('studio_files.send_code') });
    fireEvent.click(send);
    fireEvent.click(send);
    release({ data: { ok: true }, error: null });
    await screen.findByLabelText(i18n.t('studio_files.code'));
    expect(h.invoke).toHaveBeenCalledTimes(1);
  });

  it('a link without its key says it has ended', async () => {
    Object.defineProperty(window, 'location', { value: { ...window.location, hash: '', assign: h.assign }, writable: true });
    renderIt();
    expect(await screen.findByRole('alert')).toHaveTextContent(i18n.t('studio_files.not_found'));
  });
});
