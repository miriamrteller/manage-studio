/**
 * #1318: Notifications › History said "No notifications yet" after a booking confirmed email,
 * a contract email and both signed copies went out. History reads only notification_log, but
 * automatic project emails were logged only in automatic_email_log and the contract email
 * nowhere. Every automatic email and the contract email now write one History row.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { sendAutomaticEmail } from '../../../../supabase/functions/_shared/photographer-emails/send.ts';
import { recordSentEmail } from '../../../../supabase/functions/_shared/sent-email-history.ts';
import { loggedEmailNameKey } from '@shared/notifications';

const root = resolve(__dirname, '../../../..');
const tenant = {
  id: 't1', name: 'Studio', language_default: 'en', primary_color: null, accent_color: null,
  subdomain: 'studio', contact_email: 'hello@example.test',
} as never;

function fakeClient(claim: string | null = 'log-1', insertError: { message: string } | null = null) {
  const rows: Record<string, unknown>[] = [];
  return {
    rows,
    client: {
      rpc: vi.fn().mockResolvedValue({ data: claim, error: null }),
      from: vi.fn(() => ({
        insert: (row: Record<string, unknown>) => {
          rows.push(row);
          return Promise.resolve({ error: insertError });
        },
      })),
    },
  };
}

const booking = {
  tenant,
  key: 'booking_confirmed' as const,
  engagementId: 'e1',
  to: 'client@example.test',
  language: 'en' as const,
  variables: { recipientName: 'Client', shootDate: '4 Jan', packageName: 'Test service' },
};

describe('automatic emails show in Notifications History (#1318)', () => {
  it('a sent email writes one sent row for the studio, with its subject', async () => {
    const { client, rows } = fakeClient();
    const send = vi.fn().mockResolvedValue({ id: 'm1', delivered: [], queued: [], permanentBounces: [] });
    expect(await sendAutomaticEmail(client, booking, send)).toBe('sent');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      tenant_id: 't1', recipient_email: 'client@example.test', channel: 'email',
      template_name: 'booking_confirmed', status: 'sent', external_msg_id: 'm1',
      variables: { engagement_id: 'e1' },
    });
    expect(rows[0].subject).toBe((send.mock.calls[0][0] as { subject: string }).subject);
    expect(client.from).toHaveBeenCalledWith('notification_log');
  });

  it('a second press (already claimed) sends nothing and adds no row', async () => {
    const { client, rows } = fakeClient(null);
    const send = vi.fn();
    expect(await sendAutomaticEmail(client, booking, send)).toBe('skipped');
    expect(send).not.toHaveBeenCalled();
    expect(rows).toHaveLength(0);
  });

  it('a failed send writes a failed row with the reason', async () => {
    const { client, rows } = fakeClient();
    const send = vi.fn().mockRejectedValue(new Error('provider down'));
    expect(await sendAutomaticEmail(client, booking, send)).toBe('failed');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'failed', failure_reason: 'provider down', sent_at: null });
  });

  it('a refused History row never stops or fails the email', async () => {
    const { client } = fakeClient('log-1', { message: 'column does not exist' });
    const send = vi.fn().mockResolvedValue({ id: 'm1', delivered: [], queued: [], permanentBounces: [] });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await sendAutomaticEmail(client, booking, send)).toBe('sent');
    expect(error).toHaveBeenCalledWith(expect.stringContaining('column does not exist'));
    error.mockRestore();
  });

  it('recordSentEmail survives a client that throws', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ok = await recordSentEmail(
      { from: () => { throw new Error('boom'); } },
      { tenantId: 't', to: 'a@example.test', templateName: 'contract_link', status: 'sent' },
    );
    expect(ok).toBe(false);
    error.mockRestore();
  });

  it('the contract email writes its History row, sent or failed', () => {
    const src = readFileSync(resolve(root, 'supabase/functions/send-job-contract-link/index.ts'), 'utf8');
    expect(src).toMatch(/recordSentEmail\(service, \{[\s\S]*?templateName: "contract_link"[\s\S]*?status: emailSent \? "sent" : "failed"/);
  });

  it('History names the newly logged emails instead of "Email"', () => {
    for (const key of ['booking_confirmed', 'contract_signed_client', 'contract_signed_studio', 'contract_link', 'appointment_reminder', 'quote_nudge']) {
      expect(loggedEmailNameKey(key)).not.toBe('other');
    }
  });
});
