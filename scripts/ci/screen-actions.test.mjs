import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ACTIONS, compare, findGaps, readScreens, report, showsClient, staleExceptions, unseenActions } from './screen-actions.mjs';

const screen = (has, { shows = ['client'], files = [] } = {}) => ({ shows, has, files });
const none = { onPurpose: {} };

test('an action two other screens of the kind have is missing here, one screen is not enough', () => {
  const all = { '/a': screen(['open_client', 'ask_payment']), '/b': screen(['open_client']), '/c': screen([]) };
  const gaps = findGaps(all, none);
  assert.deepEqual(gaps.map((g) => `${g.screen} ${g.action}`), ['/c open_client']);
  assert.deepEqual(gaps[0].elsewhere, ['/a', '/b']);
});

test('a screen that shows no client and no payment lacks nothing', () => {
  const all = { '/a': screen(['open_client']), '/b': screen(['open_client']), '/settings': screen([], { shows: [] }) };
  assert.deepEqual(findGaps(all, none), []);
});

test('an action left out on purpose is quiet, one by one or all at once', () => {
  const all = { '/a': screen(['open_client', 'ask_payment']), '/b': screen(['open_client', 'ask_payment']), '/c': screen([]) };
  assert.deepEqual(findGaps(all, { onPurpose: { '/c': { open_client: 'why' } } }).map((g) => g.action), ['ask_payment']);
  assert.deepEqual(findGaps(all, { onPurpose: { '/c': { '*': 'why' } } }), []);
});

test('an exception is reported once the screen has the action, or is gone', () => {
  const all = { '/a': screen(['open_client']) };
  const stale = staleExceptions(all, { '/a': { open_client: 'why', ask_payment: 'why' }, '/gone': { '*': 'why' } });
  assert.deepEqual(stale, [{ screen: '/a', action: 'open_client' }, { screen: '/gone', action: '*' }]);
});

test('a change that takes an action away says so once, and never as a gap too', () => {
  const before = { '/a': screen(['open_client']), '/b': screen(['open_client']), '/c': screen(['open_client'], { files: ['c.tsx'] }) };
  const after = { ...before, '/c': screen([], { files: ['c.tsx'] }) };
  const r = compare(before, after, new Set(['c.tsx']), none);
  assert.deepEqual(r.lost.map((g) => `${g.screen} ${g.action}`), ['/c open_client']);
  assert.deepEqual([r.added, r.still], [[], []]);
  assert.match(report(r), /takes an action away[\s\S]*\*\*\/c\*\* could open the client's page before/);
});

test('a new screen without the action is a new gap', () => {
  const before = { '/a': screen(['open_client']), '/b': screen(['open_client']) };
  const r = compare(before, { ...before, '/new': screen([], { files: ['new.tsx'] }) }, new Set(['new.tsx']), none);
  assert.deepEqual(r.added.map((g) => g.screen), ['/new']);
});

test('old gaps show only for the screens being changed, not for a part shared by many', () => {
  const files = ['shared.tsx'];
  const all = {
    '/a': screen(['open_client'], { files }), '/b': screen(['open_client'], { files }),
    '/c': screen([], { files: ['shared.tsx', 'c.tsx'] }), '/d': screen([], { files }),
  };
  assert.deepEqual(compare(all, all, new Set(['shared.tsx']), none).still, []);
  assert.deepEqual(compare(all, all, new Set(['c.tsx']), none).still.map((g) => g.screen), ['/c']);
});

test('nothing missing: nothing is written', () => assert.equal(report({}), ''));

test("a client's name on the screen counts; labels, choices and products don't", () => {
  assert.ok(showsClient('const id = row.person_id; <td>{row.payer_name}</td>'));
  assert.ok(showsClient("<span>{r.person?.name ?? ''}</span>"), 'a receipt knows whose it is');
  assert.ok(showsClient('<h1>\n {family.name ?? <i>{t("x")}</i>}</h1>; useFamily(id)'));
  assert.ok(!showsClient("person_id; <th>{t('form.person.name')}</th>"));
  assert.ok(!showsClient('student_id; <option key={s.id} value={s.id}>{s.name}</option>'));
  assert.ok(!showsClient('const product_id = p.id; <td>{p.name}</td>'));
});

test('an action no screen has any more is reported: its part was renamed', () => {
  const ids = Object.values(ACTIONS).flatMap((a) => Object.keys(a));
  assert.deepEqual(unseenActions({ '/a': screen(ids) }), []);
  assert.deepEqual(unseenActions({ '/a': screen(ids.slice(1)) }), [ids[0]]);
  assert.match(report({ unseen: ['receipt'] }), /was the part renamed/);
});

// The real app is only read here, never judged: what it finds must not hold up a merge.
test('it reads the real screens', () => {
  const app = readScreens();
  assert.ok(Object.values(app).some((s) => s.shows.includes('client') && s.has.length > 0));
});

test('whatever goes wrong, it ends well', () => {
  const script = fileURLToPath(new URL('./screen-actions.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [script, 'no-such-branch'], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /skipped/);
});
