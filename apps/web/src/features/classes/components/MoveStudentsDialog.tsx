import { useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatTime } from '@shared/format';
import { Modal } from '@/components/ui/modal';
import { Button } from '@/components/ui/button';
import { useTenant } from '@/hooks/useTenant';
import { friendlyError } from '@/lib/userError';
import { EditEmailSection } from '@/features/email-texts/EditEmailSection';
import { useReleasedEditableEmail } from '@/features/email-texts/useEditableEmail';
import { useClasses } from '../hooks/useClasses';
import { formatClassAgeRange } from '../lib/formatClassAgeRange';
import {
  fetchClassCounts,
  fetchClassesOf,
  likeliestFromClass,
  moveStudents,
  outsideAges,
  spacesLeft,
  type MoveResult,
} from '../moveStudents';

import { queryKeys } from '@/lib/queryKeys';
export interface MoveStudent {
  id: string;
  name: string;
  date_of_birth?: string | null;
}

interface ClassOption {
  id: string;
  name: string;
  day_of_week?: number | null;
  start_time?: string | null;
  max_capacity?: number | null;
  min_age?: number | null;
  max_age?: number | null;
  status?: string | null;
}

/**
 * Move students to another class (owner, 15 Dec 2026). Opened from the bar over
 * the Students list with the ticked students, or with `wholeClass` from "Move the
 * whole class". "From" starts on the class the list is filtered by, else the class
 * most of them are in; "To" lists the other classes with the spaces left. A full
 * class or ages that don't fit only show a note: nothing stops the move.
 */
