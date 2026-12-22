import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Code standards that only move one way: screens stop calling the database themselves,
 * and every switched-off effect check says why.
 */
const SRC = resolve(__dirname, '..');

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'demo' ? [] : files(path, ext);
    return ext.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

const DATABASE_CALL = /\bsupabase\s*\.\s*(from|rpc|storage|functions)\b/;

/**
 * Screens that still call the database directly. A screen reads and saves through a
 * service or hook (e.g. services/tenantSettings.ts). This list only shrinks: take a file
 * off when you move its calls, and never add one.
 */
const SCREENS_STILL_CALLING_THE_DATABASE = [
  'components/DevStudioPicker.tsx',
  'components/billing/PlanPaymentBanner.tsx',
  'components/legal/DataExportButton.tsx',
  'components/legal/LegalPackPanel.tsx',
  'components/legal/MfaChallengeGate.tsx',
  'components/legal/PlatformAccessLog.tsx',
  'components/shared/ChangeLoginEmail.tsx',
  'contexts/LanguageContext.tsx',
  'features/auth/components/SetPasswordPrompt.tsx',
  'features/client-actions/TrialForNewClient.tsx',
  'features/crm/components/InquiryForm.tsx',
  'features/crm/components/SendFormSection.tsx',
  'features/enrolment/components/ClassCouponBox.tsx',
  'features/enrolment/components/EnrolmentCheckoutShells.tsx',
  'features/enrolment/components/EnrolmentPaymentForm.tsx',
  'features/enrolment/components/GrowPaymentShell.tsx',
  'features/enrolment/components/TakbullBitButton.tsx',
  'features/enrolment/components/TakbullPaymentShell.tsx',
  'features/enrolment/components/WaiverStep.tsx',
  'features/finance-admin/components/DocumentsNotIssuedCard.tsx',
  'features/finance-admin/components/FinanceCharts.tsx',
  'features/finance-admin/components/FinanceHub.tsx',
  'features/finance/components/CardLinkButton.tsx',
  'features/finance/components/FinanceHealthCard.tsx',
  'features/finance/components/MonthlyPlanSection.tsx',
  'features/finance/components/RecordAnyPaymentForm.tsx',
  'features/finance/components/RecordPaymentModal.tsx',
  'features/finance/components/RefundPaymentModal.tsx',
  'features/jobs/components/JobPaymentsPanel.tsx',
  'features/people/components/PersonSignedForms.tsx',
  'features/platform/components/OperatorOnboardingWizard.tsx',
  'features/platform/components/PlatformBilling.tsx',
  'features/quotes/components/AcceptedQuotePanel.tsx',
  'features/scheduling/components/BookForClientPanel.tsx',
  'features/scheduling/components/ShootRequestForm.tsx',
  'features/settings/components/BrandingSettingsForm.tsx',
  'features/settings/components/BusinessSettings.tsx',
  'features/settings/components/ClassDiscountSettings.tsx',
  'features/settings/components/ClientDiscountsAndCoupons.tsx',
  'features/settings/components/CustomDomainSettings.tsx',
  'features/settings/components/GrowSettingsForm.tsx',
  'features/settings/components/GrowWebhookKeyPanel.tsx',
  'features/settings/components/IcountSettingsForm.tsx',
  'features/settings/components/Invoice4uSettingsForm.tsx',
  'features/settings/components/InvoicingSettingsForm.tsx',
  'features/settings/components/InvoicingToggleForm.tsx',
  'features/settings/components/LeadDigestSetting.tsx',
  'features/settings/components/LegalLinksSettingsForm.tsx',
  'features/settings/components/LocaleSettingsForm.tsx',
  'features/settings/components/OfflinePaymentsSettingsForm.tsx',
  'features/settings/components/PaymentSettingsForm.tsx',
  'features/settings/components/PlanCardTestingForm.tsx',
  'features/settings/components/SchoolProfileForm.tsx',
  'features/settings/components/StudioFeatureSettings.tsx',
  'features/settings/components/TakbullOpenAccountForm.tsx',
  'features/settings/components/TakbullTestingForm.tsx',
  'features/settings/components/TermPricingSetting.tsx',
  'features/settings/components/YpaySettingsForm.tsx',
  'features/teachers/components/TeachersList.tsx',
  'features/waivers/components/SignedDetailsDialog.tsx',
  'features/whats-new/EarlyFeaturesSetting.tsx',
  'pages/EnrolCompletePage.tsx',
  'pages/EnrolReturnPage.tsx',
  'pages/FinanceWalkthroughPage.tsx',
  'pages/NamedFormPage.tsx',
  'pages/UnsubscribePage.tsx',
];

describe('screens and the database', () => {
  const screens = files(SRC, /\.tsx$/).map((path) => ({
    file: relative(SRC, path),
    calls: DATABASE_CALL.test(readFileSync(path, 'utf8')),
  }));

  it('no new screen calls the database directly', () => {
    const newOnes = screens
      .filter((s) => s.calls && !SCREENS_STILL_CALLING_THE_DATABASE.includes(s.file))
      .map((s) => s.file);
    expect(newOnes).toEqual([]);
  });

  it('the list holds only screens that still call it (take moved ones off)', () => {
    const calling = new Set(screens.filter((s) => s.calls).map((s) => s.file));
    expect(SCREENS_STILL_CALLING_THE_DATABASE.filter((file) => !calling.has(file))).toEqual([]);
  });
});

describe('switched-off effect checks', () => {
  const DISABLE = 'eslint-disable-next-line react-hooks/exhaustive-deps';

  it('each one says why, after "--"', () => {
    const silent = files(SRC, /\.tsx?$/).flatMap((path) =>
      readFileSync(path, 'utf8')
        .split('\n')
        .map((line, i) => ({ line, at: `${relative(SRC, path)}:${i + 1}` }))
        .filter(({ line }) => line.includes(DISABLE) && !/--\s*\S/.test(line.split(DISABLE)[1] ?? ''))
        .map(({ at }) => at),
    );
    expect(silent).toEqual([]);
  });
});
