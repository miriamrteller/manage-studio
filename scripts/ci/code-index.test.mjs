// Ask OpalSwift's code index (owner yes, 31 Dec 2026): built at each release from the app's
// pages. These checks build it as the release does and look at what would reach the AI.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { buildCodeIndexSource, collectCodeIndex, cutPieces, MAX_INDEX_BYTES, PIECE_CHARS } from '../build-code-index.mjs';
import { buildCodeIndexForRelease } from './deploy-functions.mjs';

const pieces = collectCodeIndex();

test('bug 31 Dec: the payment choice is in the index with every way it offers', () => {
  const choice = pieces.find((p) => p.part === 'Payment provider choice');
  assert.ok(choice, 'Payment provider choice missing');
  for (const words of ['YPay', 'record payments myself']) assert.ok(choice.code.includes(words), `${words} missing`);
  // Cards through Takbull have their own card on the same page.
  const cards = pieces.filter((p) => p.part.startsWith('Card payments settings card')).map((p) => p.code).join('');
  assert.ok(cards.includes('Takbull'), 'Takbull missing');
});

test('the rules behind the screens are in, prices and offers that are not public are not', () => {
  const parts = pieces.map((p) => p.part);
  assert.ok(parts.some((p) => p.startsWith('Rules: providerPairing')), 'which payment way needs what');
  assert.ok(parts.some((p) => p.startsWith('Server rules: enrol-reminders')), 'reminder timings');
  for (const left of ['Rules: platformPlan', 'Rules: freeCoupon', 'Rules: cardAccountCosts', 'Rules: database.types', 'Rules: legal/', 'Server rules: client-login', 'Server rules: rate-limit']) {
    assert.ok(!parts.some((p) => p.startsWith(left)), `${left} must stay out`);
  }
  for (const p of pieces.filter((x) => x.part.startsWith('Server rules'))) assert.ok(!/["'`]/.test(p.code), `${p.part}: numbers only`);
});

test('review 31 Dec: no piece ends inside a hidden-wording mark', () => {
  for (const p of pieces) {
    const marks = p.code.match(/[⟦⟧]/g) ?? [];
    for (let i = 0; i < marks.length; i++) assert.equal(marks[i], i % 2 === 0 ? '⟦' : '⟧', `${p.part}: mark cut open`);
    assert.equal(marks.length % 2, 0, `${p.part}: mark cut open`);
  }
  const long = `${'a'.repeat(PIECE_CHARS - 5)}⟦release:x|hidden words⟧ more`;
  const cut = cutPieces(long);
  assert.deepEqual(cut, [`${'a'.repeat(PIECE_CHARS - 5)}`, '⟦release:x|hidden words⟧ more']);
  assert.equal(cut.join(''), long);
});

test('only the app pages studios and their clients use, never the platform owner pages', () => {
  assert.ok(pieces.length > 100);
  for (const p of pieces) {
    if (!p.part.startsWith('Server rules')) assert.ok(p.pages.length > 0, p.part);
    assert.ok(!p.pages.some((path) => path.startsWith('/platform')), `${p.part} is a platform page`);
  }
});

test('no imports, comments or keys-looking text go in', () => {
  const secretish = /(sk-ant-|service_role|SUPABASE_SERVICE|ANTHROPIC_API_KEY|eyJhbGciOi|-----BEGIN)/;
  for (const p of pieces) {
    assert.ok(!/^import\s/m.test(p.code), `${p.part} has imports`);
    assert.ok(!secretish.test(p.code), `${p.part} has key-like text`);
  }
});

test('the packed index fits the function and unpacks to the same pieces', () => {
  const source = buildCodeIndexSource(pieces);
  const packed = source.match(/"([^"]*)"/)[1];
  assert.ok(packed.length < MAX_INDEX_BYTES);
  assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(packed, 'base64')).toString()), pieces);
});

test('the release still goes out when the index fails to build, with a warning', async () => {
  const logs = [];
  const ok = await buildCodeIndexForRelease({ build: () => { throw new Error('boom'); }, write: () => assert.fail('wrote'), log: (l) => logs.push(l) });
  assert.equal(ok, false);
  assert.match(logs[0], /::warning::.*boom/);
  const written = [];
  assert.equal(await buildCodeIndexForRelease({ build: () => 'x', write: (_f, s) => written.push(s), log: () => {} }), true);
  assert.deepEqual(written, ['x']);
});
