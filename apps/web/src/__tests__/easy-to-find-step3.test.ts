/**
 * Easy-to-find audit, step 3 (owner yes 24 Dec 2026): the client's page shows the enquiry that
 * became this client, read from the lead itself (one record, not a copy).
 */
import { describe, it, expect } from 'vitest';
import { enquiriesOf } from '@/features/people/components/PersonEnquiry';
import type { Lead } from '@/features/crm/services/leadService';

const lead = (id: string, account: string | null, project: string | null) =>
  ({ id, converted_account_id: account, converted_engagement_id: project }) as unknown as Lead;

describe("a client's enquiry", () => {
  const leads = [lead('a', 'acc-1', null), lead('b', null, 'job-1'), lead('c', 'acc-2', null), lead('d', null, null)];

  it('finds leads that became their family or one of their projects', () => {
    expect(enquiriesOf(leads, 'acc-1', ['job-1']).map((l) => l.id)).toEqual(['a', 'b']);
  });

  it('finds nothing for a client with no account and no projects', () => {
    expect(enquiriesOf(leads, null, [])).toEqual([]);
  });
});
