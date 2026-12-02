/**
 * Free trials sent by the studio (owner, 2 Dec 2026): the next meeting, places,
 * the waiting list, and no trial for a girl already enrolled or who already had one.
 * Run: pnpm -C apps/web test trial-booking
 */
import { describe, expect, it } from 'vitest';
import {
  classTrialStatus,
  interestedClasses,
  leadTrialSummary,
  nextMeeting,
  placesLeft,
  waitlistOffers,
  type CapacityOffering,
  type TrialData,
  type TrialLead,
  type TrialRecord,
} from '../../../../supabase/functions/_shared/trial-booking.ts';
import { classOptionLabel, trialOfferingIds } from '../../../../supabase/functions/_shared/trial-reminders.ts';
import { trialNote } from '@/features/client-actions/SendTrialDialog';
import { trialSuggestions } from '@/features/client-actions/trialService';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

// Wednesdays (day 3), 17:15, from 16 Dec 2026.
const offering = (id: string, max: number | null): CapacityOffering => ({
  id,
  name: id === A ? 'Kita 1-2' : 'Kita 3-5',
  day_of_week: 3,
  start_time: '17:15:00',
  end_time: '18:00:00',
  location: null,
  season_start: '2026-12-02',
  season_end: '2027-04-14',
  max_capacity: max,
});

const config = { dates: [], class_question: 'c_cls', class_offerings: [A, B] };

function data(over: Partial<TrialData> = {}): TrialData {
  return {
    tenantId: 't',
    config,
    isOff: (d) => d === '2026-12-09',
    offerings: new Map([
      [A, offering(A, 2)],
      [B, offering(B, null)],
    ]),
    today: '2026-12-03',
    nowMinutes: 600,
    holdFrom: '2026-12-01T00:00:00Z',
    enrolled: [],
    people: [],
    accounts: [],
    trials: [],
    legacySigned: [],
    ...over,
  };
}

const lead = (over: Partial<TrialLead> = {}): TrialLead => ({
  id: 'L1',
  email: 'dana@example.com',
  answers: { c_cls: { value: ['0'] } },
  offering_id: null,
  stage: 'new',
  trial_requested_at: null,
  trial_waiver_evidence_id: null,
  ...over,
});

const row = (over: Partial<TrialRecord>): TrialRecord => ({
  id: 'T',
  lead_id: 'L9',
  offering_id: A,
  trial_date: '2026-12-16',
  sent_at: '2026-12-03T08:00:00Z',
  waitlist_at: null,
  offered_at: null,
  email: 'other@example.com',
  signed: false,
  lost: false,
  ...over,
});

describe('next meeting', () => {
  it('skips days off and today once the class is less than an hour away', () => {
    const o = offering(A, 2);
    expect(nextMeeting(o, '2026-12-03', 600, (d) => d === '2026-12-09')?.date).toBe('2026-12-16');
    expect(nextMeeting(o, '2026-12-16', 15 * 60, () => false)?.date).toBe('2026-12-16');
    expect(nextMeeting(o, '2026-12-16', 16 * 60 + 30, () => false)?.date).toBe('2026-12-23');
  });
  it('counts places: the limit less enrolled and trials that day; no limit = null', () => {
    expect(placesLeft(10, 7, 2)).toBe(1);
    expect(placesLeft(null, 7, 2)).toBeNull();
  });
});

