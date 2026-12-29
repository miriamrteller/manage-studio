#!/usr/bin/env node
/**
 * Does each screen have the actions people look for there? (owner, 29 Dec 2026: a check on every
 * change to a screen that warns and never holds anything up.)
 *
 *   node scripts/ci/screen-actions.mjs               the whole app: every screen and what it lacks
 *   node scripts/ci/screen-actions.mjs <base-ref>    only what this change is about
 *     --summary <file>   add the result to a file (the GitHub run page)
 *
 * It ALWAYS ends well (exit 0), whatever it finds and even if it breaks.
 *
 * How it knows, with no list of screens to keep by hand:
 *  - the screens are the router's own admin and teacher pages, and a screen is made of the parts it
 *    shows, followed through the imports (the same readers as the app map, scripts/build-app-map.mjs);
 *  - a screen "shows clients" when one of its parts prints a client's name, and "shows payments"
 *    when it has any payment action;
 *  - an action is missing when at least MIN_OTHER_SCREENS other screens of that kind have it.
 * Only two things are written down here: what counts as each action (ACTIONS), and the actions
 * left out on purpose, each with why (ON_PURPOSE). Both are checked against the code too.
 *
 * What it can't see: an action shown only for some ways of working or only on a computer, one kept
 * in one part of a screen and missing in another, and whether a button is easy to spot. Those stay
 * with the drawing the owner approves.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { importsOf, routerComponents, src, stripComments } from '../build-app-map.mjs';

/** An action is expected on a screen once this many other screens of the same kind have it. */
export const MIN_OTHER_SCREENS = 2;

/**
 * What counts as each action: a part that does it (`parts`), or words in the code (`code`).
 * One action, whatever window a screen opens for it.
 */
