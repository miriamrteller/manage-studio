/**
 * Easy-to-find audit, step 1 (owner yes 24 Dec 2026): every Import button opens the import with
 * its kind chosen, and Home's "galleries to send" count and the Shoots list it opens use one rule.
 */
import { describe, it, expect } from 'vitest';
import { importPath } from '@/lib/importPath';
import { GALLERIES_TO_SEND_PATH, isGalleryWaiting } from '@/features/jobs/lib/galleryToSend';
import type { JobRow } from '@/features/jobs/services/jobService';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';

const job = (job_status: string) => ({ job_status }) as unknown as JobRow;

describe('Import buttons', () => {
  it('open the Import page, each with its kind', () => {
    expect(importPath('clients')).toBe('/admin/import?kind=clients');
    expect(importPath('projects')).toBe('/admin/import?kind=projects');
    expect(importPath('money')).toBe('/admin/import?kind=money');
  });

  it('have one name in both languages', () => {
    expect(en.import_button.label).toBe('Import');
    expect(he.import_button.label).toBe('ייבוא');
    expect(en.import_page.nav_title.startsWith(en.import_button.label)).toBe(true);
    expect(he.import_page.nav_title.startsWith(he.import_button.label)).toBe(true);
  });
});

describe('Galleries to send', () => {
  it('counts shot or editing shoots whose gallery was never sent', () => {
    expect(isGalleryWaiting(job('shot'), null)).toBe(true);
    expect(isGalleryWaiting(job('editing'), undefined)).toBe(true);
    expect(isGalleryWaiting(job('shot'), '2026-12-20T10:00:00Z')).toBe(false);
    expect(isGalleryWaiting(job('booked'), null)).toBe(false);
    expect(isGalleryWaiting(job('cancelled'), null)).toBe(false);
  });

  it('Home opens the Shoots list filtered to them', () => {
    expect(GALLERIES_TO_SEND_PATH).toBe('/admin/projects?gallery=to_send');
  });
});
