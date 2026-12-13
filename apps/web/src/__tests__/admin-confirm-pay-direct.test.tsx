import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Engagement } from '@shared/schemas';
import en from '@/i18n/en.json';
import he from '@/i18n/he.json';
import { recordMethodFor } from '@/features/pay-direct/ConfirmDirectPayment';
import { buildEnrolledOfferingKey, buildPendingPaymentByKey } from '@/features/enrolment/lib/enrolled-offerings';
import { enrolmentFirstPaymentMinor } from '@/features/enrolment/lib/termFirstPayment';
import { EnrolmentClassSelectList } from '@/features/enrolment/components/EnrolmentClassSelectList';

/**
 * Owner, 13 Dec 2026: "I am the admin, I should be able to confirm, not upload a new one."
 * The studio sees the client's payment screenshot and confirms the payment; the Enrol dialog
 * shows a place waiting for payment instead of a bare "Already enrolled".
 */
describe('admin confirms a pay-direct payment', () => {
  it('starts the recorded method at the way the client paid', () => {
    expect(recordMethodFor('bit')).toBe('bit');
    expect(recordMethodFor('bank')).toBe('bank_transfer');
    expect(recordMethodFor('cash')).toBe('cash');
    expect(recordMethodFor('cheque')).toBeNull();
    expect(recordMethodFor(null)).toBeNull();
  });

  it('finds the enrolments waiting for payment by class and term', () => {
    const rows = [
      { id: 'a', offering_id: 'o1', season_id: 's1', status: 'pending_payment' },
      { id: 'b', offering_id: 'o2', season_id: 's1', status: 'active' },
    ] as Engagement[];
    const pending = buildPendingPaymentByKey(rows);
    expect(pending.get(buildEnrolledOfferingKey('o1', 's1'))?.id).toBe('a');
    expect(pending.has(buildEnrolledOfferingKey('o2', 's1'))).toBe(false);
  });

  it('fills in the first payment less discounts', () => {
    expect(enrolmentFirstPaymentMinor({ discount_minor: 2000, first_discount_minor: 1000 }, 22000)).toBe(19000);
    expect(enrolmentFirstPaymentMinor({}, null)).toBeUndefined();
  });

  it('shows "Waiting for payment" on a class the admin can still choose', () => {
    render(
      <EnrolmentClassSelectList
        classes={[{ id: 'o1', name: 'Class', season_id: 's1' }]}
        selectedClassId={null}
        onSelectClass={() => {}}
        getClassAvailability={() => ({
          alreadyEnrolled: true,
          ageEligible: true,
          selectable: true,
          eligible: false,
          waitingForPayment: true,
        })}
        classSeasonStartDate={() => null}
        renderClassDetails={(cls) => <span>{cls.name}</span>}
      />,
    );
    const option = screen.getByRole('option');
    expect(option.getAttribute('aria-disabled')).toBe('false');
    expect(option.textContent).toContain(en.pages.enrolment.waiting_for_payment_class);
    expect(option.textContent).not.toContain(en.pages.enrolment.already_enrolled_class);
  });

  it('has every new text in English and Hebrew', () => {
    for (const lang of [en, he]) {
      expect(lang.finance.record_payment.confirm_title).toBeTruthy();
      expect(lang.finance.record_payment.confirm_submit).toBeTruthy();
      expect(lang.finance.record_payment.confirm_success).toBeTruthy();
      expect(lang.pay_direct.studio.proof_sent).toContain('{{date}}');
      expect(lang.pay_direct.studio.way_chosen).toBeTruthy();
      expect(lang.pay_direct.studio.screenshot_alt).toBeTruthy();
      expect(lang.pay_direct.studio.confirmed).toBeTruthy();
      expect(lang.pages.enrol_pay.studio_title).toBeTruthy();
      expect(lang.pages.enrol_pay.studio_confirmed).toBeTruthy();
      expect(lang.pages.admin_enrol.waiting_for_payment).toContain('{{name}}');
      expect(lang.pages.admin_enrol.payment_confirmed).toContain('{{name}}');
    }
  });
});
