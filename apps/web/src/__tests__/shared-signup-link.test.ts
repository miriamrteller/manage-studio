// @vitest-environment jsdom
/**
 * Sign-up links already shared (WhatsApp Status, posts) open opalswift.com's main page, and
 * signing up itself is never sent away: website buttons, emails, private codes (owner, 1 Jan 2027).
 * Run: pnpm -C apps/web test shared-signup-link.test.ts
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openSharedLink } from '@/lib/openSharedLink';
import { FORM_PARAMS, sharedLinkHome } from '@/lib/sharedSignupLink';
import { PRIVATE_OFFER_PARAM } from '@shared/platformPlan';
import { NEWS_CONSENT_PARAM } from '@shared/signupLead';
import { continueSignupUrl } from '../../../../supabase/functions/_shared/signup-reminder';

const original = window.location;
const replace = vi.fn();

beforeEach(() => vi.stubEnv('VITE_APP_ROOT_DOMAIN', 'opalswift.com'));
afterEach(() => {
  vi.unstubAllEnvs();
  replace.mockReset();
  Object.defineProperty(window, 'location', { configurable: true, value: original });
});

function home(link: string, referrer = '') {
  const { pathname, search, hash } = new URL(link, 'https://app.opalswift.com');
  return sharedLinkHome({ pathname, search, hash, referrer });
}

describe('a shared sign-up link', () => {
  it.each([
    ['/signup', 'https://opalswift.com/'],
    ['/signup/', 'https://opalswift.com/'],
    ['/signup?from=status', 'https://opalswift.com/?from=status'],
    ['/signup?lang=he&from=Swap', 'https://opalswift.com/?lang=he&from=swap'],
    ['/signup?from=photographer', 'https://opalswift.com/?from=photographer'],
    ['/create-studio?from=status', 'https://opalswift.com/?from=status'],
    ['/create-studio?from=swap&lang=en', 'https://opalswift.com/?lang=en&from=swap'],
  ])('%s opens the main page with its tag', (link, to) => {
    expect(home(link)).toBe(to);
    expect(home(link, 'https://www.linkedin.com/')).toBe(to);
  });

  it('still does after the page loaded itself again, which makes it its own referrer', () => {
    expect(home('/signup?from=status', 'https://app.opalswift.com/signup?from=status')).toBe('https://opalswift.com/?from=status');
  });

  it('drops a bad tag or language, and only ever goes to opalswift.com', () => {
    expect(home('/signup?from=<script>&lang=//evil.example')).toBe('https://opalswift.com/');
  });
});

describe('the form still opens', () => {
  it.each([
    '/create-studio',
    '/create-studio?from=photographer',
    '/create-studio?from=newsletter',
    '/create-studio?from=status&start=1',
    '/create-studio?offer=ABC',
    '/signup?offer=ABC',
    '/create-studio?from=status&offer=ABC',
    '/create-studio?private=1',
    '/create-studio?news=en&token_hash=x&type=email',
    '/create-studio?from=status#access_token=x',
    '/signup?lang=en#email=a%40b.co&news=en',
    '/create-studio?from=status&lang=en#email=a%40b.co',
    '/login',
    '/',
  ])('%s', (link) => expect(home(link)).toBeNull());

  it('from the reminder email', () => {
    vi.stubEnv('APP_ROOT_DOMAIN', 'opalswift.com');
    const link = continueSignupUrl('a@b.co', 'he');
    expect(link).toContain('https://app.opalswift.com/signup?');
    expect(home(link)).toBeNull();
  });

  it('from a page of ours, whatever the tag; not from a look-alike', () => {
    expect(home('/signup', 'https://opalswift.com/')).toBeNull();
    expect(home('/create-studio?from=status', 'https://opalswift.com/')).toBeNull();
    expect(home('/signup', 'https://app.opalswift.com/login')).toBeNull();
    expect(home('/signup', 'https://notopalswift.com/')).not.toBeNull();
  });

  it('from every sign-up link on the website, even where the browser hides where it came from', () => {
    const root = resolve(__dirname, '../../../marketing');
    const files = [
      ...readdirSync(resolve(root, 'public')).filter((f) => /\.(html|js)$/.test(f)).map((f) => `public/${f}`),
      'server/blog-pages.js',
      'scripts/build-blog.mjs',
    ];
    const links = files.flatMap((f) =>
      [...readFileSync(resolve(root, f), 'utf8').matchAll(/https:\/\/app\.opalswift\.com(\/[a-z-]+[^"'`\s]*)/g)].map((m) => `${f} ${m[1]}`),
    );
    expect(links.length).toBeGreaterThan(40);
    expect(links.filter((l) => home(l.split(' ')[1].replaceAll('&amp;', '&')) !== null)).toEqual([]);
  });
});

describe('opening the app', () => {
  function open(link: string) {
    const url = new URL(link);
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { hostname: url.hostname, origin: url.origin, pathname: url.pathname, search: url.search, hash: url.hash, href: url.href, replace },
    });
    return openSharedLink();
  }

  it('leaves for the main page from app.opalswift.com only', () => {
    expect(open('https://app.opalswift.com/signup?from=status&lang=he')).toBe(true);
    expect(replace).toHaveBeenCalledExactlyOnceWith('https://opalswift.com/?lang=he&from=status');
    replace.mockReset();
    // A studio's own /signup is for its clients.
    expect(open('https://creativeballet.opalswift.com/signup?from=status')).toBe(false);
    expect(open('https://app.opalswift.com/create-studio?from=photographer')).toBe(false);
    expect(replace).not.toHaveBeenCalled();
  });

  it('runs before anything else, while ?lang= is still in the address, and draws nothing', () => {
    const main = readFileSync(resolve(__dirname, '../main.tsx'), 'utf8');
    expect(main.match(/^import .*$/m)?.[0]).toContain("from './lib/openSharedLink'");
    expect(main).toContain('if (rendered || leavingForWebsite) return');
  });

  it('knows the real names of the private code and the news tick', () => {
    expect(FORM_PARAMS).toEqual(expect.arrayContaining([PRIVATE_OFFER_PARAM, NEWS_CONSENT_PARAM]));
  });
});
