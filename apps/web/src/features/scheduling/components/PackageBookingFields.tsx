import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { languageInfo, languageOf, LIVE_LANGUAGES, type Language } from '@shared/i18n/languages';
import {
  BOOKING_ANSWERS_MAX,
  BOOKING_TEXT_MAX,
  bookingTextsToSave,
  parseBookingTexts,
  type BookingTexts,
  type LocalText,
} from '@shared/bookingTexts';

/** What the form edits: plain text per language, the answers one on each line. */
export interface PackageBookingForm {
  video_link: string;
  names: LocalText;
  abouts: LocalText;
  questions: LocalText;
  answers: LocalText;
  prepares: LocalText;
  release_unpaid: boolean;
}

export const EMPTY_PACKAGE_BOOKING: PackageBookingForm = {
  video_link: '',
  names: {},
  abouts: {},
  questions: {},
  answers: {},
  prepares: {},
  release_unpaid: false,
};

/** Pure: a saved package as the form edits it. */
export function packageBookingToForm(pkg: {
  video_link?: string | null;
  booking_texts?: unknown;
  release_unpaid?: boolean;
}): PackageBookingForm {
  const texts = parseBookingTexts(pkg.booking_texts);
  const answers: LocalText = {};
  for (const language of LIVE_LANGUAGES) {
    // An answer missing in this language keeps its line empty, so the lines still match.
    const lines = (texts.answers ?? []).map((a) => a[language] ?? '');
    if (lines.some(Boolean)) answers[language] = lines.join('\n').trimEnd();
  }
  return {
    video_link: pkg.video_link ?? '',
    names: texts.name ?? {},
    abouts: texts.about ?? {},
    questions: texts.question ?? {},
    answers,
    prepares: texts.prepare ?? {},
    release_unpaid: pkg.release_unpaid === true,
  };
}

/** Pure: the words to save (null when nothing was written). Line 1 in each language is answer 1. */
export function packageTextsFromForm(form: PackageBookingForm): BookingTexts | null {
  const lines = LIVE_LANGUAGES.map((language) => ({ language, list: (form.answers[language] ?? '').split('\n') }));
  const count = Math.min(BOOKING_ANSWERS_MAX, Math.max(...lines.map((l) => l.list.length)));
  const answers = Array.from({ length: count }, (_, i) => {
    const answer: LocalText = {};
    for (const { language, list } of lines) if (list[i]?.trim()) answer[language] = list[i].trim();
    return answer;
  });
  return bookingTextsToSave({ name: form.names, about: form.abouts, question: form.questions, answers, prepare: form.prepares });
}

/**
 * The parts of a package clients book at a time (owner, 29 Dec 2026, for every studio): where the
 * video call is, words per language (name, a line about it, a question with answers to pick, what to
 * have ready), and letting an unpaid time
 * go. All optional and empty until the studio uses them.
 */
export function PackageBookingFields({
  form,
  linkInvalid,
  holdMinutes,
  onChange,
}: {
  form: PackageBookingForm;
  linkInvalid: boolean;
  holdMinutes: number;
  onChange: (patch: Partial<PackageBookingForm>) => void;
}) {
  const { t, i18n } = useTranslation();
  const reader = languageOf(i18n.language);
  const nameOf = (language: Language) => new Intl.DisplayNames([languageInfo(reader).locale], { type: 'language' }).of(language) ?? language;
  const hasWords = packageTextsFromForm(form) !== null;
  const setText = (field: 'names' | 'abouts' | 'questions' | 'answers' | 'prepares', language: Language, value: string) =>
    onChange({ [field]: { ...form[field], [language]: value } });
  const line = (field: 'names' | 'abouts' | 'questions' | 'prepares', label: string, language: Language) => (
    <label className="block space-y-1">
      <span className="text-sm font-medium text-gray-700">{t(`scheduling.services.${label}`, { language: nameOf(language) })}</span>
      <Input
        dir={languageInfo(language).direction}
        maxLength={BOOKING_TEXT_MAX}
        value={form[field][language] ?? ''}
        onChange={(e) => setText(field, language, e.target.value)}
      />
    </label>
  );

  return (
    <div className="space-y-4" data-testid="package-booking-fields">
      <label className="block space-y-1">
        <span className="text-sm font-medium text-gray-700">{t('scheduling.services.video_link')}</span>
        <Input
          type="url"
          inputMode="url"
          dir="ltr"
          autoComplete="off"
          value={form.video_link}
          aria-invalid={linkInvalid || undefined}
          onChange={(e) => onChange({ video_link: e.target.value })}
        />
        {linkInvalid ? (
          <span role="alert" className="block text-xs text-red-700">{t('scheduling.services.video_link_invalid')}</span>
        ) : (
          <span className="block text-xs text-gray-500">{t('scheduling.services.video_link_hint')}</span>
        )}
      </label>

      <details className="rounded-md border border-gray-200 p-3" open={hasWords || undefined}>
        <summary className="cursor-pointer text-sm font-medium">{t('scheduling.services.ask_title')}</summary>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {LIVE_LANGUAGES.map((language) => {
            return (
              <div key={language} className="space-y-3">
                {line('names', 'name_in', language)}
                {line('abouts', 'about_in', language)}
                {line('questions', 'question_in', language)}
                <label className="block space-y-1">
                  <span className="text-sm font-medium text-gray-700">{t('scheduling.services.answers_in', { language: nameOf(language) })}</span>
                  <Textarea
                    dir={languageInfo(language).direction}
                    rows={4}
                    value={form.answers[language] ?? ''}
                    onChange={(e) => setText('answers', language, e.target.value)}
                  />
                </label>
                {line('prepares', 'prepare_in', language)}
              </div>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-gray-500">{t('scheduling.services.answers_hint')}</p>
      </details>

      <div className="space-y-1">
        <label className="flex items-center gap-2">
          <Checkbox checked={form.release_unpaid} onCheckedChange={(c) => onChange({ release_unpaid: Boolean(c) })} />
          <span className="text-sm font-medium">{t('scheduling.services.release_unpaid')}</span>
        </label>
        <p className="text-sm text-gray-500">{t('scheduling.services.release_unpaid_hint', { count: holdMinutes })}</p>
      </div>
    </div>
  );
}
