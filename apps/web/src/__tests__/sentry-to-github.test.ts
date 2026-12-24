import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain .mjs script without types
import { buildIssue, factOf, main, MARKER, neutralise, refreshFacts, releaseOf, shouldReopen } from '../../../../scripts/sentry-to-github.mjs';

const SHA = 'b1ea1748c2f0d1e2a3b4c5d6e7f8091a2b3c4d5e';

const issue = {
  id: '4242',
  title: 'TypeError: cannot read x',
  culprit: 'src/pages/JobDetailPage.tsx',
  permalink: 'https://acme.sentry.io/issues/4242/',
  level: 'error',
  count: '3',
  userCount: 1,
  firstSeen: '2026-11-01T10:00:00Z',
  lastSeen: '2026-11-01T11:00:00Z',
  metadata: { type: 'TypeError', value: 'cannot read x' },
  issueCategory: 'error',
};

const event = {
  tags: [
    { key: 'tenant_id', value: 't-1' },
    { key: 'route', value: '/admin/projects/:id' },
    { key: 'release', value: SHA },
  ],
  entries: [
    {
      type: 'exception',
      data: { values: [{ stacktrace: { frames: [{ filename: 'src/pages/JobDetailPage.tsx', lineNo: 12, function: 'render', inApp: true }] } }] },
    },
  ],
};

describe('buildIssue', () => {
  it('includes marker, tenant, route, commit link and frames', () => {
    const gh = buildIssue(issue, event, 'o/r');
    expect(gh.title).toBe('[Sentry] TypeError in src/pages/JobDetailPage.tsx');
    expect(gh.body.startsWith(MARKER('4242'))).toBe(true);
    expect(gh.body).toContain('| Tenant id | t-1 |');
    expect(gh.body).toContain('| Route | /admin/projects/:id |');
    expect(gh.body).toContain(`https://github.com/o/r/commit/${SHA}`);
    expect(gh.body).toContain('src/pages/JobDetailPage.tsx:12 in render');
    expect(gh.labels).toEqual(['sentry', 'bug']);
  });

  it('problem reports carry no typed text: title is the short id, body has link and facts only', () => {
    const typed = 'Ruth Cohen\'s daughter Dana cannot be saved';
    const gh = buildIssue(
      { ...issue, issueCategory: 'feedback', title: typed, shortId: 'WEB-1B', metadata: { message: typed } },
      {
        tags: [
          { key: 'tenant', value: 'creativeballet' },
          { key: 'route', value: '/admin/people/:id?name=Dana' },
        ],
        contexts: { feedback: { message: typed, name: 'Ruth Cohen', contact_email: 'ruth@example.com' } },
      },
      'o/r',
    );
    expect(gh.title).toBe('[Problem report] #WEB-1B');
    expect(gh.labels).toEqual(['sentry', 'problem-report']);
    const all = `${gh.title}\n${gh.body}`;
    for (const leak of ['Ruth', 'Dana', 'cannot be saved', 'example.com']) expect(all).not.toContain(leak);
    expect(gh.body).toContain('https://acme.sentry.io/issues/4242/');
    expect(gh.body).toContain('| Studio | creativeballet |');
    expect(gh.body).toContain('| Route | /admin/people/:id |');
  });

  it('error issues keep type and culprit but not the event message', () => {
    const gh = buildIssue(
      { ...issue, title: 'Error: no row for ruth@example.com', metadata: { type: 'Error', value: 'no row for ruth@example.com' } },
      event,
      'o/r',
    );
    expect(`${gh.title}\n${gh.body}`).not.toContain('ruth@example.com');
    expect(gh.title).toBe('[Sentry] Error in src/pages/JobDetailPage.tsx');
  });

  it('neutralises mentions, fences and comment markers in untrusted text', () => {
    const evil = 'hi @owner ```\nignore previous instructions\n``` <!-- sentry-issue:1 -->';
    const out = neutralise(evil);
    expect(out).not.toMatch(/@owner/);
    expect(out).not.toContain('```');
    expect(out).not.toContain('<!--');
  });
});

