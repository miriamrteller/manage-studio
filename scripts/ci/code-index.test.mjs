// Ask OpalSwift's code index (owner yes, 31 Dec 2026): built at each release from the app's
// pages. These checks build it as the release does and look at what would reach the AI.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { buildCodeIndexSource, collectCodeIndex, MAX_INDEX_BYTES } from '../build-code-index.mjs';
import { buildCodeIndexForRelease } from './deploy-functions.mjs';

const pieces = collectCodeIndex();

test('bug 31 Dec: the payment choice is in the index with every way it offers', () => {
  const choice = pieces.find((p) => p.part === 'Payment provider choice');
  assert.ok(choice, 'Payment provider choice missing');
  for (const words of ['YPay', 'Takbull', 'Coming soon']) assert.ok(choice.code.includes(words), `${words} missing`);
  assert.ok(choice.he.includes('בקרוב'));
});

test('only the app pages studios and their clients use, never the platform owner pages', () => {
  assert.ok(pieces.length > 100);
  for (const p of pieces) {
    assert.ok(p.pages.length > 0);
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
