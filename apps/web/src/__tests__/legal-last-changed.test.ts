/**
 * "Last updated" on every legal document is the day its text last really changed (31 Dec 2026).
 * The pages showed "2 November 2026" (accessibility) or a day typed by hand that the next edit
 * forgot (terms), and OpalSwift's own documents in the app showed today's date. The day is now
 * kept once, in packages/shared/src/legal/last-changed.json, and this fails when a document's
 * text changes without it. Fix: run `node scripts/legal-last-changed.mjs`.
 * A new date never asks studios to accept the terms again (PLATFORM_TERMS_IMPORTANT_CHANGES).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error plain .mjs script, no types
import { staleDocuments } from '../../../../scripts/legal-last-changed.mjs';
import { legalShownText } from '@shared/legal/legal-shown-text';
import { legalTemplateLastChanged } from '@shared/legal/last-changed';
import { prepareLegalMarkdown } from '@/legal/render';

const ROOT = join(__dirname, '../../../..');

describe('legal documents show the day their text last changed', () => {
  it('every document with a "Last updated" line has its current date', () => {
    expect(staleDocuments(), 'run: node scripts/legal-last-changed.mjs').toEqual([]);
  });

  it('a lawyer note or the date alone is not a change; the text is', () => {
    const doc = '> Draft\n\n# T\n\nLast updated: [[DATE]]\n\nBody.\n\n---\nNotes.\n';
    expect(legalShownText(doc)).toBe(legalShownText(doc.replace('Notes.', 'Other notes.')));
    expect(legalShownText(doc)).toBe(legalShownText(doc.replace('[[DATE]]', '2 November 2026')));
    expect(legalShownText(doc)).not.toBe(legalShownText(doc.replace('Body.', 'New body.')));
  });

  it("OpalSwift's own documents in the app show that day, not today", () => {
    const raw = readFileSync(join(ROOT, 'docs/legal/02-dpa.en.md'), 'utf8');
    const { markdown } = prepareLegalMarkdown(raw, {
      doc: 'dpa', lang: 'en', vertical: 'generic', tenantName: 'OpalSwift', contactEmail: '', profile: {}, updatedAt: null,
    });
    const day = legalTemplateLastChanged('02-dpa')!;
    const words = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
      .format(new Date(`${day}T00:00:00Z`));
    expect(markdown).toContain(`Last updated: ${words}`);
  });

  it('a studio document shows the later of its text and the studio details', () => {
    const raw = readFileSync(join(ROOT, 'docs/legal/03-studio-privacy-policy.en.md'), 'utf8');
    const base = { doc: 'studio-privacy' as const, lang: 'en' as const, vertical: 'generic' as const, tenantName: 'Studio', contactEmail: 'studio@example.test', profile: {} };
    const later = prepareLegalMarkdown(raw, { ...base, updatedAt: '2099-01-05T10:00:00Z' }).markdown;
    expect(later).toContain('Last updated: 5 January 2099');
    const older = prepareLegalMarkdown(raw, { ...base, updatedAt: '2020-01-05T10:00:00Z' }).markdown;
    expect(older).not.toContain('2020');
  });
});
