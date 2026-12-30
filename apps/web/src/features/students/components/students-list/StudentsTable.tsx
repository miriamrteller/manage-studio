import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { flexRender, type Table } from '@tanstack/react-table';
import { PhoneList, SortableHeader } from '@/components/shared/table';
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
import type { OwnColumn } from '@/features/own-columns/ownColumnsService';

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
  ownColumns = [],
  ownSort = null,
  onOwnSort,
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
  /** The studio's own columns chosen for the list, and the one it is sorted by, if any. */
  ownColumns?: readonly OwnColumn[];
  ownSort?: { columnId: string; order: 'asc' | 'desc' } | null;
  onOwnSort?: (columnId: string) => void;
}) {
  const { t } = useTranslation();
  const calmer = useIsReleased()(CALMER_LOOK_RELEASE);
  const phoneHidden = (id: string) => (calmer && PHONE_HIDDEN.has(id) ? ' hidden sm:table-cell' : '');
  // Sorted by an own column: no built-in column shows as the sort.
  const activeField = ownSort ? ('' as PersonSortField) : sortField;

  return (
    <PhoneList className="card overflow-x-auto max-sm:p-2">
      <table className="w-full text-sm">
        <thead className="border-b" style={{ borderColor: 'var(--color-border-default)' }}>
          <tr>
            <th data-phone="start" className="px-1 sm:px-3 py-3" style={{ width: 32 }}>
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
            <th data-phone="end" className={`px-1 sm:px-3 py-3${phoneHidden('expander')}`} style={{ width: 32 }}>
              <span className="sr-only">{t('common.more')}</span>
            </th>
            <SortableHeader
              label={t('pages.people.name_label')}
              sortKey="name"
              currentField={activeField}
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
                currentField={activeField}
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
            {ownColumns.map((c) => {
              const active = ownSort?.columnId === c.id;
              return (
                <th
                  key={c.id}
                  className="px-2 sm:px-3 py-3 text-start font-medium text-gray-700"
                  aria-sort={active ? (ownSort!.order === 'asc' ? 'ascending' : 'descending') : 'none'}
                >
                  <button
                    type="button"
                    dir="auto"
                    onClick={() => onOwnSort?.(c.id)}
                    className="inline-flex items-center gap-1 hover:text-[var(--color-primary-default)]"
                  >
                    {c.name}
                    {active && <span aria-hidden="true">{ownSort!.order === 'asc' ? '↑' : '↓'}</span>}
                  </button>
                </th>
              );
            })}
            <th className={`px-2 sm:px-3 py-3${phoneHidden('actions')}`}><span className="sr-only">{t('common.actions')}</span></th>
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
    </PhoneList>
  );
}
