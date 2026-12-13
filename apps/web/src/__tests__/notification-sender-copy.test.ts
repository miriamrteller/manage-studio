/**
 * Notifications -> send email: the admin who sent it gets one copy at their
 * own email, unless nothing was sent or they were already a recipient.
 * Run: pnpm -C apps/web test notification-sender-copy
 */
import { describe, expect, it } from 'vitest';
import {
  senderCopyAddress,
  senderCopyNote,
} from '../../../../supabase/functions/send-notification/sender-copy.ts';

describe('senderCopyAddress', () => {
  it('sends the copy to the admin', () => {
    expect(senderCopyAddress('admin@example.test', ['a@example.test'], 1)).toBe('admin@example.test');
  });
  it('no copy when nothing was sent', () => {
    expect(senderCopyAddress('admin@example.test', ['a@example.test'], 0)).toBeNull();
  });
  it('no copy when the admin has no email', () => {
    expect(senderCopyAddress(undefined, ['a@example.test'], 1)).toBeNull();
  });
  it('no second email when the admin was a recipient', () => {
    expect(senderCopyAddress('Admin@Example.test', [' admin@example.test'], 2)).toBeNull();
  });
});

describe('senderCopyNote', () => {
  it('says how many people got it, in English and Hebrew', () => {
    expect(senderCopyNote('en', 6)).toBe('This is your copy. It was sent to 6 people.');
    expect(senderCopyNote('en', 1)).toBe('This is your copy. It was sent to 1 person.');
    expect(senderCopyNote('he', 6)).toBe('זה העותק שלך. ההודעה נשלחה ל-6 נמענים.');
  });
});
