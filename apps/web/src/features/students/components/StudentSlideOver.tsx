import { useEntityLabels } from '@/hooks/useEntityLabels';
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useDialogBox } from '@/components/ui/dialog-box';
import { billingStatusLabel, memberRoleLabel } from '@/lib/recordLabels';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { useWorkModes } from '@/hooks/useWorkModes';
import { useJobs } from '@/features/jobs/hooks/useJobs';
import { PersonProjects, PROJECT_FACTS } from '@/features/people/components/PersonProjects';
import { PersonEnquiry } from '@/features/people/components/PersonEnquiry';
import { PersonEmails } from '@/features/people/components/PersonEmails';
import { useOwed } from '@/features/finance-admin/hooks/useOwed';
import { PersonSignedForms } from '@/features/people/components/PersonSignedForms';
import { NEW_SHOOT_PATH, newShootState } from '@/features/jobs/lib/newShootRoute';
import { KeptTyping } from '@/components/shared/KeptTyping';
import { Button } from '@/components/ui/button';
import { PersonForm } from '@/features/people/components/PersonForm';
import { PersonService } from '@/features/people/service';
import { FamilyService } from '@/features/families/service';
import { refreshFamilyCaches } from '@/features/families/lib/invalidateFamilyCaches';
import { useKeptTyping } from '@/hooks/useKeptTyping';
import { useTenant } from '@/hooks/useTenant';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useStudentDetail } from '../hooks/useStudentDetail';
import { AdminEnrolStudentModal } from '@/features/enrolment/components/AdminEnrolStudentModal';
import { resolveGuardianEmail } from '@/features/enrolment/lib/resolveGuardianEmail';
import { formatPersonAgeLabel, formatPersonBirthday, formatPersonDateOfBirthDisplay } from '@/lib/personAge';
import { EnrolmentRowActions, canCancelActiveEnrolment, canShowCancelEnrolment } from './EnrolmentRowActions';
import { AgeReviewAdminPanel } from './AgeReviewAdminPanel';
import { CancelEnrolmentDialog } from './CancelEnrolmentDialog';
import { formatAgeRange } from '@/features/enrolment/lib/check-requirements';
import { ConfirmDirectPayment, PendingPaymentPrompt } from '@/features/pay-direct/ConfirmDirectPayment';
import { engagementDiscountFromRow, hasDiscount, parseDiscountLines, savedEnrolmentFirstPayment, savedEnrolmentMonthlyPayment } from '@shared/classCharge';
import { parseTermPriceSnapshot } from '@shared/termPricing';
import { MonthlyPlanSection } from '@/features/finance/components/MonthlyPlanSection';
import { ClassDiscountLines } from '@/features/enrolment/components/ClassDiscountLines';
import { ClientReceiptDetailsBox } from '@/features/receipts/ClientReceiptDetailsBox';
import { PersonPayments } from '@/features/people/components/PersonPayments';
import { PersonStatusChip } from '@/features/people/components/PersonStatusChip';
import { ClientContactLine } from '@/features/people/components/ClientContactLine';
import { comingUp, placeSections } from '@/features/people/lib/comingUp';
import { ShowMore } from '@/components/ui/show-more';
import { formatCurrency } from '@shared/format';
import { formatSavedCard } from '../lib/studentBillingAccount';
import { invalidateAfterOfflinePayment } from '../lib/offlinePaymentCaches';
import { PersonClassCards } from '@/features/class-cards/components/PersonClassCards';
import { personPagePath } from '@/features/people/lib/personPagePath';
import { BOOKING_FACTS, PersonBookings } from './PersonBookings';
import { usePersonBookings } from '../hooks/usePersonBookings';
import { ClientOwesBox } from '@/features/finance-admin/components/ClientOwesBox';
import { OwedItemRow } from '@/features/finance-admin/components/OwedItemRow';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { DeleteClientDialog } from '@/features/people/components/DeleteClientDialog';
import { ClientActions } from '@/features/client-actions/ClientActions';
import { ClientCameFromSection } from '@/features/client-sources/ClientCameFromSection';
import { OwnColumnsSection } from '@/features/own-columns/OwnColumnsSection';
import { OwnColumnsService } from '@/features/own-columns/ownColumnsService';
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

