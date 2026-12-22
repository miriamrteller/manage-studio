/**
 * Audit N3, N4, N9 (owner rule 22 Dec 2026): skins differ only in wording and optional features,
 * so behaviour follows the studio's ticks. Each check shows the three live studios unchanged.
 */
import { describe, expect, it } from 'vitest';
import { photoConsentMode } from '@/legal/consents';
import { INITIAL_FORM, NEW_STUDIO_PLAN, toSetupRequest } from '@/features/platform/lib/studioSetupForm';

// The live studios' ticks (read-only check of the live database, 22 Dec 2026).
const DANCE = { classes: true, projects: false };
const PHOTOGRAPHER = { classes: false, projects: true };
const GENERIC = { classes: false, projects: false };

describe('photo consent follows the ticks (N3, N4)', () => {
  it('keeps what the live studios ask', () => {
    expect(photoConsentMode(DANCE)).toBe('class');
    expect(photoConsentMode(PHOTOGRAPHER)).toBe('portfolio');
    expect(photoConsentMode(GENERIC)).toBe('class');
  });

  it('a studio with classes and projects asks the class photo uses, whatever its skin', () => {
    expect(photoConsentMode({ classes: true, projects: true })).toBe('class');
  });
});

describe('one plan for every new studio (N9)', () => {
  it('never follows the studio type', () => {
    for (const vertical of ['dance-studio', 'photographer', 'beautician', 'generic'] as const) {
      expect(toSetupRequest({ ...INITIAL_FORM, vertical }).plan).toBe(NEW_STUDIO_PLAN);
    }
  });
});
