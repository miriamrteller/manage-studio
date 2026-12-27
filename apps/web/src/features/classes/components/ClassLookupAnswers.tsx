import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { matchClasses } from '@shared/studioLookups';
import { Button } from '@/components/ui/button';
import { personPagePath } from '@/features/people/lib/personPagePath';
import { lastSessionDate } from '@/features/attendance/service';
import { useStudentDetail } from '@/features/students/hooks/useStudentDetail';
import {
  useClassRegisterOn,
  useLookupDay,
  usePeopleBasics,
  usePersonCards,
  useStudioClassList,
  type StudioClassRow,
} from '@/features/assistant/askAboutStudio';
import { FromRecords, GoTo, Loading } from '@/features/assistant/lookupParts';

/**
 * "Ask about your studio" answers about classes. Only studios with Classes ticked are offered
 * these lookups (lookupsFor), so this class wording is only shown to them.
 */

/** "Who's in Tuesday ballet?": the class list from the register, and the last session's marks. */
export function ClassRegisterAnswer({ about, onLeave }: { about: string; onLeave: () => void }) {
  const { t } = useTranslation();
  const classes = useStudioClassList(true);
  const matched = classes.data ? matchClasses(about, classes.data) : [];
  const [picked, setPicked] = useState<string | null>(null);
  if (!classes.data) return <Loading failed={classes.isError} />;
  if (classes.data.length === 0) return <p dir="auto">{t('assistant.studio.class_no_classes')}</p>;
  const chosen = picked ?? (matched.length === 1 ? matched[0] : null);
  const cls = chosen ? classes.data.find((c) => c.id === chosen) : null;
  if (cls) return <ClassRegisterOf cls={cls} onLeave={onLeave} />;
  // More than one fits, or none: ask politely which one, from the ones that fit (or all).
  const options = matched.length > 1 ? classes.data.filter((c) => matched.includes(c.id)) : classes.data;
  return (
    <div className="space-y-2">
      <p dir="auto">{t('assistant.studio.class_which')}</p>
      <div className="flex flex-col gap-1">
        {options.map((c) => (
          <Button key={c.id} type="button" size="sm" variant="outline" className="justify-start" onClick={() => setPicked(c.id)}>
            <span dir="auto">{c.name}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}

function ClassRegisterOf({ cls, onLeave }: { cls: StudioClassRow; onLeave: () => void }) {
  const { t } = useTranslation();
  const day = useLookupDay();
  const date = lastSessionDate(cls.day_of_week);
  const register = useClassRegisterOn(cls.id, date);
  if (!register.data) return <Loading failed={register.isError} />;
  const enrolled = register.data.students.filter((s) => s.enrolled);
  const marked = register.data.runs && register.data.students.some((s) => s.attended !== null);
  const mark = (attended: boolean | null) =>
    attended === true ? t('assistant.studio.class_came') : attended === false ? t('assistant.studio.class_missed') : t('assistant.studio.class_unmarked');
  return (
    <div className="space-y-2">
      <p dir="auto">
        {enrolled.length === 0
          ? t('assistant.studio.class_empty', { name: cls.name })
          : t('assistant.studio.class_in', { count: enrolled.length, name: cls.name })}
      </p>
      {marked && <p dir="auto" className="text-xs text-gray-600">{t('assistant.studio.class_last', { date: day(date) })}</p>}
      {enrolled.length > 0 && (
        <ul className="space-y-1">
          {enrolled.map((s) => (
            <li key={s.person_id} className="flex justify-between gap-2 rounded border bg-white px-2 py-1" dir="auto">
              <GoTo to={personPagePath(s.person_id)} label={s.name} onLeave={onLeave} />
              {marked && <span className="text-xs text-gray-600">{mark(s.attended)}</span>}
            </li>
          ))}
        </ul>
      )}
      <GoTo to="/admin/classes" label={t('assistant.studio.open_classes')} onLeave={onLeave} />
      <FromRecords />
    </div>
  );
}

/** A client's classes, a form still to sign, and their parent: as the client's page shows them. */
export function PersonClasses({ personId, onLeave }: { personId: string; onLeave: () => void }) {
  const { t } = useTranslation();
  const detail = useStudentDetail(personId);
  if (detail.isLoading || !detail.person) return <Loading failed={!!detail.error} />;
  const classIds = new Set(detail.offerings.filter((o) => o.offering_type === 'class').map((o) => o.id));
  const classes = detail.enrolments.filter((e) => classIds.has(e.offering_id) && e.status !== 'cancelled' && e.status !== 'completed');
  const name = detail.person.name;
  return (
    <div className="space-y-2">
      <p dir="auto">
        {classes.length === 0 ? t('assistant.studio.classes_none', { name }) : t('assistant.studio.classes_of', { name })}
      </p>
      {classes.length > 0 && (
        <ul className="space-y-1">
          {classes.map((e) => (
            <li key={e.id} className="flex justify-between gap-2 rounded border bg-white px-2 py-1" dir="auto">
              <span>{e.className ?? '—'}</span>
              {e.status === 'pending_waiver' && <span className="text-xs text-gray-600">{t('assistant.studio.form_unsigned')}</span>}
            </li>
          ))}
        </ul>
      )}
      {detail.guardian && detail.guardian.id !== personId && (
        <p dir="auto">{t('assistant.studio.parent', { name: detail.guardian.name })}</p>
      )}
      <GoTo to={personPagePath(personId)} label={t('assistant.studio.open_person', { name })} onLeave={onLeave} />
      <FromRecords />
    </div>
  );
}

/** A client's class cards: classes left and until when, as their page shows them. */
export function ClassCardLeft({ personId, onLeave }: { personId: string; onLeave: () => void }) {
  const { t } = useTranslation();
  const day = useLookupDay();
  const people = usePeopleBasics([personId]);
  const cards = usePersonCards(personId);
  const person = people.data?.[0];
  if (!person || !cards.data) return <Loading failed={people.isError || cards.isError} />;
  const live = cards.data.filter((c) => c.status === 'active');
  return (
    <div className="space-y-2">
      <p dir="auto">{live.length === 0 ? t('assistant.studio.class_card_none', { name: person.name }) : t('assistant.studio.class_card_of', { name: person.name })}</p>
      {live.length > 0 && (
        <ul className="space-y-1">
          {live.map((c) => (
            <li key={c.id} className="rounded border bg-white px-2 py-1" dir="auto">
              {t('assistant.studio.class_card_left', { card: c.name, left: c.classes_left, total: c.class_count })}
              {c.valid_until && <span className="text-xs text-gray-600"> · {t('assistant.studio.class_card_until', { date: day(c.valid_until) })}</span>}
            </li>
          ))}
        </ul>
      )}
      <GoTo to={personPagePath(personId)} label={t('assistant.studio.open_person', { name: person.name })} onLeave={onLeave} />
      <FromRecords />
    </div>
  );
}