/** Enrolments that are over: they open under "Show past classes". */
const PAST_CLASS_STATUSES = new Set(['cancelled', 'withdrawn']);

/**
 * StudentSlideOver: a client's page, or the same thing as a panel sliding in from the right.
 * In the order it is used (owner, 29 Dec 2026), for every kind of business: name with phone and
 * email, what they owe, the actions, what is coming up (projects, classes or bookings, by how the
 * studio works: placeSections), the newest payment with its receipt, then the rest. Older things
 * open with one press.
 */
export function StudentSlideOver({
  personId,
  highlightEngagementId = null,
  onClose,
  variant = 'panel',
}: StudentSlideOverProps) {
  const asPage = variant === 'page';
  const { t, i18n } = useTranslation();
  const { labels } = useEntityLabels();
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
  const birthdayShown = useIsReleased()('birthday_every_studio');
  const { jobs, isLoading: jobsLoading, error: jobsError } = useJobs({ enabled: modes.projects });
  const clientShoots = jobs.filter((job) => job.person_id === personId);
  const shootIds = new Set(clientShoots.map((job) => job.engagement_id));

  const { person, family, guardian, guardianLoading = false, members, contactPrefs, enrolments, engagementRecords, offerings, payments, importedIncome = [], paymentsLoading = false, paymentsFailed = false, isLoading, error } =
    useStudentDetail(personId);
  const { bookings, isLoading: bookingsLoading, isError: bookingsFailed } = usePersonBookings(personId, {
    enabled: modes.appointments,
    excludeIds: shootIds,
  });
  // Class enrolments only: projects and bookings have their own sections.
  const classEngagements = engagementRecords.filter(
    (engagement) =>
      !shootIds.has(engagement.id) &&
      (offerings.find((item) => item.id === engagement.offering_id)?.offering_type ?? 'class') === 'class',
  );
  const currentClasses = classEngagements.filter((e) => !PAST_CLASS_STATUSES.has(e.status));
  const pastClasses = classEngagements.filter((e) => PAST_CLASS_STATUSES.has(e.status));
  // "Still to pay" at the top: the same numbers as Owed to you and the Owes box (one calculator
  // for every class price, months paid in parts included; owner, 17 Dec 2026). The same items
  // give each class what is left of a month paid in parts, with Record payment right there.
  const { items: owedItems } = useOwed({ personId });
  const toPayMinor = owedItems.reduce((sum, item) => sum + item.amountMinor, 0);

  const [recordingEngagementId, setRecordingEngagementId] = useState<string | null>(null);

  const invalidateFinanceCaches = () => invalidateAfterOfflinePayment(queryClient, tenant?.id, personId);

  const panelRef = useRef<HTMLDivElement>(null);
  useDialogBox(panelRef, { open: !asPage, onClose });
  const [isEditingPerson, setIsEditingPerson] = useState(false);
  const [isEditingContact, setIsEditingContact] = useState(false);
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const keptContact = useKeptTyping({
    key: isEditingContact ? `client-contact:${personId}` : null,
    values: { contactName, contactEmail, contactPhone },
    restore: (v) => {
      setContactName(v.contactName);
      setContactEmail(v.contactEmail);
      setContactPhone(v.contactPhone);
    },
  });
  const [contactSaveError, setContactSaveError] = useState<string | null>(null);
  const [contactSaving, setContactSaving] = useState(false);
  const [enrolModalOpen, setEnrolModalOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<CancelTarget | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const detailsId = useId();
  // A value from a later sheet that waits for the studio's choice opens the details by itself.
  const { data: ownValues } = useQuery({
    queryKey: queryKeys.ownValues(personId),
    queryFn: () => OwnColumnsService.forClient(personId),
    enabled: ownColumnsReleased,
  });
  const [detailsChoice, setDetailsChoice] = useState<boolean | null>(null);
  const detailsOpen = detailsChoice ?? (ownValues?.differences?.length ?? 0) > 0;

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
      keptContact.done();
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

  // What the studio does with this client, by how it works. What is ahead leads and an empty
  // section waits below the payments (placeSections), so the order fits every kind of business.
  const nextProject = comingUp(clientShoots, PROJECT_FACTS);
  const nextBooking = comingUp(bookings, BOOKING_FACTS);
  const activityLoading = jobsLoading || bookingsLoading;

  const classRow = (engagement: (typeof classEngagements)[number]) => {
    if (!person) return null;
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
        {engagement.status === 'admin_review' && (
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
  };

  // Whose phone and email: a child's parent, else the client's own.
  const parent = modes.families && guardian && guardian.id !== person?.id ? guardian : null;
  const clientPhone = parent
    ? parent.emergency_contact_phone
    : contactPrefs?.whatsapp_number ?? (guardian && guardian.id === person?.id ? guardian.emergency_contact_phone : null);

  const sections: Array<{ id: string; ahead: boolean; filled: boolean; node: ReactNode }> = [];
  if (person && modes.projects) {
    sections.push({
      id: 'projects',
      ahead: nextProject.ahead,
      filled: clientShoots.length > 0 || jobsError !== null,
      node: (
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
          {jobsError ? (
            <p role="alert" className="text-sm text-destructive">{t('pages.people.load_failed')}</p>
          ) : (
            <PersonProjects jobs={clientShoots} />
          )}
        </section>
      ),
    });
  }
  if (person && modes.classes) {
    sections.push({
      id: 'classes',
      ahead: currentClasses.length > 0,
      filled: classEngagements.length > 0,
      node: (
        <section className="space-y-2">
          <div className="flex justify-between items-center">
            <h3 className="font-semibold text-gray-700">{t('pages.students.enrolments_section')}</h3>
            <Button variant="primary" size="sm" onClick={() => setEnrolModalOpen(true)}>
              {t('pages.students.enrol_button')}
            </Button>
          </div>
          {classEngagements.length === 0 && (
            <p className="text-sm text-gray-500">{t('pages.students.no_enrolments')}</p>
          )}
          {currentClasses.length > 0 && (
            <ul className="divide-y text-sm" style={{ borderColor: 'var(--color-border-default)' }}>
              {currentClasses.map(classRow)}
            </ul>
          )}
          {pastClasses.length > 0 && (
            <ShowMore
              label={t('pages.people.past_classes', { count: pastClasses.length })}
              lessLabel={t('pages.people.show_less')}
              openAtFirst={pastClasses.some((e) => e.id === highlightEngagementId)}
            >
              <ul className="divide-y text-sm" style={{ borderColor: 'var(--color-border-default)' }}>
                {pastClasses.map(classRow)}
              </ul>
            </ShowMore>
          )}
        </section>
      ),
    });
  }
  if (person && modes.appointments) {
    sections.push({
      id: 'bookings',
      ahead: nextBooking.ahead,
      filled: bookings.length > 0 || bookingsFailed,
      node: (
        <PersonBookings
          bookings={bookings}
          failed={bookingsFailed}
          client={{
            name: person.name,
            email: resolveGuardianEmail({ person, guardian: guardian ?? undefined }),
            phone: clientPhone ?? null,
          }}
        />
      ),
    });
  }
  const placed = placeSections(sections);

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
        ref={panelRef}
        tabIndex={asPage ? undefined : -1}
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
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h1 className="text-3xl font-bold" data-tab-name={labels.contact.singular}>{person?.name ?? '...'}</h1>
                {person && <PersonStatusChip status={person.status} />}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h2 className="text-xl font-bold">{person?.name ?? '...'}</h2>
                {person && <PersonStatusChip status={person.status} />}
              </div>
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
                className="p-1.5 rounded text-gray-500 hover:text-gray-700 hover:bg-gray-100 transition-colors"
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
              <ClientContactLine
                contactName={parent?.name ?? null}
                phone={clientPhone ?? null}
                email={resolveGuardianEmail({ person, guardian: parent ?? undefined })}
                detailsOpen={detailsOpen}
                detailsId={detailsId}
                onToggleDetails={() => setDetailsChoice(!detailsOpen)}
              />
              {/* Hidden, not removed, while closed: an edit half typed is still there. */}
              <div id={detailsId} hidden={!detailsOpen}>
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
                          <PersonStatusChip status={person.status} />
                        </dd>
                      </div>
                      {person.email && (
                        <div>
                          <dt className="text-gray-500">{t('pages.people.email_label')}</dt>
                          <dd className="[overflow-wrap:anywhere]">{person.email}</dd>
                        </div>
                      )}
                      {/* Class studios see the age by the name; every other studio sees the birthday here. */}
                      {birthdayShown && !modes.classes && person.date_of_birth && (
                        <div>
                          <dt className="text-gray-500">{t('pages.people.birthday_label')}</dt>
                          <dd>{formatPersonBirthday(person.date_of_birth, i18n.language)}</dd>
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
                  {/* For a child these are the parent's too, who pays and gets the receipt. */}
                  {detailsOpen && !isEditingPerson && <ClientReceiptDetailsBox personId={person.id} />}
                  {/* For a child it is the parent's, like the email: the family is the client. */}
                  {cameFromReleased && !isEditingPerson && !guardianLoading && (
                    <ClientCameFromSection personId={parent?.id ?? person.id} />
                  )}
                  {ownColumnsReleased && !isEditingPerson && <OwnColumnsSection personId={personId} />}
                  {importUndoReleased && !isEditingPerson && <JoinedRowsSection personId={personId} />}
                </section>
              </div>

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

              {/* ── What is coming up, by how the studio works ── */}
              {activityLoading ? (
                <p className="text-sm text-gray-500">{t('common.loading')}</p>
              ) : (
                placed.top.map((section) => <Fragment key={section.id}>{section.node}</Fragment>)
              )}

              {modes.classes && <PersonClassCards personId={person.id} />}

              {/* ── The newest payment with its receipt; the rest with one press ── */}
              <PersonPayments
                client={{ id: person.id, email: person.email ?? null }}
                // For a child it is the parent's: theirs is the email, and theirs the sign-in. It waits
                // until it is known whether there is a parent, so nothing lands on the child.
                noReceipts={
                  guardianLoading
                    ? null
                    : { personId: parent?.id ?? person.id, on: (parent ?? person).no_receipts_or_sign_in === true }
                }
                payments={payments}
                importedIncome={importedIncome}
                loading={paymentsLoading}
                failed={paymentsFailed}
                onRefunded={invalidateFinanceCaches}
              />

              {!activityLoading && placed.below.length > 0 && (
                <>
                  <hr style={{ borderColor: 'var(--color-border-default)' }} />
                  {placed.below.map((section) => <Fragment key={section.id}>{section.node}</Fragment>)}
                </>
              )}

              {modes.families && (
                <>
                  <hr style={{ borderColor: 'var(--color-border-default)' }} />

                  {/* ── Guardian / Family ── */}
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
                      <p className="text-sm text-gray-500">{t('pages.students.no_family')}</p>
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
                          <dd className="[overflow-wrap:anywhere]">{guardian?.email ?? '—'}</dd>
                        </div>
                      </dl>
                    )}

                    {family && isEditingContact && (
                      <div className="space-y-3">
                        <KeptTyping kept={keptContact} />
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
                              <span className="text-xs text-gray-500">{memberRoleLabel(t, m.role)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>
                </>
              )}

              <hr style={{ borderColor: 'var(--color-border-default)' }} />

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
                  <p className="text-sm text-gray-500">{t('pages.students.no_contact_prefs')}</p>
                ) : (
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                    <div>
                      <dt className="text-gray-500">{t('pages.students.preferred_channel')}</dt>
                      <dd>{t(`pages.students.channel_${contactPrefs.preferred_channel}`)}</dd>
                    </div>
                    <div>
                      <dt className="text-gray-500">{t('pages.people.email_label')}</dt>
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

              {/* ── Billing ── */}
              <section className="space-y-2">
                <h3 className="font-semibold text-gray-700">{t('pages.students.billing_section')}</h3>
                {billingAccounts.length === 0 ? (
                  <p className="text-sm text-gray-500">{t('pages.students.no_billing')}</p>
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
                            className={ba.status === 'active' ? 'text-green-600' : 'text-gray-500'}
                          >
                            {billingStatusLabel(t, ba.status)}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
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
