import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { flexRender, type Table } from '@tanstack/react-table';
import { SortableHeader } from '@/components/shared/table';
import type { StudentEnrolmentSummary } from '@/features/enrolment/lib/enrolmentFilterOptions';
import type { JobRow } from '@/features/jobs/services/jobService';
import type { Person } from '@shared/schemas';
import type { PersonSortField } from '../../lib/personSort';
import type {
  StudentsListContactPrefs,
  StudentsListFamily,
} from '../../hooks/useStudentsListLookups';
import { ExpandedStudentRow } from '../ExpandedStudentRow';
import { useIsReleased } from '@/features/whats-new/useEarlyFeatures';
import { CALMER_LOOK_RELEASE } from '@/lib/calmerLook';

/** Columns a phone leaves out in the calmer look: the person's page has them (owner, 26 Dec 2026). */
const PHONE_HIDDEN = new Set(['expander', 'date_of_birth', 'guardian', 'actions']);

/** The Students table: sortable headers, rows, and the expanded detail row. */
export function StudentsTable({
  table,
  withoutClasses,
  toPayLabel,
  sortField,
  sortOrder,
  onSort,
  enrolmentsByPerson,
  familyMap,
  contactPrefsMap,
  jobsByPerson,
  onEnrol,
  pageSelection,
  onTogglePage,
}: {
  table: Table<Person>;
  withoutClasses: boolean;
  /** The money column's heading ("Owes" once Owed to you is out). */
  toPayLabel?: string;
  sortField: PersonSortField;
  sortOrder: 'asc' | 'desc';
  onSort: (field: PersonSortField) => void;
  enrolmentsByPerson: Map<string, StudentEnrolmentSummary[]>;
  familyMap: Map<string, StudentsListFamily>;
  contactPrefsMap: Map<string, StudentsListContactPrefs>;
  jobsByPerson: Map<string, JobRow[]>;
  onEnrol?: (person: Person) => void;
  /** How many rows on this page are ticked: 'all', 'some' or 'none'. */
  pageSelection: 'all' | 'some' | 'none';
  onTogglePage: (selected: boolean) => void;
}) {
  const { t } = useTranslation();
  const calmer = useIsReleased()(CALMER_LOOK_RELEASE);
  const phoneHidden = (id: string) => (calmer && PHONE_HIDDEN.has(id) ? ' hidden sm:table-cell' : '');

  return (
    <div className="card overflow-x-auto max-sm:p-2">
      <table className="w-full text-sm">
        <thead className="border-b" style={{ borderColor: 'var(--color-border-default)' }}>
          <tr>
            <th className="px-1 sm:px-3 py-3" style={{ width: 32 }}>
              <input
                type="checkbox"
                className="rounded border-gray-300"
                checked={pageSelection === 'all'}
                ref={(el) => {
                  if (el) el.indeterminate = pageSelection === 'some';
                }}
                onChange={(e) => onTogglePage(e.target.checked)}
                aria-label={t('client_actions.select_page')}
              />
            </th>
            <th className={`px-1 sm:px-3 py-3${phoneHidden('expander')}`} style={{ width: 32 }} />
            <SortableHeader
              label={t('pages.people.name_label')}
              sortKey="name"
              currentField={sortField}
              currentOrder={sortOrder}
              onSort={onSort}
              className="px-2 sm:px-3 py-3 text-start font-medium text-gray-700"
            />
            <th className="hidden sm:table-cell px-2 sm:px-3 py-3 text-start font-medium text-gray-700">
              {t('pages.people.email_label')}
            </th>
            <th className="px-2 sm:px-3 py-3 text-start font-medium text-gray-700">
              {withoutClasses ? t('pages.people.projects_section') : t('pages.students.classes_column')}
            </th>
            {table.getColumn('date_of_birth')?.getIsVisible() !== false && (
              <SortableHeader
                label={t('pages.people.age_label')}
                sortKey="date_of_birth"
                currentField={sortField}
                currentOrder={sortOrder}
                onSort={onSort}
                className={`px-2 sm:px-3 py-3 text-start font-medium text-gray-700${phoneHidden('date_of_birth')}`}
              />
            )}
            {table.getColumn('guardian')?.getIsVisible() !== false && (
              <th className={`px-2 sm:px-3 py-3 text-start font-medium text-gray-700${phoneHidden('guardian')}`}>
                {t('pages.students.guardian_column')}
              </th>
            )}
            {table.getColumn('to_pay')?.getIsVisible() !== false && (
              <th className="px-2 sm:px-3 py-3 text-start font-medium text-gray-700">
                {toPayLabel ?? t('pages.people.still_to_pay')}
              </th>
            )}
            <th className={`px-2 sm:px-3 py-3${phoneHidden('actions')}`} />
          </tr>
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <Fragment key={row.id}>
              <tr
                className="border-b hover:bg-gray-50 transition-colors"
                style={{ borderColor: 'var(--color-border-default)' }}
              >
                {row.getVisibleCells().map((cell) => (
                  <td
                    key={cell.id}
                    className={`${cell.column.id === 'expander' || cell.column.id === 'select' ? 'px-1' : 'px-2'} sm:px-3 py-3${
                      cell.column.id === 'email' ? ' hidden sm:table-cell' : ''
                    }${phoneHidden(cell.column.id)}`}
                  >
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </td>
                ))}
              </tr>
              {row.getIsExpanded() && (
                <tr className="bg-gray-50">
                  <td colSpan={row.getVisibleCells().length} className="px-6 py-4">
                    <ExpandedStudentRow
                      person={row.original}
                      enrolments={enrolmentsByPerson.get(row.original.id) ?? []}
                      familyMap={familyMap}
                      contactPrefsMap={contactPrefsMap}
                      onEnrol={onEnrol}
                      shoots={withoutClasses ? jobsByPerson.get(row.original.id) ?? [] : undefined}
                    />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
