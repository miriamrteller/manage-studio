import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { QUESTIONS, unanswered } from './pr-questions.mjs';

const template = readFileSync(new URL('../../.github/PULL_REQUEST_TEMPLATE.md', import.meta.url), 'utf8');
const answered = QUESTIONS.reduce((t, q) => t.replace(new RegExp(`(\\*\\*${q}\\*\\*[^\\n]*:)`), '$1 None: only wording.'), template);

test('the template asks all six, and unanswered it stops', () => {
  assert.deepEqual(unanswered(template), QUESTIONS);
  assert.deepEqual(unanswered(''), QUESTIONS);
  assert.deepEqual(unanswered(null), QUESTIONS);
});
test('answered, it passes, also with Windows line ends and answers on the next line', () => {
  assert.deepEqual(unanswered(answered), []);
  assert.deepEqual(unanswered(answered.replace(/\n/g, '\r\n')), []);
  assert.deepEqual(unanswered(answered.replace('pixels', '').replace(': None: only wording.', ':\n  A second press finds the first one by its key.')), []);
});
test('an answer after an empty line, or as a list, counts', () => {
  assert.deepEqual(unanswered(answered.replace('None: only wording.', '\n\n  - **Charges:** kept once by a unique key.\n  - **Emails:** the same.')), []);
});
test('an empty word is not an answer', () => {
  for (const w of ['yes', 'n/a', 'N/A.', 'none', 'done', 'TBD', '-']) assert.deepEqual(unanswered(answered.replace('None: only wording.', w)), ['Twice'], w);
});
test('a hint left in a comment is not an answer', () => {
  assert.deepEqual(unanswered(answered.replace('None: only wording.', '<!-- say something -->')), ['Twice']);
});
