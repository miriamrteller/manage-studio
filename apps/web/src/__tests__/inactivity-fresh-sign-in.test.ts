// @vitest-environment jsdom
/**
 * Gallery email bug (24 Dec 2026), the same mistake in the open tab: a link sign-in kept the
 * inactivity time from hours before, so the client could be signed out minutes after the
 * link opened their photos. A sign-in by someone new starts the clock again.
 * Run: pnpm -C apps/web test inactivity-fresh-sign-in
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { startFreshSignInClock } from '@/lib/inactivity/freshSignIn';
import { LAST_ACTIVITY_KEY, readLastActivity } from '@/lib/inactivity/activityStore';

type Cb = (event: string, session: { user: { id: string } } | null) => void;
const HOUR = 60 * 60 * 1000;
const NOW = new Date('2026-12-24T11:00:00Z').getTime();
const OLD = NOW - 5.9 * HOUR;

function setup() {
  let cb: Cb = () => undefined;
  startFreshSignInClock({ onAuthStateChange: (c) => { cb = c; } }, () => NOW);
  return (event: string, id: string | null) => cb(event, id ? { user: { id } } : null);
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(LAST_ACTIVITY_KEY, String(OLD));
});

describe('gallery email bug: a sign-in by someone new starts the inactivity clock', () => {
  it('signed out before, then the gallery link signs the client in', () => {
    const emit = setup();
    emit('INITIAL_SESSION', null);
    emit('SIGNED_IN', 'client');
    expect(readLastActivity()).toBe(NOW);
  });

  it('a studio admin was signed in and opens a client link', () => {
    const emit = setup();
    emit('INITIAL_SESSION', 'admin');
    emit('SIGNED_IN', 'client');
    expect(readLastActivity()).toBe(NOW);
  });

  it('the same person coming back to the tab is not activity', () => {
    const emit = setup();
    emit('INITIAL_SESSION', 'client');
    emit('SIGNED_IN', 'client');
    emit('TOKEN_REFRESHED', 'client');
    expect(readLastActivity()).toBe(OLD);
  });
});
