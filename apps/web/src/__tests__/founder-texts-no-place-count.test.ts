/**
 * founder-place-count-hidden (owner, 29 Dec 2026): a founder is never told how many founder places
 * there are. Guards every text a founder or a studio can see (the invitation email, sign-up, the
 * set-up steps and every other studio-facing text), in every language. Only the platform owner's
 * own page (platform_billing.*) may show the number.
 */
import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import he from '../i18n/he.json';
import copyEn from '../../../../packages/shared/src/i18n/copy-en.json';
import copyHe from '../../../../packages/shared/src/i18n/copy-he.json';
import { buildFounderInvitation } from '@shared/founderInvitation';

type Tree = { [k: string]: string | Tree };
function texts(tree: Tree, prefix = ''): Array<[string, string]> {
  return Object.entries(tree).flatMap(([k, v]) => (typeof v === 'string' ? [[prefix + k, v] as [string, string]] : texts(v, `${prefix}${k}.`)));
}
const founderFacing = ([key]: [string, string]) => /founder/i.test(key) && !key.startsWith('platform_billing.');
// A placeholder for the number of places, or a count of founder places written out.
const placeCount = /\{\{?\s*places\s*\}?\}|\d+\s*(founder\s+places|מקומות\s+(ה)?מייסדים)|one of .*founder places/i;

describe('founder-place-count-hidden', () => {
  it('no founder-facing app text states how many places there are', () => {
    for (const tree of [en, he] as unknown as Tree[]) {
      const bad = texts(tree).filter(founderFacing).filter(([, v]) => placeCount.test(v));
      expect(bad).toEqual([]);
    }
  });

  it('no email or server text for founders states how many places there are', () => {
    for (const tree of [copyEn, copyHe] as unknown as Tree[]) {
      const bad = texts(tree).filter(founderFacing).filter(([, v]) => placeCount.test(v));
      expect(bad).toEqual([]);
    }
  });

  it('the invitation email has no place count in it', () => {
    const email = buildFounderInvitation({
      code: 'FOUNDER-7K2M9Q', monthlyAgorot: 5_100, freeCall: true, lastDay: '2027-01-14',
      signUpUrl: 'https://x.test', senderDetails: 'OpalSwift', unsubscribeUrl: 'https://y.test',
    });
    for (const body of [email.subject, email.html, email.text]) expect(body).not.toMatch(placeCount);
  });
});
