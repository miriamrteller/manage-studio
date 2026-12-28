import { useEffect, useState } from 'react';
import { billingStatusLabel, memberRoleLabel } from '@/lib/recordLabels';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { useWorkModes } from '@/hooks/useWorkModes';
import { useJobs } from '@/features/jobs/hooks/useJobs';
import { PersonProjects } from '@/features/people/components/PersonProjects';
import { PersonEnquiry } from '@/features/people/components/PersonEnquiry';
import { PersonEmails } from '@/features/people/components/PersonEmails';
import { useOwed } from '@/features/finance-admin/hooks/useOwed';
import { PersonSignedForms } from '@/features/people/components/PersonSignedForms';
import { NEW_SHOOT_PATH, newShootState } from '@/features/jobs/lib/newShootRoute';
import { Button } from '@/components/ui/button';
import { PersonForm } from '@/features/people/components/PersonForm';
import { PersonService } from '@/features/people/service';
import { FamilyService } from '@/features/families/service';
import { refreshFamilyCaches } from '@/features/families/lib/invalidateFamilyCaches';
import { useTenant } from '@/hooks/useTenant';
import { useQueryClient } from '@tanstack/react-query';
import { useStudentDetail } from '../hooks/useStudentDetail';
import { AdminEnrolStudentModal } from '@/features/enrolment/components/AdminEnrolStudentModal';
import { resolveGuardianEmail } from '@/features/enrolment/lib/resolveGuardianEmail';
import { formatPersonAgeLabel, formatPersonDateOfBirthDisplay } from '@/lib/personAge';
import { EnrolmentRowActions, canCancelActiveEnrolment, canShowCancelEnrolment } from './EnrolmentRowActions';
import { AgeReviewAdminPanel } from './AgeReviewAdminPanel';
import { CancelEnrolmentDialog } from './CancelEnrolmentDialog';
import { formatAgeRange } from '@/features/enrolment/lib/check-requirements';
import { ConfirmDirectPayment, PendingPaymentPrompt } from '@/features/pay-direct/ConfirmDirectPayment';
import { engagementDiscountFromRow, hasDiscount, parseDiscountLines, savedEnrolmentFirstPayment, savedEnrolmentMonthlyPayment } from '@shared/classCharge';
import { parseTermPriceSnapshot } from '@shared/termPricing';
import { MonthlyPlanSection } from '@/features/finance/components/MonthlyPlanSection';
import { ClassDiscountLines } from '@/features/enrolment/components/ClassDiscountLines';
import { RefundPaymentModal } from '@/features/finance/components/RefundPaymentModal';
import { PaymentReceiptBox } from '@/features/receipts/PaymentReceiptBox';
import { formatCalendarDay, formatCurrency, localeFor } from '@shared/format';
import { formatSavedCard } from '../lib/studentBillingAccount';
import { invalidateAfterOfflinePayment } from '../lib/offlinePaymentCaches';
import { PersonClassCards } from '@/features/class-cards/components/PersonClassCards';
import { personPagePath } from '@/features/people/lib/personPagePath';
import { PersonBookings } from './PersonBookings';
import { ClientOwesBox } from '@/features/finance-admin/components/ClientOwesBox';
import { OwedItemRow } from '@/features/finance-admin/components/OwedItemRow';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { DeleteClientDialog } from '@/features/people/components/DeleteClientDialog';
import { ClientActions } from '@/features/client-actions/ClientActions';
import { ClientCameFromSection } from '@/features/client-sources/ClientCameFromSection';
import { OwnColumnsSection } from '@/features/own-columns/OwnColumnsSection';
import { JoinedRowsSection } from '@/features/students/import/JoinedRowsSection';
import { friendlyError } from '@/lib/userError';
import { ageAt } from '@shared/age';
import { currencyOf } from '@shared/currency';

