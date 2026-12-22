import { describe, expect, it } from 'vitest';
import { personGetsReminders } from '@shared/personStatus';

describe('personGetsReminders', () => {
  it('only active people get automatic reminders', () => {
    expect(personGetsReminders('active')).toBe(true);
    expect(personGetsReminders('inactive')).toBe(false);
    expect(personGetsReminders('withdrawn')).toBe(false);
  });
  it('a person with no status saved is active (the column default)', () => {
    expect(personGetsReminders(null)).toBe(true);
    expect(personGetsReminders(undefined)).toBe(true);
  });
});
