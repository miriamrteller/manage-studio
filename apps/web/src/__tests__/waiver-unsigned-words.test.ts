/**
 * Found on 30 Dec 2026: after paying, the enrolment page said "if the form is not signed within 7
 * days your enrolment will be automatically cancelled and a full refund issued". The nightly job
 * keeps a paid place and refunds nothing, so no screen may say otherwise.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';
import danceEn from '@/i18n/verticals/dance.en.json';
import danceHe from '@/i18n/verticals/dance.he.json';

const JOB = readFileSync(resolve(__dirname, '../../../../supabase/functions/send-waiver-reminder/index.ts'), 'utf8');

it('the nightly job keeps a paid place whose form is missing, and gives no money back', () => {
  expect(JOB).toMatch(/if \(paidPayment\) \{[\s\S]{0,400}status: "active", waiver_deadline: null/);
  expect(JOB).not.toMatch(/process-refund|refundPayment|issueRefund/);
});

it('and that is what the enrolment pages say, in both languages and in each trade\'s own words', () => {
  const lines = [
    ...[en, he].map((words) => words.pages.enrol_complete.cancelled_body),
    ...[en, he, danceEn, danceHe].flatMap((words) => [words.pages.enrolment.pending_waiver_legal_notice, words.pages.enrolment.guest_waiver_point_auto_cancel]),
  ];
  expect(lines).toHaveLength(10);
  expect(lines.filter((text) => /automatically cancelled|refund (has been )?issued|תבוטל אוטומטית|החזר מלא|הוחזר/.test(text))).toEqual([]);
  for (const words of [en, danceEn]) expect(words.pages.enrolment.pending_waiver_legal_notice).toMatch(/A paid place is not cancelled for a missing (form|health declaration)\.$/);
  for (const words of [he, danceHe]) expect(words.pages.enrolment.pending_waiver_legal_notice).toMatch(/מקום ששולם לא מבוטל בגלל (טופס חסר|הצהרת בריאות חסרה)\.$/);
});