describe('a lead and its classes', () => {
  it('reads one or several classes from the answer, and the lead class', () => {
    expect(trialOfferingIds(config, { c_cls: { value: ['1', '0', '1'] } })).toEqual([B, A]);
    expect(trialOfferingIds(config, { c_cls: { value: '1' } })).toEqual([B]);
    expect(interestedClasses(config, { answers: {}, offering_id: B })).toEqual([B]);
  });
  it('names the class as the form does', () => {
    const form = { custom: [{ id: 'cls', options: [{ en: 'Grades 1–2', he: 'כיתות א׳–ב׳' }, { en: 'Grades 3–5' }] }] };
    expect(classOptionLabel(form, config, B)).toEqual({ en: 'Grades 3–5', he: 'Grades 3–5' });
    expect(classOptionLabel(form, config, 'x')).toBeNull();
  });
  it('offers the next meeting with a place', () => {
    const s = classTrialStatus(data(), lead(), A);
    expect(s).toMatchObject({ state: 'available', date: '2026-12-16', placesLeft: 2 });
  });
  it('is full when enrolled students and held trials fill the class', () => {
    const d = data({
      enrolled: [{ personId: 'p1', offeringId: A }],
      trials: [row({}), row({ id: 'T2', lead_id: 'L8', sent_at: '2026-11-01T00:00:00Z' })],
    });
    // One enrolled + one fresh unsigned link = full; the old unsigned link no longer holds a place.
    expect(classTrialStatus(d, lead(), A)).toMatchObject({ state: 'full', placesLeft: 0 });
  });
  it('shows a sent link, then booked once signed', () => {
    const d = data({ trials: [row({ id: 'T1', lead_id: 'L1' })] });
    expect(classTrialStatus(d, lead(), A)).toMatchObject({ state: 'sent', trialId: 'T1', date: '2026-12-16' });
    expect(classTrialStatus(d, lead({ trial_waiver_evidence_id: 'e' }), A).state).toBe('booked');
  });
  it('never offers a class the family is enrolled in, or already tried', () => {
    const enrolled = data({
      people: [
        { id: 'mum', email: 'Dana@example.com', account_id: 'acc' },
        { id: 'kid', email: null, account_id: 'acc' },
      ],
      enrolled: [{ personId: 'kid', offeringId: A }],
    });
    expect(classTrialStatus(enrolled, lead(), A).state).toBe('enrolled');
    expect(classTrialStatus(enrolled, lead(), B).state).toBe('available');
    const tried = data({
      trials: [row({ lead_id: 'L5', email: 'dana@example.com', signed: true, trial_date: '2026-12-02' })],
    });
    expect(classTrialStatus(tried, lead(), A).state).toBe('tried');
    const legacy = data({
      legacySigned: [{ id: 'L0', email: 'dana@example.com', answers: { c_cls: { value: '1' } }, offering_id: null, trial_requested_at: '2026-12-01T10:00:00Z' }],
    });
    expect(classTrialStatus(legacy, lead(), B).state).toBe('tried');
  });
  it('hides the trial button when every class she asked about is enrolled or tried', () => {
    const d = data({ trials: [row({ lead_id: 'L5', email: 'dana@example.com', signed: true, trial_date: '2026-12-02' })] });
    expect(leadTrialSummary(d, lead()).canSend).toBe(false);
    expect(leadTrialSummary(data(), lead()).canSend).toBe(true);
    expect(leadTrialSummary(data(), lead({ email: null })).canSend).toBe(false);
    expect(trialSuggestions(leadTrialSummary(data(), lead()))).toEqual([A]);
  });
});

describe('waiting list', () => {
  it('offers places to the first in line only, while there are places', () => {
    const d = data({
      enrolled: [{ personId: 'p1', offeringId: A }],
      trials: [
        row({ id: 'W2', lead_id: 'L2', trial_date: null, sent_at: null, waitlist_at: '2026-12-02T10:00:00Z' }),
        row({ id: 'W1', lead_id: 'L1', trial_date: null, sent_at: null, waitlist_at: '2026-12-01T10:00:00Z' }),
      ],
    });
    const leads = new Map([
      ['L1', lead({ id: 'L1' })],
      ['L2', lead({ id: 'L2', email: 'two@example.com' })],
    ]);
    expect(classTrialStatus(d, leads.get('L1')!, A).state).toBe('waitlisted');
    const offers = waitlistOffers(d, leads);
    expect(offers.map((o) => [o.trial.id, o.date])).toEqual([['W1', '2026-12-16']]);
  });
});

describe('the class cards in Send trial link', () => {
  const t = ((key: string, o?: Record<string, unknown>) => `${key}${o ? JSON.stringify(o) : ''}`) as never;
  it('says what sending would do', () => {
    const base = { offeringId: A, startTime: null, endTime: null, trialId: null };
    expect(trialNote({ ...base, state: 'available', date: '2026-12-16', placesLeft: 3 }, t, 'en')).toBe(
      'client_actions.trial.note_places{"day":"Wed 16 Dec","count":3}',
    );
    expect(trialNote({ ...base, state: 'full', date: '2026-12-16', placesLeft: 0 }, t, 'en')).toContain('note_full');
    expect(trialNote({ ...base, state: 'enrolled', date: null, placesLeft: null }, t, 'en')).toBe('client_actions.trial.note_enrolled');
  });
});
