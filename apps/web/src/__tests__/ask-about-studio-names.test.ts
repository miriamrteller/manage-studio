import { describe, expect, it } from 'vitest';
import { removeClientNames } from '@shared/studioLookups';

/**
 * "Ask OpalSwift about your studio": clients' names are swapped for "[person N]" in the
 * browser before a question is sent (best effort; the wording says what you type is sent).
 */
const people = [
  { id: 'p1', name: 'Maya Thornby' },
  { id: 'p2', name: 'Maya Pemberly' },
  { id: 'p3', name: 'Dana Levi' },
  { id: 'p4', name: 'Dina Shapiro' },
  { id: 'p5', name: 'מאיה כהן' },
  { id: 'p6', name: 'Noa Bat Sheva Mizrahi' },
];

describe('removeClientNames', () => {
  it('swaps a full name', () => {
    const r = removeClientNames('Did Maya Thornby pay yet?', people);
    expect(r.text).toBe('Did [person 1] pay yet?');
    expect(r.refs).toEqual([{ n: 1, typed: 'Maya Thornby', ids: ['p1'] }]);
  });

  it('a first name on its own can be more than one client', () => {
    const r = removeClientNames('did maya pay?', people);
    expect(r.text).toBe('did [person 1] pay?');
    expect(r.refs[0].ids).toEqual(['p1', 'p2']);
  });

  it('exact matches win over near ones, and small typos still match', () => {
    expect(removeClientNames('Has Dana paid', people).refs[0].ids).toEqual(['p3']);
    expect(removeClientNames('Has Dana Levy paid', people).refs[0].ids).toEqual(['p3']);
  });

  it("handles possessives and Hebrew prefix letters", () => {
    expect(removeClientNames("Maya Pemberly's phone", people).text).toBe('[person 1] phone');
    expect(removeClientNames('כמה למאיה כהן נשאר לשלם?', people).text).toBe('כמה [person 1] נשאר לשלם?');
    expect(removeClientNames('ומאיה כבר שילמה?', people).refs[0].ids).toEqual(['p5']);
  });

  it('first and last of a longer name', () => {
    expect(removeClientNames('Did Noa Mizrahi pay?', people).refs[0].ids).toEqual(['p6']);
  });

  it('never takes ordinary question words for names, and keeps numbers across questions', () => {
    const first = removeClientNames('Who owes me money this month?', people);
    expect(first.text).toBe('Who owes me money this month?');
    expect(first.refs).toEqual([]);
    const a = removeClientNames('Did Dana Levi pay?', people);
    const b = removeClientNames('And Maya Thornby? And Dana Levi?', people, a.refs);
    expect(b.text).toBe('And [person 2]? And [person 1]?');
  });

  it('leaves a name it does not know as typed (the wording says so)', () => {
    expect(removeClientNames('Did Mimi pay?', people).text).toBe('Did Mimi pay?');
  });
});
