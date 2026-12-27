import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { createColumnHelper } from '@tanstack/react-table';
import { Button } from '@/components/ui/button';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { CALMER_LOOK_RELEASE } from '@/lib/calmerLook';
import type { StudentEnrolmentSummary } from '@/features/enrolment/lib/enrolmentFilterOptions';
import { EnrolmentSummaryList } from '@/features/enrolment/components/EnrolmentSummaryList';
import { resolveGuardianEmail } from '@/features/enrolment/lib/resolveGuardianEmail';
import { ClientShootList } from '@/features/jobs/components/ClientShootList';
import type { JobRow } from '@/features/jobs/services/jobService';
import { getStudentAgeDisplay } from '@/lib/utils';
import type { Person } from '@shared/schemas';
import type {
  StudentsListContactPrefs,
  StudentsListFamily,
} from '../../hooks/useStudentsListLookups';
import { formatCurrency } from '@shared/format';

const columnHelper = createColumnHelper<Person>();

/** The person asked not to get studio emails (the same test the email blast uses). */
function optedOut(prefs: StudentsListContactPrefs | undefined): boolean {
  return prefs?.email_opted_in === false || prefs?.notify_announcements === false;
}

/** How to reach a client: their own email, else their family's email, else the family's phone (audit C3). */
function contactFor(person: Person, family: StudentsListFamily | undefined): string | null {
  return (
    person.email?.trim() ||
    family?.contact_email?.trim() ||
    family?.contact_phone?.trim() ||
    null
  );
}

