/**
 * Inactive people (owner rule, 22 Dec 2026) stop getting reminders, but never miss what they
 * need for a booking they still hold (PR #743 review).
 */
import { describe, it, expect } from 'vitest';
import {
  classEmailGoesToPupil,
  shootEmailGoesToClient,
} from '../../../../supabase/functions/_shared/person-reminders.ts';

describe('class emails for an inactive pupil', () => {
  it('no morning reminder', () => {
    expect(classEmailGoesToPupil('morning', 'inactive')).toBe(false);
    expect(classEmailGoesToPupil('morning', 'withdrawn')).toBe(false);
  });
  it('the no-class notice still goes, so they do not come to a closed studio', () => {
    expect(classEmailGoesToPupil('no_class', 'inactive')).toBe(true);
    expect(classEmailGoesToPupil('no_class', 'withdrawn')).toBe(true);
  });
  it('active pupils (and an unknown status) get both', () => {
    for (const s of ['active', null, undefined]) {
      expect(classEmailGoesToPupil('morning', s)).toBe(true);
      expect(classEmailGoesToPupil('no_class', s)).toBe(true);
    }
  });
});

describe('shoot emails for an inactive client', () => {
  it('the reminder before a booked shoot still goes', () => {
    expect(shootEmailGoesToClient('shoot_reminder', 'inactive')).toBe(true);
  });
  it('gallery ready still goes: they may have paid for the photos', () => {
    expect(shootEmailGoesToClient('gallery_ready', 'inactive')).toBe(true);
  });
  it('no thank-you or review request', () => {
    expect(shootEmailGoesToClient('shoot_thank_you', 'inactive')).toBe(false);
    expect(shootEmailGoesToClient('review_request', 'inactive')).toBe(false);
  });
  it('active clients get every shoot email', () => {
    for (const k of ['shoot_reminder', 'shoot_thank_you', 'gallery_ready', 'review_request']) {
      expect(shootEmailGoesToClient(k, 'active')).toBe(true);
    }
  });
});