export function MoveStudentsDialog({
  students,
  fromClassId,
  wholeClass = false,
  onClose,
  onMoved,
}: {
  /** The ticked students. Not used with wholeClass. */
  students?: MoveStudent[];
  /** The class the list is filtered by, when there is one. Required with wholeClass. */
  fromClassId?: string | null;
  wholeClass?: boolean;
  onClose: () => void;
  /** After a move went through (e.g. to clear the ticks). */
  onMoved?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const tenant = useTenant();
  const queryClient = useQueryClient();
  const id = useId();
  const { classes } = useClasses({ publicOnly: false });
  // The ticked students as they were when the dialog opened (the list may clear its ticks after the move).
  const [ticked] = useState<MoveStudent[]>(() => (wholeClass ? [] : (students ?? [])));

  const counts = useQuery({
    queryKey: queryKeys.classCounts(tenant?.id),
    queryFn: () => fetchClassCounts(tenant!.id),
    enabled: Boolean(tenant?.id),
  });
  const classesOf = useQuery({
    queryKey: queryKeys.moveStudentsClassesOf(tenant?.id, ticked.map((s) => s.id)),
    queryFn: () => fetchClassesOf(tenant!.id, ticked.map((s) => s.id)),
    enabled: Boolean(tenant?.id) && !wholeClass && ticked.length > 0,
  });

  const [fromId, setFromId] = useState<string | null>(wholeClass ? (fromClassId ?? null) : null);
  const [toId, setToId] = useState<string>('');
  const [notify, setNotify] = useState(true);
  // The studio's own words in the parents' email (owner, 17 Dec 2026).
  const words = useReleasedEditableEmail('class_move');
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MoveResult | null>(null);

  // Prefill "From" once we know which classes the ticked students are in.
  useEffect(() => {
    if (wholeClass || fromId || !classesOf.data) return;
    setFromId(likeliestFromClass(classesOf.data, fromClassId));
  }, [wholeClass, fromId, classesOf.data, fromClassId]);

  const classById = useMemo(() => new Map((classes as ClassOption[]).map((c) => [c.id, c])), [classes]);

  const fromOptions = useMemo(() => {
    if (wholeClass) return fromId && classById.get(fromId) ? [classById.get(fromId)!] : [];
    const ids = new Set([...(classesOf.data?.values() ?? [])].flat());
    return (classes as ClassOption[]).filter((c) => ids.has(c.id));
  }, [wholeClass, fromId, classById, classesOf.data, classes]);

  const toOptions = useMemo(
    () => (classes as ClassOption[]).filter((c) => c.id !== fromId && c.status !== 'cancelled'),
    [classes, fromId],
  );

  const moving = useMemo(
    () => (wholeClass ? [] : ticked.filter((s) => fromId && (classesOf.data?.get(s.id) ?? []).includes(fromId))),
    [wholeClass, ticked, fromId, classesOf.data],
  );
  const movingCount = wholeClass ? (fromId ? (counts.data?.get(fromId) ?? 0) : 0) : moving.length;
  const notInFrom = wholeClass ? 0 : ticked.length - moving.length;

  const label = (c: ClassOption) => {
    const parts = [c.name];
    const when = [
      c.day_of_week != null ? t(`form.class.day_${c.day_of_week}`) : null,
      c.start_time ? formatTime(c.start_time, i18n.language) : null,
    ].filter(Boolean).join(' ');
    if (when) parts.push(when);
    return parts.join(' · ');
  };

  const toLabel = (c: ClassOption) => {
    const left = spacesLeft(c.max_capacity, counts.data?.get(c.id) ?? 0);
    if (left == null) return label(c);
    return `${label(c)} — ${left > 0 ? t('move_students.spaces_left', { count: left }) : t('move_students.full')}`;
  };

  const to = toId ? classById.get(toId) : undefined;
  const notes: Array<{ key: string; text: string }> = [];
  if (to) {
    const left = spacesLeft(to.max_capacity, counts.data?.get(to.id) ?? 0);
    if (left != null && movingCount > left) {
      notes.push({
        key: `over-${to.id}`,
        text: t('move_students.over_capacity', { name: to.name, count: movingCount - left, max: to.max_capacity }),
      });
    }
    const outside = outsideAges(moving, to.min_age, to.max_age);
    if (outside > 0) {
      notes.push({
        key: `ages-${to.id}`,
        text: t('move_students.outside_ages', { count: outside, range: formatClassAgeRange(t, to.min_age, to.max_age) }),
      });
    }
  }

  const loading = counts.isLoading || (!wholeClass && classesOf.isLoading);
  const canMove = Boolean(fromId && toId && movingCount > 0) && !busy;

  const submit = async () => {
    if (!fromId || !toId) return;
    setBusy(true);
    setError(null);
    try {
      if (notify && !(await words.save())) return;
      const res = await moveStudents({
        fromClassId: fromId,
        toClassId: toId,
        personIds: wholeClass ? undefined : moving.map((s) => s.id),
        notify,
      });
      setResult(res);
      onMoved?.();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.students() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.studentsListEnrolments() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.classCounts() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.attendance() }),
        queryClient.invalidateQueries({ queryKey: queryKeys.moveStudentsClassesOf() }),
      ]);
    } catch (err) {
      setError(friendlyError(err, t));
    } finally {
      setBusy(false);
    }
  };

  const title = wholeClass
    ? t('move_students.title_whole', { count: movingCount })
    : t('move_students.title', { count: movingCount || ticked.length });

  if (result) {
    const already = result.skipped.filter((s) => s.reason === 'already_in_class').length;
    const failed = result.skipped.filter((s) => s.reason === 'failed').length;
    const doneTitle = t(wholeClass ? 'move_students.title_whole' : 'move_students.title', {
      count: result.moved + result.skipped.length,
    });
    return (
      <Modal isOpen title={doneTitle} onClose={onClose}>
        <div className="space-y-2" role="status">
          <p className="font-medium">
            {t('move_students.done', { count: result.moved, name: to ? label(to) : '' })}
            {result.emailed > 0 && ` ${t('move_students.done_emailed')}`}
          </p>
          {already > 0 && <p className="text-sm">{t('move_students.already_in', { count: already })}</p>}
          {failed > 0 && <p className="text-sm text-amber-800">{t('move_students.some_failed', { count: failed })}</p>}
          {result.emailFailed > 0 && (
            <p className="text-sm text-amber-800">{t('move_students.email_failed', { count: result.emailFailed })}</p>
          )}
          <div className="flex justify-end pt-2">
            <Button variant="primary" onClick={onClose}>{t('common.close')}</Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal isOpen title={title} onClose={onClose} size="lg">
      <div className="space-y-4">
        {loading && <p className="text-sm text-muted-foreground">{t('common.loading')}</p>}
        {!loading && !wholeClass && fromOptions.length === 0 && (
          <p role="status" className="text-sm">{t('move_students.none_in_class')}</p>
        )}
        {!loading && fromOptions.length > 0 && (
          <>
            <div className="space-y-1">
              <label htmlFor={`${id}-from`} className="block text-sm font-medium">
                {t('move_students.from')}
              </label>
              <select
                id={`${id}-from`}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                value={fromId ?? ''}
                disabled={wholeClass}
                onChange={(e) => {
                  setFromId(e.target.value);
                  if (e.target.value === toId) setToId('');
                }}
              >
                {fromOptions.map((c) => (
                  <option key={c.id} value={c.id}>{label(c)}</option>
                ))}
              </select>
              {notInFrom > 0 && (
                <p className="text-xs text-muted-foreground">{t('move_students.not_in_from', { count: notInFrom })}</p>
              )}
            </div>

            <div className="space-y-1">
              <label htmlFor={`${id}-to`} className="block text-sm font-medium">
                {t('move_students.to')}
              </label>
              <select
                id={`${id}-to`}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                value={toId}
                onChange={(e) => setToId(e.target.value)}
              >
                <option value="" disabled>{t('move_students.pick_class')}</option>
                {toOptions.map((c) => (
                  <option key={c.id} value={c.id}>{toLabel(c)}</option>
                ))}
              </select>
            </div>

            {notes.filter((n) => !hidden.has(n.key)).map((n) => (
              <div key={n.key} role="note" className="flex items-start justify-between gap-2 rounded-md border border-amber-200 bg-amber-50 p-2 text-sm">
                <span>{n.text}</span>
                <button
                  type="button"
                  className="text-amber-900"
                  aria-label={t('move_students.dismiss')}
                  onClick={() => setHidden((prev) => new Set(prev).add(n.key))}
                >
                  ✕
                </button>
              </div>
            ))}

            <p className="rounded-md border border-sky-200 bg-sky-50 p-2 text-sm">{t('move_students.money_stays')}</p>

            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
              {t('move_students.notify')}
            </label>
            {notify && <EditEmailSection ed={words} disabled={busy} hint={t('email_texts.hint_class_move')} />}
          </>
        )}

        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>{t('form.cancel')}</Button>
          <Button variant="primary" onClick={() => void submit()} disabled={!canMove} isLoading={busy}>
            {t('move_students.submit', { count: movingCount })}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