/** Column definitions for the Students (or photographer Clients) table. */
export function useStudentsListColumns({
  withoutClasses,
  canAdd,
  enrolmentsByPerson,
  familyMap,
  contactPrefsMap,
  jobsByPerson,
  toPayByPerson,
  currency,
  openEnrolModal,
  openNewShoot,
  openDetails,
  selectedIds,
  onToggleSelect,
}: {
  withoutClasses: boolean;
  /** The studio has classes or projects to add a client to. */
  canAdd: boolean;
  enrolmentsByPerson: Map<string, StudentEnrolmentSummary[]>;
  familyMap: Map<string, StudentsListFamily>;
  contactPrefsMap: Map<string, StudentsListContactPrefs>;
  jobsByPerson: Map<string, JobRow[]>;
  /** Open payment requests on each client's projects (minor units). */
  toPayByPerson: Map<string, number>;
  currency: string;
  openEnrolModal: (person: Person) => void;
  openNewShoot: (person?: Person) => void;
  openDetails: (personId: string) => void;
  /** Ticked rows (any page): the bar over the table acts on all of them. */
  selectedIds: ReadonlySet<string>;
  onToggleSelect: (person: Person, selected: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  // Calmer look (owner, 26 Dec 2026): the name opens the person's page, emails stay on one line,
  // and the row's buttons are small outlines, so the page's one main button stands out.
  const calmer = useIsReleased()(CALMER_LOOK_RELEASE);

  return useMemo(() => {
    // The row's buttons: in their own column, and on a phone (calmer look) under the name, so the
    // row fits the screen and every button stays on the row.
    const rowActions = (row: { original: Person }, underName = false) => (
          <div className={underName ? 'flex flex-wrap gap-2' : 'flex flex-col items-stretch gap-1 sm:flex-row sm:items-center sm:justify-end'}>
            {canAdd && (
              <Button
                variant={calmer ? 'outline' : 'primary'}
                size="sm"
                onClick={() =>
                  withoutClasses ? openNewShoot(row.original) : openEnrolModal(row.original)
                }
              >
                {withoutClasses ? t('pages.people.new_project') : t('pages.students.enrol_button')}
              </Button>
            )}
            <Button
              variant={calmer ? 'outline' : 'secondary'}
              size="sm"
              onClick={() => openDetails(row.original.id)}
            >
              {t('pages.students.details_button')}
            </Button>
          </div>
    );

    return [
      columnHelper.display({
        id: 'select',
        header: () => null,
        cell: ({ row }) => (
          <input
            type="checkbox"
            className="rounded border-gray-300"
            checked={selectedIds.has(row.original.id)}
            onChange={(e) => onToggleSelect(row.original, e.target.checked)}
            aria-label={t('client_actions.select_row', { name: row.original.name })}
          />
        ),
        size: 32,
      }),
      columnHelper.display({
        id: 'expander',
        header: () => null,
        cell: ({ row }) => (
          <button
            onClick={row.getToggleExpandedHandler()}
            className="p-1 text-gray-400 hover:text-gray-700 transition-colors"
            aria-label={row.getIsExpanded() ? t('common.close') : t('pages.students.expand_row')}
          >
            <svg
              className={`w-4 h-4 transition-transform ${row.getIsExpanded() ? 'rotate-90' : ''}`}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </button>
        ),
        size: 32,
      }),
      columnHelper.accessor('name', {
        header: t('pages.people.name_label'),
        cell: ({ row }) => {
          const email = contactFor(
            row.original,
            row.original.account_id ? familyMap.get(row.original.account_id) : undefined,
          );
          return (
            <>
              {calmer ? (
                <button
                  type="button"
                  className="text-start font-medium underline-offset-2 hover:underline focus-visible:outline-2 outline-offset-2"
                  onClick={() => openDetails(row.original.id)}
                >
                  {row.original.name}
                </button>
              ) : (
                <span className="font-medium">{row.original.name}</span>
              )}
              {/* Only people who opted out of studio emails are marked (audit C13). */}
              {optedOut(contactPrefsMap.get(row.original.id)) && (
                <span className="ms-2 rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-700">
                  {t('pages.students.no_emails')}
                </span>
              )}
              {/* Phones: the email column is hidden, so show the email under the name. */}
              {email && (
                <span className={`block text-xs text-gray-500 sm:hidden ${calmer ? 'max-w-[12rem] truncate' : 'break-all'}`} dir="ltr" title={email}>
                  {email}
                </span>
              )}
              {calmer && <div className="mt-2 sm:hidden">{rowActions(row, true)}</div>}
            </>
          );
        },
      }),
      columnHelper.accessor('email', {
        id: 'email',
        header: t('pages.people.contact_label'),
        cell: ({ row }) => {
          const email = contactFor(
            row.original,
            row.original.account_id ? familyMap.get(row.original.account_id) : undefined,
          );
          return email ? (
            <span className={calmer ? 'block max-w-[16rem] truncate' : 'break-all'} dir="ltr" title={email}>{email}</span>
          ) : (
            <span className="text-gray-400 text-xs">—</span>
          );
        },
      }),
      columnHelper.accessor('id', {
        id: 'classes',
        header: withoutClasses ? t('pages.people.projects_section') : t('pages.students.classes_column'),
        cell: ({ row }) => withoutClasses ? (
          <ClientShootList jobs={jobsByPerson.get(row.original.id) ?? []} compact />
        ) : (
          <EnrolmentSummaryList
            enrolments={enrolmentsByPerson.get(row.original.id) ?? []}
            returnTo="/admin/people"
            compact
            audience="admin"
            linkContext={{
              studentName: row.original.name,
              guardianEmail: resolveGuardianEmail({
                person: row.original,
                family: row.original.account_id
                  ? familyMap.get(row.original.account_id)
                  : undefined,
              }),
              guardianName: row.original.account_id
                ? familyMap.get(row.original.account_id)?.contact_person_name ?? null
                : null,
            }}
          />
        ),
      }),
      columnHelper.accessor('date_of_birth', {
        header: t('pages.people.age_label'),
        cell: (info) => {
          const display = getStudentAgeDisplay(info.getValue());
          if (display.kind === 'adult') {
            return t('pages.students.age_adult');
          }
          if (display.kind === 'age') {
            return `${display.value}`;
          }
          return <span className="text-gray-400">—</span>;
        },
        size: 60,
      }),
      columnHelper.accessor('account_id', {
        id: 'guardian',
        header: t('pages.students.guardian_column'),
        cell: ({ row }) => {
          const fid = row.original.account_id;
          if (!fid) return <span className="text-gray-400 text-xs">—</span>;
          const family = familyMap.get(fid) as { contact_person_name: string | null } | undefined;
          return family?.contact_person_name ?? <span className="text-gray-400 text-xs">—</span>;
        },
      }),
      columnHelper.accessor('id', {
        id: 'to_pay',
        header: t('pages.people.still_to_pay'),
        cell: ({ row }) => {
          const open = toPayByPerson.get(row.original.id) ?? 0;
          return open > 0 ? (
            <button
              type="button"
              className="font-medium text-amber-800 underline-offset-2 hover:underline"
              onClick={() => openDetails(row.original.id)}
            >
              {formatCurrency(open, currency, i18n.language)}
            </button>
          ) : (
            <span className="text-gray-400 text-xs">—</span>
          );
        },
      }),
      columnHelper.display({
        id: 'actions',
        header: () => null,
        cell: ({ row }) => (
          // Phones: stack the two pills instead of squeezing them.
          rowActions(row)
        ),
        size: 160,
      }),
    ];
  },
    [t, i18n.language, enrolmentsByPerson, familyMap, contactPrefsMap, openEnrolModal, withoutClasses, canAdd, jobsByPerson, toPayByPerson, currency, openNewShoot, openDetails, selectedIds, onToggleSelect, calmer]
  );
}
