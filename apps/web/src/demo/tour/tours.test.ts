import { describe, expect, it } from 'vitest';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';
import { TOURS } from './tours';
import { TOUR_WORDS } from './words';
import type { Words } from './types';

/** "a.b.c" in a nested words file. */
function lookup(file: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), file);
}

const allWords = (tour: (typeof TOURS)[string]): Words[] =>
  tour.steps.flatMap((s) => [s.who, s.text, ...s.hints.map((h) => h.tip)]);

describe('the 1-minute tour of each example studio', () => {
  it('has the same story in every example studio: add, book, pay, see it (4 steps, studio first and last)', () => {
    for (const [id, tour] of Object.entries(TOURS)) {
      expect(tour.steps.map((s) => s.view), id).toEqual(['admin', 'client', 'client', 'admin']);
      // The pay step ends when the pretend card is paid.
      expect(tour.steps[2].done?.({ actions: new Set(['confirm-mock-payment']), view: 'client', path: '/', hash: '/pay/x?result=success' }), id).toBe(true);
    }
  });

  it('says everything in English and Hebrew', () => {
    for (const [id, tour] of Object.entries(TOURS)) {
      for (const w of allWords(tour)) {
        expect((w.en ?? '').trim(), id).not.toBe('');
        expect(/[\u0590-\u05FF]/.test(w.he ?? ''), `${id}: Hebrew for "${w.en}"`).toBe(true);
      }
    }
    expect(Object.keys(TOUR_WORDS.he ?? {}).sort()).toEqual(Object.keys(TOUR_WORDS.en).sort());
  });

  it('names buttons with the app’s own words, and every one exists in both languages', () => {
    for (const [id, tour] of Object.entries(TOURS)) {
      for (const w of allWords(tour)) {
        const keysEn = [...(w.en ?? '').matchAll(/\{t:([\w.]+)\}/g)].map((m) => m[1]);
        const keysHe = [...(w.he ?? '').matchAll(/\{t:([\w.]+)\}/g)].map((m) => m[1]);
        expect(keysHe, `${id}: same buttons named in "${w.en}"`).toEqual(keysEn);
        for (const key of keysEn) {
          expect(typeof lookup(en, key), `${id}: en ${key}`).toBe('string');
          expect(typeof lookup(he, key), `${id}: he ${key}`).toBe('string');
        }
      }
    }
  });
});
