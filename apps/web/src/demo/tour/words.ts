import type { Language } from '@shared/i18n/languages';

/** The tour card's own words (the steps' words are in tours.ts). English where a language has none. */
export const TOUR_WORDS: Partial<Record<Language, Record<TourWord, string>>> & { en: Record<TourWord, string> } = {
  en: {
    title: 'Tour',
    count: 'Step {n} of {total}',
    back: 'Back',
    next: 'Next',
    finish: 'Finish',
    showMe: 'Show me',
    leave: 'Leave tour',
    wellDone: 'Done. Next step coming up…',
    doneTitle: 'Tour finished',
    finished: 'That’s the whole journey: added, booked, paid, and there for the studio to see. Look around as much as you like.',
    lookAround: 'Look around',
    join: 'Try it free',
  },
  he: {
    title: 'סיור',
    count: 'שלב {n} מתוך {total}',
    back: 'חזרה',
    next: 'הבא',
    finish: 'סיום',
    showMe: 'הראו לי',
    leave: 'יציאה מהסיור',
    wellDone: 'בוצע. ממשיכים לשלב הבא…',
    doneTitle: 'הסיור הסתיים',
    finished: 'זה כל המסלול: נוסף, נקבע, שולם ומחכה לסטודיו. אפשר להסתכל מסביב כמה שרוצים.',
    lookAround: 'להסתכל מסביב',
    join: 'נסו בחינם',
  },
};

export type TourWord =
  | 'title' | 'count' | 'back' | 'next' | 'finish' | 'showMe' | 'leave' | 'wellDone' | 'doneTitle' | 'finished'
  | 'lookAround' | 'join';
