/**
 * "Your receipts" for studios on Takbull (owner, 24 Dec 2026): prefilled texts with
 * "Powered by OpalSwift", a studio's own Takbull text kept until it chooses ours, friendly words
 * instead of Takbull's tags, and only documented settings sent.
 */
import { describe, it, expect } from 'vitest';
import {
  buildTakbullReceiptUpdate,
  defaultReceiptSettings,
  readTakbullReceiptSettings,
  receiptMessageForPage,
  receiptMessageForTakbull,
  receiptTextsToAskAbout,
  startingReceiptSettings,
} from '@shared/takbullReceiptSettings';

const ours = defaultReceiptSettings({ studioName: 'Lens Studio', language: 'en', studioEmail: 'studio@lens.test' });

describe('takbull receipt settings', () => {
  it('prefills everything from the studio, with Powered by OpalSwift in the note and the email', () => {
    expect(ours.senderName).toBe('Lens Studio');
    expect(ours.subject).toBe('Your receipt from Lens Studio');
    expect(ours.note).toContain('Powered by OpalSwift · opalswift.com');
    expect(ours.message.split('\n').at(-1)).toBe('Powered by OpalSwift');
    expect(ours.copyToStudio).toBe(true);
    expect(ours.copyEmail).toBe('studio@lens.test');
    const he = defaultReceiptSettings({ studioName: 'סטודיו', language: 'he' });
    expect(he.note).toContain('מופעל על ידי OpalSwift');
    expect(he.copyToStudio).toBe(false);
  });

  it('reads Takbull settings whatever the letter case, and turns the email HTML back into lines', () => {
    const read = readTakbullReceiptSettings({
      comments: 'Thanks!',
      emailFromDisplayName: 'Lens',
      emaiSubjectMsg: 'Receipt',
      emailBodyMsg: 'Hi [[customerName]]<br>Bye',
      emailDocumentToMerchantAsCopy: true,
      merchantEmailToSendCopy: 'a@b.test',
    });
    expect(read).toEqual({ note: 'Thanks!', senderName: 'Lens', subject: 'Receipt', message: 'Hi [[customerName]]\nBye', copyToStudio: true, copyEmail: 'a@b.test' });
  });

  it("never replaces a studio's own text without asking: the form starts with theirs", () => {
    const current = readTakbullReceiptSettings({ Comments: 'Our own note', EmailFromDisplayName: '' });
    expect(receiptTextsToAskAbout(current, ours)).toEqual(['note']);
    const start = startingReceiptSettings(current, ours);
    expect(start.note).toBe('Our own note');
    expect(start.senderName).toBe('Lens Studio');
    // The same text with different spacing is not a question.
    expect(receiptTextsToAskAbout({ ...current, note: ours.note.replace('\n', '  ') }, ours)).toEqual([]);
  });

  it('shows friendly words for Takbull tags and sends the tags back', () => {
    const page = receiptMessageForPage('Hello [[customerName]], your [[documentType]]', 'en');
    expect(page).toBe("Hello [client's name], your [receipt type]");
    expect(receiptMessageForTakbull(page)).toBe('Hello [[customerName]], your [[documentType]]');
    expect(receiptMessageForTakbull(receiptMessageForPage('[[customerName]]', 'he'))).toBe('[[customerName]]');
  });

  it('sends only the documented settings, escaped, and refuses a copy without a valid email', () => {
    const update = buildTakbullReceiptUpdate({ ...ours, message: "Hi [client's name] <b>\nThanks" });
    expect(update.ok).toBe(true);
    if (!update.ok) return;
    expect(Object.keys(update.settings).sort()).toEqual(
      ['Comments', 'EmaiSubjectMsg', 'EmailBodyMsg', 'EmailDocumentToMerchantAsCopy', 'EmailFromDisplayName', 'MerchantEmailToSendCopy'],
    );
    expect(update.settings.EmailBodyMsg).toBe('Hi [[customerName]] &lt;b&gt;<br>Thanks');
    expect(buildTakbullReceiptUpdate({ ...ours, copyEmail: 'nope' })).toEqual({ ok: false, reason: 'copy_email' });
    expect(buildTakbullReceiptUpdate({ ...ours, note: 'x'.repeat(501) })).toEqual({ ok: false, reason: 'too_long' });
  });
});