import { queryKeys } from '@/lib/queryKeys';
import { refreshClientLists } from '@/lib/clientLists';
interface StudentSlideOverProps {
  personId: string;
  highlightEngagementId?: string | null;
  onClose: () => void;
  /** 'page': the person's own page (/admin/people/:personId), not a panel over the list. */
  variant?: 'panel' | 'page';
}

interface CancelTarget {
  engagementId: string;
  className: string;
  active: boolean;
}

/**
 * StudentSlideOver: Full detail panel sliding in from the right.
 * Shows student info, enrolments, guardian/family, notification preferences,
 * and billing accounts found via enrolments.
 */
export function StudentSlideOver({
  personId,
  highlightEngagementId = null,
  onClose,
  variant = 'panel',
}: StudentSlideOverProps) {
  const asPage = variant === 'page';
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  // What the page shows follows "How do clients work with you?" (owner, 13 Nov 2026):
  // projects with Projects, classes (age, class cards, enrol) with Classes, the family with
  // Parents pay for children, bookings with Appointments. A studio can have several.
  const modes = useWorkModes();
  const easyToFind = useIsReleased()('easy_to_find');
  // What they owe, item by item (owner, 16 Dec 2026), once the feature is out for this studio.
  const owedReleased = useIsReleased()('owed_to_you');
  const ownPriceReleased = useIsReleased()('own_price');
  const cameFromReleased = useIsReleased()('came_from');
  const ownColumnsReleased = useIsReleased()('own_columns');
  const importUndoReleased = useIsReleased()('client_import_undo');
  const { jobs } = useJobs({ enabled: modes.projects });
  const clientShoots = jobs.filter((job) => job.person_id === personId);
  const shootIds = new Set(clientShoots.map((job) => job.engagement_id));

  const { person, family, guardian, members, contactPrefs, enrolments, engagementRecords, offerings, payments, importedIncome = [], isLoading, error } =
    useStudentDetail(personId);
  // Class enrolments only: projects and bookings have their own sections.
  const classEngagements = engagementRecords.filter(
    (engagement) =>
      !shootIds.has(engagement.id) &&
      (offerings.find((item) => item.id === engagement.offering_id)?.offering_type ?? 'class') === 'class',
  );
  // "Still to pay" at the top: the same numbers as Owed to you and the Owes box (one calculator
  // for every class price, months paid in parts included; owner, 17 Dec 2026). The same items
  // give each class what is left of a month paid in parts, with Record payment right there.
  const { items: owedItems } = useOwed({ personId });
  const toPayMinor = owedItems.reduce((sum, item) => sum + item.amountMinor, 0);

  const [recordingEngagementId, setRecordingEngagementId] = useState<string | null>(null);
  const [refundingPaymentId, setRefundingPaymentId] = useState<string | null>(null);

  const invalidateFinanceCaches = () => invalidateAfterOfflinePayment(queryClient, tenant?.id, personId);

  const [isEditingPerson, setIsEditingPerson] = useState(false);
  const [isEditingContact, setIsEditingContact] = useState(false);
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactSaveError, setContactSaveError] = useState<string | null>(null);
  const [contactSaving, setContactSaving] = useState(false);
  const [enrolModalOpen, setEnrolModalOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<CancelTarget | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  useEffect(() => {
    if (!highlightEngagementId) return;
    const node = document.querySelector(`[data-engagement-id="${highlightEngagementId}"]`);
    node?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [highlightEngagementId, engagementRecords, isLoading]);

  const startEditContact = () => {
    setContactName(guardian?.name ?? '');
    setContactEmail(guardian?.email ?? '');
    setContactPhone(guardian?.emergency_contact_phone ?? '');
    setContactSaveError(null);
    setIsEditingContact(true);
  };

  const saveContact = async () => {
    if (!tenant || !family) return;
    setContactSaving(true);
    setContactSaveError(null);
    try {
      const { family: updatedFamily, members: updatedMembers } =
        await FamilyService.updateContactWithGuardians(tenant, family.id, {
          contact_person_name: contactName || undefined,
          contact_email: contactEmail || undefined,
          contact_phone: contactPhone || undefined,
        });
      await refreshFamilyCaches(queryClient, tenant.id, updatedFamily, updatedMembers);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.studentDetailGuardian(tenant.id),
      });
      setIsEditingContact(false);
    } catch (err) {
      setContactSaveError(friendlyError(err, t));
    } finally {
      setContactSaving(false);
    }
  };

  // Collect unique billing accounts from enrolments
  const billingAccountsMap = new Map(
    enrolments
      .filter((e) => e.billingAccount)
      .map((e) => [e.billingAccount!.id, e.billingAccount!])
  );
  const billingAccounts = [...billingAccountsMap.values()];

  const age = person?.date_of_birth ? ageAt(person.date_of_birth) : undefined;
  const dobDisplay = formatPersonDateOfBirthDisplay(person?.date_of_birth, t, i18n.language);
  const adultLabel = t('pages.students.age_adult');
  const dobSuffix =
    dobDisplay && dobDisplay !== adultLabel ? ` (${dobDisplay})` : '';

  return (
    <>
      {/* Backdrop */}
      {!asPage && (
        <div
          className="fixed inset-0 bg-black bg-opacity-40 z-40"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      {/* Panel, or the person's own page */}
      <div
        className={
          asPage
            ? 'max-w-3xl flex flex-col'
            : 'fixed top-0 end-0 h-full w-full max-w-xl bg-white shadow-2xl z-50 flex flex-col'
        }
        role={asPage ? undefined : 'dialog'}
        aria-modal={asPage ? undefined : true}
        aria-label={asPage ? undefined : person?.name ?? t('pages.students.title')}
      >
        {/* Header */}
        <div className={asPage ? 'flex items-start justify-between pb-4 border-b' : 'flex items-start justify-between p-5 border-b flex-shrink-0'}>
          <div>
            {asPage ? (
              <h1 className="text-3xl font-bold">{person?.name ?? '...'}</h1>
            ) : (
              <h2 className="text-xl font-bold">{person?.name ?? '...'}</h2>
            )}
            {modes.classes && age !== undefined && age !== null && (
              <p className="text-sm text-gray-500">
                {t('pages.people.age_label')}: {formatPersonAgeLabel(age, t)}
                {dobSuffix}
              </p>
            )}
          </div>
          {asPage ? (
            <Button variant="outline" size="sm" onClick={onClose}>
              {t('pages.people.back_to_list')}
            </Button>
          ) : (
            <div className="flex items-center gap-1">
              {/* The person's own page, with room for everything about them. */}
              <Button variant="ghost" size="sm" onClick={() => navigate(personPagePath(personId))}>
                {t('pages.people.open_page')}
              </Button>
              <button
                onClick={onClose}
                className="p-1.5 rounded text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
                aria-label={t('common.close')}
              >
                ✕
              </button>
            </div>
          )}
        </div>

        {/* Scrollable body */}
        <div className={asPage ? 'py-5 space-y-6' : 'flex-1 overflow-y-auto p-5 space-y-6'}>
          {isLoading && <p className="text-center py-8 text-gray-500">{t('common.loading')}</p>}
          {error && <p className="text-red-600">{t('errors.server_error')}</p>}

          {person && !isLoading && (
            <>
              {owedReleased ? (
                <ClientOwesBox personId={person.id} />
              ) : toPayMinor > 0 && (
                <p
                  className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900"
                  role="status"
                >
                  {t('pages.people.still_to_pay')}: {formatCurrency(toPayMinor, currencyOf(tenant?.currency), i18n.language)}
                </p>
              )}
              {/* Everything the studio does for this client starts here (owner, 2 Dec 2026). */}
              <section aria-label={t('client_actions.group_label')}>
                <ClientActions
                  clients={[
                    {
                      personId: person.id,
                      name: person.name,
                      email: resolveGuardianEmail({ person, guardian: guardian ?? undefined }),
                      greetName: guardian?.name ?? person.name,
                      classHints: { birthDates: person.date_of_birth ? [person.date_of_birth] : [] },
                    },
                  ]}
                />
              </section>

              {/* ── 1. Student info ── */}
              <section className="space-y-3">
                <div className="flex justify-between items-center">
                  <h3 className="font-semibold text-gray-700">{t('pages.people.detail_title')}</h3>
                  {!isEditingPerson && (
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setIsEditingPerson(true)}>
                        {t('common.edit')}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-red-700 hover:text-red-800"
                        onClick={() => setDeleteOpen(true)}
                      >
                        {t('pages.people.delete_client.button')}
                      </Button>
                    </div>
                  )}
                </div>

                {isEditingPerson ? (
                  <PersonForm
                    person={person}
                    onSubmit={async (data) => {
                      if (!tenant) throw new Error('Tenant not initialized');
                      await PersonService.update(tenant, person.id, data);
                      await queryClient.invalidateQueries({
                        queryKey: queryKeys.studentDetailPerson(tenant.id, personId),
                      });
                      await refreshClientLists(queryClient);
                      setIsEditingPerson(false);
                    }}
                  />
                ) : (
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                    <div>
                      <dt className="text-gray-500">{t('common.status')}</dt>
                      <dd>
                        <span
                          className="px-2 py-0.5 rounded text-xs font-medium"
                          style={{
                            backgroundColor:
                              person.status === 'active'
                                ? 'var(--color-success-light)'
                                : 'var(--color-neutral-100)',
                            color:
                              person.status === 'active'
                                ? 'var(--color-success)'
                                : 'var(--color-text-secondary)',
                          }}
                        >
                          {t(`pages.people.status_${person.status}`)}
                        </span>
                      </dd>
                    </div>
                    {person.email && (
                      <div>
                        <dt className="text-gray-500">{t('pages.people.email_label')}</dt>
                        <dd>{person.email}</dd>
                      </div>
                    )}
                    {person.emergency_contact_name && (
                      <div className="col-span-2">
                        <dt className="text-gray-500">
                          {t('pages.people.emergency_contact_name_label')}
                        </dt>
                        <dd>
                          {person.emergency_contact_name}
                          {person.emergency_contact_phone &&
                            ` · ${person.emergency_contact_phone}`}
                        </dd>
                      </div>
                    )}
                  </dl>
                )}
                {cameFromReleased && !isEditingPerson && <ClientCameFromSection personId={personId} />}
                {ownColumnsReleased && !isEditingPerson && <OwnColumnsSection personId={personId} />}
                {importUndoReleased && !isEditingPerson && <JoinedRowsSection personId={personId} />}
              </section>

              <hr style={{ borderColor: 'var(--color-border-default)' }} />

              {/* ── 2. Projects ── */}
              {modes.projects && (
                <section className="space-y-2">
                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <h3 className="font-semibold text-gray-700">{t('pages.people.projects_section')}</h3>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() =>
                        navigate(NEW_SHOOT_PATH, {
                          state: newShootState({ id: person.id, name: person.name }),
                        })
                      }
                    >
                      {t('pages.people.new_project')}
                    </Button>
                  </div>
                  <PersonProjects jobs={clientShoots} />
                </section>
              )}

              {/* ── 3. Classes ── */}
              {modes.classes && (
                <section className="space-y-2">
                  <div className="flex justify-between items-center">
                    <h3 className="font-semibold text-gray-700">{t('pages.students.enrolments_section')}</h3>
                    <Button variant="primary" size="sm" onClick={() => setEnrolModalOpen(true)}>
                      {t('pages.students.enrol_button')}
                    </Button>
                  </div>
                  {classEngagements.length === 0 ? (
                    <p className="text-sm text-gray-400">{t('pages.students.no_enrolments')}</p>
                  ) : (
                    <ul className="divide-y text-sm" style={{ borderColor: 'var(--color-border-default)' }}>
                      {classEngagements.map((engagement) => {
                        const summary = enrolments.find((entry) => entry.id === engagement.id);
                        const className = summary?.className ?? engagement.offering_id;
                        const offering = offerings.find((item) => item.id === engagement.offering_id);
                        const classAges = offering
                          ? formatAgeRange(offering.min_age ?? null, offering.max_age ?? null)
                          : null;
                        const termPriced = parseTermPriceSnapshot(engagement.term_price) !== null;
                        const discounted = hasDiscount(engagementDiscountFromRow(engagement));
                        // What is left of a month (or the term) paid in parts, whatever the
                        // enrolment's state (waiting for a form, active, paused).
                        const partsLeft = owedItems.filter(
                          (item) => item.kind === 'month_part' && item.engagementId === engagement.id,
                        );
                        const onMonthlyPlan =
                          engagement.status === 'active' &&
                          offering?.billing_mode === 'recurring' &&
                          engagement.pay_plan !== 'upfront';
                        return (
                          <li key={engagement.id} className="space-y-2 py-1">
                            {engagement.status === 'admin_review' && person && (
                              <AgeReviewAdminPanel
                                details={{
                                  engagement,
                                  className,
                                  classAges,
                                  student: person,
                                  guardian,
                                }}
                                highlighted={highlightEngagementId === engagement.id}
                                onUpdated={() => {
                                  void queryClient.invalidateQueries({
                                    queryKey: queryKeys.studentDetailEnrolments(tenant?.id, personId),
                                  });
                                }}
                              />
                            )}
                            <EnrolmentRowActions
                              className={className}
                              status={engagement.status}
                              engagementId={engagement.id}
                              ageOverrideAt={engagement.age_override_at}
                              formMissing={Boolean(engagement.form_missing_since)}
                              billingLabel={
                                summary?.billingAccount?.savedCard
                                  ? formatSavedCard(summary.billingAccount.savedCard)
                                  : null
                              }
                              linkContext={{
                                studentName: person.name,
                                className,
                                guardianEmail: resolveGuardianEmail({ person, guardian: guardian ?? undefined }),
                                guardianName: guardian?.name ?? null,
                              }}
                              onCancel={
                                canShowCancelEnrolment(engagement.status)
                                  ? () =>
                                      setCancelTarget({
                                        engagementId: engagement.id,
                                        className,
                                        active: canCancelActiveEnrolment(engagement.status),
                                      })
                                  : undefined
                              }
                            />
                            {offering && !termPriced && !engagement.own_monthly_minor && discounted && (
                              <ClassDiscountLines
                                listAmountMinor={offering.price_minor}
                                discounts={parseDiscountLines(engagement.discount_lines)}
                                currency={currencyOf(offering.currency, tenant?.currency)}
                                monthly={offering.billing_mode === 'recurring'}
                              />
                            )}
                            {ownPriceReleased && engagement.own_monthly_minor && (
                              <p className="text-sm text-muted-foreground">
                                {t('pages.students.own_price', {
                                  amount: formatCurrency(engagement.own_monthly_minor, currencyOf(offering?.currency, tenant?.currency), i18n.language),
                                })}
                              </p>
                            )}
                            {engagement.status === 'active' && engagement.pay_plan === 'upfront' && partsLeft.length === 0 && (
                              <p className="text-sm text-muted-foreground">{t('finance.monthly_plan.term_paid')}</p>
                            )}
                            {onMonthlyPlan && offering && (
                              <MonthlyPlanSection
                                engagementId={engagement.id}
                                classPriceMinor={savedEnrolmentMonthlyPayment(engagement, offering.price_minor)}
                                currency={currencyOf(offering.currency, tenant?.currency)}
                                paymentProvider={tenant?.payment_provider}
                                onRecorded={invalidateFinanceCaches}
                                partsLeft={partsLeft}
                              />
                            )}
                            {/* Paid in parts: Record payment stays until it is all paid (owner, 22 Dec 2026). */}
                            {!onMonthlyPlan && partsLeft.length > 0 && (
                              <ul
                                className="divide-y divide-amber-200 rounded border border-amber-200 bg-amber-50 px-3 text-amber-900"
                                data-testid="parts-left"
                              >
                                {partsLeft.map((item) => (
                                  <OwedItemRow key={item.key} item={item} />
                                ))}
                              </ul>
                            )}
                            {engagement.status === 'pending_payment' && (
                              recordingEngagementId === engagement.id ? (
                                <ConfirmDirectPayment
                                  engagementId={engagement.id}
                                  defaultAmountMinor={offering ? savedEnrolmentFirstPayment(engagement, offering.price_minor).amountMinor : undefined}
                                  currency={offering?.currency}
                                  onRecorded={() => {
                                    invalidateFinanceCaches();
                                    setRecordingEngagementId(null);
                                  }}
                                />
                              ) : (
                                <PendingPaymentPrompt
                                  engagementId={engagement.id}
                                  onOpen={() => setRecordingEngagementId(engagement.id)}
                                />
                              )
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              )}

              {modes.classes && <PersonClassCards personId={person.id} />}

              {modes.families && (
                <>
                  <hr style={{ borderColor: 'var(--color-border-default)' }} />

                  {/* ── 4. Guardian / Family ── */}
                  <section className="space-y-2">
                    <div className="flex justify-between items-center">
                      <h3 className="font-semibold text-gray-700">
                        {t('pages.students.contact_section_guardian')}
                      </h3>
                      {family && !isEditingContact && (
                        <div className="flex items-center gap-1">
                          <Button variant="ghost" size="sm" onClick={() => navigate(`/admin/people/families/${family.id}`)}>
                            {t('pages.people.open_family')}
                          </Button>
                          <Button variant="ghost" size="sm" onClick={startEditContact}>
                            {t('common.edit')}
                          </Button>
                        </div>
                      )}
                    </div>

                    {!family && (
                      <p className="text-sm text-gray-400">{t('pages.students.no_family')}</p>
                    )}

                    {family && !isEditingContact && (
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                        <div>
                          <dt className="text-gray-500">{t('form.family.contact_person_name')}</dt>
                          <dd>{guardian?.name ?? '—'}</dd>
                        </div>
                        <div>
                          <dt className="text-gray-500">{t('form.family.contact_phone')}</dt>
                          <dd>{guardian?.emergency_contact_phone ?? '—'}</dd>
                        </div>
                        <div className="col-span-2">
                          <dt className="text-gray-500">{t('form.family.contact_email')}</dt>
                          <dd>{guardian?.email ?? '—'}</dd>
                        </div>
                      </dl>
                    )}

                    {family && isEditingContact && (
                      <div className="space-y-3">
                        <div>
                          <label className="block text-sm font-medium mb-1">
                            {t('form.family.contact_person_name')}
                          </label>
                          <input
                            type="text"
                            className="form-input w-full"
                            value={contactName}
                            onChange={(e) => setContactName(e.target.value)}
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium mb-1">
                            {t('form.family.contact_email')}
                          </label>
                          <input
                            type="email"
                            className="form-input w-full"
                            value={contactEmail}
                            onChange={(e) => setContactEmail(e.target.value)}
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-medium mb-1">
                            {t('form.family.contact_phone')}
                          </label>
                          <input
                            type="tel"
                            className="form-input w-full"
                            value={contactPhone}
                            onChange={(e) => setContactPhone(e.target.value)}
                          />
                        </div>
                        {contactSaveError && (
                          <p className="text-sm text-red-600">{contactSaveError}</p>
                        )}
                        <div className="flex gap-2">
                          <Button variant="primary" onClick={saveContact} disabled={contactSaving}>
                            {contactSaving ? t('common.loading') : t('common.save')}
                          </Button>
                          <Button variant="outline" onClick={() => setIsEditingContact(false)}>
                            {t('common.cancel')}
                          </Button>
                        </div>
                      </div>
                    )}

                    {members.length > 0 && (
                      <div className="mt-3">
                        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">
                          {t('pages.families.members_section')}
                        </p>
                        <ul className="divide-y text-sm">
                          {members.map((m) => (
                            <li key={m.id} className="py-1.5 flex justify-between">
                              {m.person_id && m.person_id !== personId ? (
                                <Link to={personPagePath(m.person_id)} className="underline">
                                  {m.name}
                                </Link>
                              ) : (
                                <span>{m.name}</span>
                              )}
                              <span className="text-xs text-gray-400">{memberRoleLabel(t, m.role)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>
                </>
              )}

              <hr style={{ borderColor: 'var(--color-border-default)' }} />

              {/* ── Bookings (Appointments; projects are listed above, not again here) ── */}
              {modes.appointments && (
                <>
                  <PersonBookings personId={personId} excludeIds={shootIds} />
                  <hr style={{ borderColor: 'var(--color-border-default)' }} />
                </>
              )}

              <PersonSignedForms personId={personId} />

              <hr style={{ borderColor: 'var(--color-border-default)' }} />

              {/* Enquiry and emails sent, also here (easy-to-find audit, 24 Dec 2026). */}
              {easyToFind && (
                <>
                  <PersonEnquiry
                    accountId={person.account_id}
                    projectIds={clientShoots.map((job) => job.engagement_id)}
                  />
                  <PersonEmails personId={person.id} />
                </>
              )}

              {/* ── Notification preferences ── */}
              <section className="space-y-2">
                <h3 className="font-semibold text-gray-700">{t('pages.students.notifications_section')}</h3>
                {!contactPrefs ? (
                  <p className="text-sm text-gray-400">{t('pages.students.no_contact_prefs')}</p>
                ) : (
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                    <div>
                      <dt className="text-gray-500">{t('pages.students.preferred_channel')}</dt>
                      <dd className="capitalize">{contactPrefs.preferred_channel}</dd>
                    </div>
                    <div>
                      <dt className="text-gray-500">Email</dt>
                      <dd>
                        {contactPrefs.email_opted_in
                          ? t('pages.students.opted_in')
                          : t('pages.students.opted_out')}
                      </dd>
                    </div>
                    {contactPrefs.preferred_channel === 'whatsapp' && (
                      <>
                        <div>
                          <dt className="text-gray-500">WhatsApp</dt>
                          <dd>{contactPrefs.whatsapp_number ?? '—'}</dd>
                        </div>
                        <div>
                          <dt className="text-gray-500">{t('pages.students.whatsapp_status')}</dt>
                          <dd
                            className={
                              contactPrefs.whatsapp_verified ? 'text-green-600' : 'text-amber-600'
                            }
                          >
                            {contactPrefs.whatsapp_verified
                              ? t('pages.students.whatsapp_verified')
                              : t('pages.students.whatsapp_unverified')}
                          </dd>
                        </div>
                      </>
                    )}
                  </dl>
                )}
              </section>

              <hr style={{ borderColor: 'var(--color-border-default)' }} />

              {/* ── 5. Billing ── */}
              <section className="space-y-2">
                <h3 className="font-semibold text-gray-700">{t('pages.students.billing_section')}</h3>
                {billingAccounts.length === 0 ? (
                  <p className="text-sm text-gray-400">{t('pages.students.no_billing')}</p>
                ) : (
                  <ul className="divide-y text-sm">
                    {billingAccounts.map((ba) => (
                      <li key={ba.id} className="py-2 space-y-1">
                        <p className="font-medium">{ba.holderName ?? '—'}</p>
                        {ba.holderEmail && <p className="text-gray-500">{ba.holderEmail}</p>}
                        <div className="flex gap-3 text-xs text-gray-500">
                          {ba.savedCard && (
                            <span dir="ltr" data-testid="saved-card">{formatSavedCard(ba.savedCard)}</span>
                          )}
                          <span
                            className={ba.status === 'active' ? 'text-green-600' : 'text-gray-400'}
                          >
                            {billingStatusLabel(t, ba.status)}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-3">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1">
                    {t('finance.payment_history.title', { defaultValue: 'Payment history' })}
                  </p>
                  {payments.length === 0 && importedIncome.length === 0 ? (
                    <p className="text-sm text-gray-400">
                      {t('finance.payment_history.empty', { defaultValue: 'No payments yet.' })}
                    </p>
                  ) : (
                    <ul className="divide-y text-sm" style={{ borderColor: 'var(--color-border-default)' }}>
                      {payments.map((p) => {
                        const refundable =
                          p.charge_type !== 'refund' &&
                          (p.status === 'succeeded' || p.status === 'partially_refunded');
                        return (
                          <li key={p.id} className="py-2 space-y-1">
                            <div className="flex justify-between">
                              <span>{formatCurrency(p.total_amount_minor, p.currency, i18n.language)}</span>
                              <span className="text-xs text-gray-400">
                                {t(`finance.payment_status.${p.status}`, { defaultValue: p.status })}
                              </span>
                            </div>
                            {p.description && <p className="text-xs text-gray-400">{p.description}</p>}
                            <PaymentReceiptBox paymentId={p.id} />
                            {refundable && (
                              refundingPaymentId === p.id ? (
                                <RefundPaymentModal
                                  paymentId={p.id}
                                  totalMinor={p.total_amount_minor}
                                  alreadyRefundedMinor={p.refund_amount_minor ?? 0}
                                  currency={p.currency}
                                  provider={p.provider}
                                  onRefunded={() => {
                                    invalidateFinanceCaches();
                                    setRefundingPaymentId(null);
                                  }}
                                  onCancel={() => setRefundingPaymentId(null)}
                                />
                              ) : (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setRefundingPaymentId(p.id)}
                                >
                                  {t('finance.refund_payment.open', { defaultValue: 'Refund' })}
                                </Button>
                              )
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {importedIncome.length > 0 && (
                    <ul
                      className="divide-y text-sm"
                      style={{ borderColor: 'var(--color-border-default)' }}
                      data-testid="imported-income-history"
                    >
                      {importedIncome.map((r) => (
                        <li key={r.id} className="py-2 space-y-1">
                          <div className="flex justify-between">
                            <span>{formatCurrency(r.amount_minor, currencyOf(tenant?.currency), i18n.language)}</span>
                            <span className="text-xs text-gray-400">
                              {formatCalendarDay(r.income_date, localeFor(i18n.language))}
                            </span>
                          </div>
                          <p className="text-xs text-gray-400" dir="auto">
                            {[r.job_name ?? r.description, t('finance.payment_history.from_spreadsheet')]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            </>
          )}
        </div>
      </div>

      {person && (
        <DeleteClientDialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          personId={personId}
          personName={person.name}
          onDeleted={onClose}
        />
      )}

      {person && cancelTarget && (
        <CancelEnrolmentDialog
          open={!!cancelTarget}
          onOpenChange={(open) => {
            if (!open) setCancelTarget(null);
          }}
          engagementId={cancelTarget.engagementId}
          personId={personId}
          studentName={person.name}
          className={cancelTarget.className}
          active={cancelTarget.active}
        />
      )}

      {person && modes.classes && (
        <AdminEnrolStudentModal
          isOpen={enrolModalOpen}
          personId={personId}
          personName={person.name}
          personDateOfBirth={person.date_of_birth}
          familyId={person.account_id}
          guardianEmail={resolveGuardianEmail({ person, guardian: guardian ?? undefined })}
          guardianName={guardian?.name ?? null}
          onClose={() => setEnrolModalOpen(false)}
          onSuccess={() => {
            void queryClient.invalidateQueries({
              queryKey: queryKeys.studentDetailEnrolments(tenant?.id, personId),
            });
            void queryClient.invalidateQueries({ queryKey: queryKeys.studentsListEnrolments(tenant?.id) });
          }}
        />
      )}
    </>
  );
}