export const ACTIONS = {
  client: {
    open_client: { name: "open the client's page", code: /\bpersonPagePath\(/ },
    ask_payment: { name: 'ask for a payment', parts: ['AskForPaymentDialog'] },
    record_payment: { name: 'record a payment', parts: ['RecordAnyPaymentForm', 'RecordPaymentModal', 'ManualPaymentDialog'] },
    email_client: { name: 'email the client', parts: ['EmailClientsDialog'] },
    call_or_whatsapp: { name: 'call or WhatsApp the client', parts: ['WhatsAppButton', 'ClientContactLine'], code: /`tel:/ },
  },
  payment: {
    receipt: { name: 'make or send the receipt', parts: ['PaymentReceiptBox'] },
    refund: { name: 'refund', parts: ['RefundPaymentModal', 'ManualPaymentDialog'] },
  },
};

/**
 * Left out on purpose: screen → action (or '*' for all of them) → why. Kept short: a screen that
 * only lists clients is fine once each line opens the client. An entry that no longer holds is
 * reported.
 */
const FROM_THE_CLIENT = "a list: the client's name opens their page, which has it";
export const ON_PURPOSE = {
  '/teach': { '*': "teachers don't see clients' contact details or payments; cash they take has its own note" },
  '/admin/import': { '*': "rows still being checked; the client's page has everything once they are in" },
  '/admin/people/families': { '*': 'each line opens the family, which has the actions' },
  '/admin/projects': { '*': 'each line opens the project, which has the actions' },
  '/admin/projects/quotes': { '*': 'each line opens the quote' },
  '/admin/projects/quotes/:id': {
    open_client: 'an accepted quote opens its project, which opens the client; before that they are a lead',
    ask_payment: 'nothing is owed until the quote is accepted, and accepting it asks for the payment',
    record_payment: 'nothing is owed until the quote is accepted',
  },
  '/admin/bookings/diary': { refund: '"Cancel and refund" does it there, with the booking (BookingExtras)' },
  '/admin/shop/studio': {
    ask_payment: 'orders are paid as they are placed',
    record_payment: 'orders are paid as they are placed',
    email_client: FROM_THE_CLIENT,
    call_or_whatsapp: FROM_THE_CLIENT,
  },
  '/admin/finance': {
    email_client: FROM_THE_CLIENT,
    refund: 'an overview; the payment itself is under Payments',
  },
  '/admin/finance/owed': { email_client: 'asking for the payment sends the email, with the link to pay' },
  '/admin/finance/payments': {
    ask_payment: 'these are already paid; Owed to you has it',
    email_client: FROM_THE_CLIENT,
    call_or_whatsapp: FROM_THE_CLIENT,
  },
  '/admin/finance/old-payments': {
    ask_payment: "from the studio's own sheets, already paid",
    record_payment: "from the studio's own sheets, already paid",
    email_client: FROM_THE_CLIENT,
    call_or_whatsapp: FROM_THE_CLIENT,
    refund: 'taken before OpalSwift, so given back outside it; the payment itself is under Payments',
  },
  '/admin/finance/receipts': {
    ask_payment: 'these are already paid; Owed to you has it',
    record_payment: 'these are already paid',
    email_client: FROM_THE_CLIENT,
    call_or_whatsapp: FROM_THE_CLIENT,
  },
  '/admin/finance/discounts': {
    ask_payment: FROM_THE_CLIENT,
    record_payment: FROM_THE_CLIENT,
    email_client: FROM_THE_CLIENT,
    call_or_whatsapp: FROM_THE_CLIENT,
  },
};

/** A name printed on the screen (`{row.payer_name}`), not a label's key or a value handed on. */
const NAME_SHOWN =
  /(?:(?<!<option[^>]*)>|\})\s*\{\[?(?:\w+\??\.)*(?:client_name|clientName|personName|person_name|payer_name|ordered_by_name|(?:lead|family|person|payer|student|s|p|c)\??\.(?:name|label))\b/;
/** …and the file knows which client it is (a product or a supplier has a name too). */
const KNOWS_CLIENT = /\b(?:person\??\.name|person_?id|student_?id|client_?id|lead_?id|famil(?:y|ies)|client_name|payer_name|person_name|personPagePath)\b/i;
export const showsClient = (text) => NAME_SHOWN.test(text) && KNOWS_CLIENT.test(text);
/** Building blocks that print whatever name they are given. */
const NOT_A_SCREEN_PART = /(?:^|\/)components\/ui\/|Combobox|\/demo\//;

/**
 * Shown for a moment after an action, not a record the screen is about: the receipt of a payment
 * just saved in the Record a payment window doesn't make every screen with that window a list of
 * payments, which would then lack a refund.
 */
const AFTER_AN_ACTION = new Set(['JustRecordedReceipt']);

const parts = new Map();
/** The parts a file shows: every component it uses in its JSX, with the file it comes from. */
function partsOf(file) {
  if (!parts.has(file)) {
    const text = stripComments(readFileSync(file, 'utf8'));
    const used = new Set([...text.matchAll(/<([A-Z]\w*)/g)].map((m) => m[1]));
    parts.set(
      file,
      importsOf(file).flatMap(({ file: target, names }) => names.filter((n) => used.has(n) && !AFTER_AN_ACTION.has(n)).map((name) => ({ name, file: target }))),
    );
  }
  return parts.get(file);
}

/** Every file a screen is made of, and the names of the parts it shows. */
function screenParts(start) {
  const files = new Set([start]);
  const names = new Set();
  for (const file of files) for (const part of partsOf(file)) {
    names.add(part.name);
    files.add(part.file);
  }
  return { files: [...files], names };
}

/** The studio's own screens, one per address in the router, record pages (/:id) on their own. */
export function screens() {
  const routerFile = join(src, 'router.tsx');
  const router = readFileSync(routerFile, 'utf8');
  const lazyFiles = routerComponents(routerFile, router);
  const out = new Map();
  for (const m of router.matchAll(/path: ["']((?:admin|teach)[^"']*)["'],\s*element: <(?:AdminRoute|TeacherRoute)><(\w+) \/>/g)) {
    const file = lazyFiles.get(m[2]);
    if (file && !m[1].startsWith('admin/dev')) out.set(`/${m[1]}`, file);
  }
  return out;
}

/** For every screen: which kinds of record it shows, the actions it has, and its files. */
export function readScreens() {
  const out = {};
  for (const [path, start] of screens()) {
    const { files, names } = screenParts(start);
    const code = files.map((f) => stripComments(readFileSync(f, 'utf8')));
    const has = Object.values(ACTIONS).flatMap((actions) =>
      Object.entries(actions)
        .filter(([, a]) => a.parts?.some((p) => names.has(p)) || (a.code && code.some((text) => a.code.test(text))))
        .map(([id]) => id),
    );
    const shows = [];
    if (files.some((f, i) => f.endsWith('.tsx') && !NOT_A_SCREEN_PART.test(f) && showsClient(code[i]))) shows.push('client');
    if (Object.keys(ACTIONS.payment).some((id) => has.includes(id))) shows.push('payment');
    out[path] = { shows, has, files: files.map((f) => relative(src, f).replaceAll('\\', '/')) };
  }
  return out;
}

/** What each screen lacks that at least MIN_OTHER_SCREENS other screens of its kind have. */
export function findGaps(all, { onPurpose = ON_PURPOSE, min = MIN_OTHER_SCREENS } = {}) {
  const gaps = [];
  for (const [kind, actions] of Object.entries(ACTIONS)) {
    const same = Object.entries(all).filter(([, s]) => s.shows.includes(kind));
    for (const [screen, s] of same) {
      for (const [action, { name }] of Object.entries(actions)) {
        if (s.has.includes(action) || onPurpose[screen]?.[action] || onPurpose[screen]?.['*']) continue;
        const elsewhere = same.filter(([, o]) => o.has.includes(action)).map(([path]) => path);
        if (elsewhere.length >= min) gaps.push({ screen, kind, action, name, elsewhere });
      }
    }
  }
  return gaps;
}

/** ON_PURPOSE lines that no longer hold: the screen is gone, or it has the action now. */
export function staleExceptions(all, onPurpose = ON_PURPOSE) {
  return Object.entries(onPurpose).flatMap(([screen, actions]) =>
    Object.keys(actions).filter((action) => !all[screen]?.shows.length || all[screen].has.includes(action)).map((action) => ({ screen, action })),
  );
}

/** Actions no screen has at all: the part was renamed, and the check no longer sees it. */
export function unseenActions(all) {
  const seen = new Set(Object.values(all).flatMap((s) => s.has));
  return Object.values(ACTIONS).flatMap((actions) => Object.keys(actions)).filter((id) => !seen.has(id));
}

/** Parts used on more screens than this are shared: a change to one is not about each screen. */
const SHARED_SCREENS = 3;

/**
 * What a change is about: actions a screen had and lost, gaps that are new, and gaps already there
 * on the screens it changes.
 */
export function compare(before, after, changedFiles, options) {
  const names = Object.fromEntries(Object.values(ACTIONS).flatMap((a) => Object.entries(a).map(([id, { name }]) => [id, name])));
  const lost = Object.entries(before).flatMap(([screen, s]) =>
    after[screen] ? s.has.filter((a) => !after[screen].has.includes(a)).map((action) => ({ screen, action, name: names[action] ?? action })) : [],
  );
  const key = (g) => `${g.screen} ${g.action}`;
  const lostKeys = new Set(lost.map(key));
  const old = new Set(findGaps(before, options).map(key));
  const gaps = findGaps(after, options).filter((g) => !lostKeys.has(key(g)));
  const reach = new Map();
  for (const s of Object.values(after)) for (const f of s.files) reach.set(f, (reach.get(f) ?? 0) + 1);
  const touched = (screen) => after[screen].files.some((f) => changedFiles.has(f) && reach.get(f) <= SHARED_SCREENS);
  return {
    lost,
    added: gaps.filter((g) => !old.has(key(g))),
    still: gaps.filter((g) => old.has(key(g)) && touched(g.screen)),
  };
}

/** "a, b and 3 more" */
const some = (list) => (list.length <= 3 ? list.join(', ') : `${list.slice(0, 3).join(', ')} and ${list.length - 3} more`);
const gapLine = (g) => `**${g.screen}** has no way to ${g.name}. ${some(g.elsewhere)} ${g.elsewhere.length === 1 ? 'has' : 'have'} it.`;

export function report({ lost = [], added = [], still = [], stale = [], unseen = [] }) {
  const out = [];
  const list = (title, lines) => lines.length && out.push(`**${title}**`, '', ...lines.map((l) => `- ${l}`), '');
  list('This change takes an action away', lost.map((g) => `**${g.screen}** could ${g.name} before, and can't now.`));
  list('New gaps', added.map(gapLine));
  list('Already missing', still.map(gapLine));
  list('No longer needed in ON_PURPOSE', stale.map((s) => `${s.screen}: ${s.action}`));
  list('No screen has these any more: was the part renamed? Update ACTIONS', unseen);
  if (out.length === 0) return '';
  return [
    '### Actions missing on a screen',
    '',
    'For information only: this never holds up a merge or a release.',
    '',
    ...out,
    'Add the action (show the owner where it goes first), or, if it is left out on purpose, add the screen to `ON_PURPOSE` in `scripts/ci/screen-actions.mjs` with why.',
  ].join('\n');
}

/** The same reading of the code as it was at `ref`, by this version of the check. */
function readScreensAt(ref) {
  const dir = mkdtempSync(join(tmpdir(), 'screen-actions-'));
  try {
    const tar = execFileSync('git', ['archive', ref, 'apps/web/src'], { maxBuffer: 1024 ** 3 });
    execFileSync('tar', ['-x', '-C', dir], { input: tar });
    mkdirSync(join(dir, 'scripts/ci'), { recursive: true });
    const here = fileURLToPath(import.meta.url);
    copyFileSync(here, join(dir, 'scripts/ci/screen-actions.mjs'));
    copyFileSync(join(dirname(here), '../build-app-map.mjs'), join(dir, 'scripts/build-app-map.mjs'));
    return JSON.parse(execFileSync(process.execPath, [join(dir, 'scripts/ci/screen-actions.mjs'), '--json'], { encoding: 'utf8', maxBuffer: 1024 ** 3 }));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function main(args) {
  if (args.includes('--json')) return void process.stdout.write(JSON.stringify(readScreens()));
  const summary = args.includes('--summary') ? args[args.indexOf('--summary') + 1] : null;
  const base = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--summary');
  const after = readScreens();
  const upkeep = { stale: staleExceptions(after), unseen: unseenActions(after) };
  if (!base) {
    for (const [path, s] of Object.entries(after)) if (s.shows.length) console.log(`${path}\n    has: ${s.has.join(', ') || 'none'}`);
    console.log(`\n${report({ still: findGaps(after), ...upkeep }) || 'Every screen has the actions its kind has.'}`);
    return;
  }
  const changed = execFileSync('git', ['diff', '--name-only', base, '--', 'apps/web/src'], { encoding: 'utf8' });
  const changedFiles = new Set(changed.split('\n').filter(Boolean).map((f) => f.replace('apps/web/src/', '')));
  const result = compare(readScreensAt(base), after, changedFiles);
  const text = report({ ...result, ...upkeep });
  console.log(text || 'No action is missing on the screens this changes.');
  if (process.env.GITHUB_ACTIONS) {
    for (const g of result.lost) console.log(`::warning title=Action taken away::${g.screen} can no longer ${g.name}.`);
    for (const g of [...result.added, ...result.still]) console.log(`::warning title=Action missing on a screen::${g.screen} has no way to ${g.name}.`);
  }
  if (summary && text) appendFileSync(summary, `${text}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    // Never holds anything up, even when it can't finish.
    console.log(`Screen actions check skipped: ${err.message}`);
  }
}