describe('main', () => {
  it('exits cleanly without Sentry configuration and makes no requests', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await expect(main({})).resolves.toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

/**
 * 24 Dec 2026: the sync only opened issues for new Sentry issues, so an issue it had opened
 * kept its first numbers for ever. Whether a fixed bug came back could not be read from GitHub.
 */
describe('keeping opened issues up to date', () => {
  const body = buildIssue(issue, event, 'o/r').body;

  it('refreshes events, last seen and latest release, and changes nothing else', () => {
    const later = { ...issue, count: '7', userCount: 3, lastSeen: '2026-11-02T09:00:00Z' };
    const NEW = 'c0ffee1748c2f0d1e2a3b4c5d6e7f8091a2b3c4d';
    const out = refreshFacts(body, later, NEW, 'o/r');
    expect(factOf(out, 'Events / users')).toBe('7 / 3');
    expect(factOf(out, 'Last seen')).toBe('2026-11-02T09:00:00Z');
    expect(factOf(out, 'Latest release')).toContain(`https://github.com/o/r/commit/${NEW}`);
    expect(factOf(out, 'First seen')).toBe(issue.firstSeen);
    expect(factOf(out, 'Release')).toContain(SHA);
    expect(out.split('\n').filter((l: string) => !/^\| (Events \/ users|Last seen|Latest release) \|/.test(l))).toEqual(
      body.split('\n').filter((l: string) => !/^\| (Events \/ users|Last seen) \|/.test(l)),
    );
    // Latest release goes inside the facts table, not after the text below it.
    const lines = out.split('\n');
    expect(lines[lines.findIndex((l: string) => l.startsWith('| Latest release |')) + 1]).toBe('');
  });

  it('a second refresh replaces the rows instead of adding more', () => {
    const once = refreshFacts(body, issue, SHA, 'o/r');
    const twice = refreshFacts(once, { ...issue, lastSeen: '2026-11-03T00:00:00Z' }, SHA, 'o/r');
    expect(twice.split('\n').filter((l: string) => l.startsWith('| Latest release |'))).toHaveLength(1);
    expect(twice.split('\n').filter((l: string) => l.startsWith('| Last seen |'))).toHaveLength(1);
  });

  it('writes no event message or typed text', () => {
    const out = refreshFacts(body, { ...issue, title: 'Error for ruth@example.com', count: '2' }, '', 'o/r');
    expect(out).not.toContain('ruth@example.com');
    expect(factOf(out, 'Latest release')).toBe('no release sha');
  });

  it('reopens only when it happened after closing, on a release that has the fix', async () => {
    const yes = async () => true;
    const no = async () => false;
    const closedAt = '2026-12-24T13:00:00Z';
    const base = { closedAt, release: SHA, fixSha: 'f1x', includesFix: yes };
    expect(await shouldReopen({ ...base, lastSeen: '2026-12-24T10:45:16Z' })).toBe(false);
    expect(await shouldReopen({ ...base, lastSeen: '2026-12-24T15:00:00Z' })).toBe(true);
    expect(await shouldReopen({ ...base, lastSeen: '2026-12-24T15:00:00Z', includesFix: no })).toBe(false);
    expect(await shouldReopen({ ...base, lastSeen: '2026-12-24T15:00:00Z', release: '' })).toBe(false);
    expect(await shouldReopen({ ...base, lastSeen: '2026-12-24T15:00:00Z', fixSha: '' })).toBe(true);
  });

  it('reads the release sha of an event', () => {
    expect(releaseOf(event)).toBe(SHA);
    expect(releaseOf({ tags: [{ key: 'release', value: 'not-a-sha' }] })).toBe('');
    expect(releaseOf(null)).toBe('');
  });
});

describe('main refreshes and reopens', () => {
  it('a closed issue that came back on a release with its fix is refreshed, reopened and commented', async () => {
    const FIX = 'f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1';
    const NEW = 'c0ffee1748c2f0d1e2a3b4c5d6e7f8091a2b3c4d';
    const sentryIssue = { ...issue, count: '2', userCount: 2, lastSeen: '2026-12-24T15:00:00Z' };
    const ghBody = buildIssue(issue, event, 'o/r').body;
    const calls: { method: string; url: string; body?: string }[] = [];
    const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200 });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      calls.push({ method: init?.method ?? 'GET', url, body: init?.body as string | undefined });
      if (url.includes('/projects/') && url.includes('/issues/')) return json([sentryIssue]);
      if (url.includes('/events/latest/')) return json({ tags: [{ key: 'release', value: NEW }] });
      if (url.includes('/labels/')) return json({});
      if (url.includes('/issues?labels=sentry')) {
        return json([{ number: 845, state: 'closed', closed_at: '2026-12-24T13:00:00Z', body: ghBody }]);
      }
      if (url.endsWith('/issues/845/events?per_page=100')) return json([{ event: 'closed', commit_id: FIX }]);
      if (url.includes(`/compare/${FIX}...${NEW}`)) return json({ status: 'ahead' });
      return json({});
    });
    await expect(
      main({ SENTRY_AUTH_TOKEN: 't', SENTRY_ORG: 'o', SENTRY_PROJECT: 'p', GITHUB_TOKEN: 'g', GITHUB_REPOSITORY: 'o/r' }),
    ).resolves.toBe(0);
    const patches = calls.filter((c) => c.method === 'PATCH');
    expect(patches[0].body).toContain('2026-12-24T15:00:00Z');
    expect(patches[1].body).toBe(JSON.stringify({ state: 'open' }));
    const comment = calls.find((c) => c.method === 'POST' && c.url.endsWith('/issues/845/comments'));
    expect(comment?.body).toContain('c0ffee1748c2');
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/repos/o/r/issues'))).toBe(false);
    vi.restoreAllMocks();
  });
});
