import { describe, expect, it } from 'vitest';
import { RELEASES } from '@/features/whats-new/releases';
import { FEATURE_DEFINITIONS } from '@/demo/featureDefinitions.generated';
import { helpTopicsFor } from '@/features/help/helpTopics';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

// Owner, 31 Dec 2026: Ask OpalSwift for every studio, with a guide on asking about your records.
describe('Ask OpalSwift for every studio', () => {
  it('is no longer a per-studio opt-in', () => {
    const row = FEATURE_DEFINITIONS.find(([key]) => key === 'platform:assistant.help');
    expect(row?.[3]).toBeNull();
  });

  it.each(['photographer', 'dance-studio', 'beautician', 'generic'])('has the records guide for %s', (vertical) => {
    expect(helpTopicsFor(vertical).map((topic) => topic.id)).toContain('ask_about_studio');
  });

  it('says plainly what is and is not sent, in English and Hebrew', () => {
    expect(en.help.topics.ask_about_studio.notes.join(' ')).toMatch(/names we recognise taken out first.*never sent: your records/s);
    expect(he.help.topics.ask_about_studio.notes.join(' ')).toMatch(/שמות שאנחנו מזהים מוסרים.*אף פעם לא נשלח: הרשומות/s);
  });

  it('is on the release list with its notes', () => {
    expect(RELEASES.find((r) => r.id === 'ask_opalswift_every_studio')?.tour).toBe('ask_about_studio');
    expect(en.whats_new.items.ask_opalswift_every_studio.body.length).toBeLessThanOrEqual(160);
  });
});
