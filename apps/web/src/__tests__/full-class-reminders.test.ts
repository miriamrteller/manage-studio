/**
 * Full classes missed their messages (bug, 27 Dec 2026): run-class-reminders and the trial data
 * picked only classes with status 'active'. A class the studio marked Full got no morning reminder
 * and no "No class" notice, and a trial already booked in it dropped off the Leads page. A full
 * class still runs, so it is picked like any running class; it only takes no one new.
 * Run: pnpm -C apps/web test full-class-reminders
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RUNNING_CLASS_STATUSES } from '@shared/enrolmentStatuses';
import {
  classTrialStatus,
  waitlistOffers,
  type CapacityOffering,
  type TrialData,
  type TrialLead,
  type TrialRecord,
} from '../../../../supabase/functions/_shared/trial-booking.ts';

const functions = resolve(__dirname, '../../../../supabase/functions');
const read = (path: string) => readFileSync(resolve(functions, path), 'utf8');

/** The offerings query that starts at `marker` in `source`. */
function offeringsQuery(source: string, marker: string): string {
  const start = source.indexOf(marker);
  expect(start).toBeGreaterThan(-1);
  const from = source.indexOf('.from("offerings")', start);
  return source.slice(from, source.indexOf(';', from));
}

describe('a full class still gets its messages', () => {
  it('class reminders pick every running class, full included', () => {
    expect(RUNNING_CLASS_STATUSES).toContain('full');
    const query = offeringsQuery(read('run-class-reminders/index.ts'), 'async function runTenant');
    expect(query).toContain('.in("status", [...RUNNING_CLASS_STATUSES])');
    expect(query).not.toMatch(/\.eq\("status", "active"\)/);
  });

  it('trial data picks every running class, full included', () => {
    const query = offeringsQuery(read('_shared/trial-booking.ts'), 'export async function loadTrialData');
    expect(query).toContain('.in("status", [...RUNNING_CLASS_STATUSES])');
  });
});

const A = '11111111-1111-4111-8111-111111111111';
const fullClass: CapacityOffering = {
  id: A,
  name: 'Kita 1-2',
  day_of_week: 3,
  start_time: '17:15:00',
  end_time: '18:00:00',
  location: null,
  season_start: '2026-12-02',
  season_end: '2027-04-14',
  max_capacity: 10,
  marked_full: true,
};

function data(trials: TrialRecord[]): TrialData {
  return {
    tenantId: 't',
    config: { dates: [], class_question: 'c_cls', class_offerings: [A] },
    isOff: () => false,
    offerings: new Map([[A, fullClass]]),
    today: '2026-12-03',
    nowMinutes: 600,
    holdFrom: '2026-12-01T00:00:00Z',
    enrolled: [],
    people: [],
    accounts: [],
    trials,
    legacySigned: [],
  };
}

const lead = (id: string, over: Partial<TrialLead> = {}): TrialLead => ({
  id,
  email: `${id}@example.com`,
  answers: { c_cls: { value: ['0'] } },
  offering_id: null,
  stage: 'new',
  trial_requested_at: null,
  trial_waiver_evidence_id: null,
  ...over,
});

const trial = (over: Partial<TrialRecord>): TrialRecord => ({
  id: 'T1',
  lead_id: 'booked',
  offering_id: A,
  trial_date: '2026-12-09',
  sent_at: '2026-12-02T08:00:00Z',
  waitlist_at: null,
  offered_at: null,
  email: 'booked@example.com',
  signed: true,
  lost: false,
  ...over,
});

describe('a class marked Full keeps its booked trials and takes no one new', () => {
  it('a trial already booked stays booked, with its class time', () => {
    const status = classTrialStatus(data([trial({})]), lead('booked', { trial_waiver_evidence_id: 'w1' }), A);
    expect(status.state).toBe('booked');
    expect(status.startTime).toBe('17:15:00');
  });

  it('someone new is not offered a place, even with room by the numbers', () => {
    expect(classTrialStatus(data([]), lead('new'), A).state).toBe('full');
  });

  it('the waiting list is not offered a place while the class is marked Full', () => {
    const waiting = trial({ id: 'T2', lead_id: 'w', trial_date: null, sent_at: null, signed: false, waitlist_at: '2026-12-01T00:00:00Z' });
    expect(waitlistOffers(data([waiting]), new Map([['w', lead('w')]]))).toEqual([]);
  });
});
