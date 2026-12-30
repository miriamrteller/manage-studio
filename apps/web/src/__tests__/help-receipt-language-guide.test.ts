/**
 * Bug (29 Dec 2026): Ask OpalSwift couldn't say how to make receipts in Hebrew. No guide covered the
 * receipt language, so every kind of business now has one, opening Receipt settings, in EN and HE.
 * Run: pnpm -C apps/web test help-receipt-language-guide.test.ts
 */
import { describe, expect, it } from 'vitest';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';
import { helpTopicsFor } from '@/features/help/helpTopics';
import { RECEIPT_SETTINGS_PATH } from '@/features/receipts/receiptSettings';

type Topic = { title: string; steps: string[] };
const topics = (lang: unknown) => (lang as { help: { topics: Record<string, Topic> } }).help.topics;

describe('help guide: receipts in Hebrew or English', () => {
  it('every kind of business has it, and it opens Receipt settings', () => {
    for (const kind of ['photographer', 'dance-studio', 'beautician', 'generic']) {
      const guide = helpTopicsFor(kind).find((t) => t.id === 'receipt_language');
      expect(guide, kind).toBeDefined();
      expect(guide!.path).toBe(RECEIPT_SETTINGS_PATH);
    }
  });

  it('names the setting by its words on the screen, in English and Hebrew', () => {
    const settings = (lang: typeof en) => lang.finance.receipt_settings;
    for (const lang of [en, he]) {
      const text = JSON.stringify(topics(lang).receipt_language);
      expect(text).toContain(settings(lang).title);
      expect(text).toContain(settings(lang).language);
      expect(text).toContain(settings(lang).client_language);
    }
  });
});
