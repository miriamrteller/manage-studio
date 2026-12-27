/**
 * The tour of each example studio: the same story in each (add, book, pay, see it
 * paid), on that studio's own screens. To add a field's example studio, add its
 * tour here under the same id as VITE_DEMO_STUDIO.
 *
 * Things to press are found by the app's own words (find.ts), so the tour follows
 * the screens in both languages and keeps working when the wording changes.
 */
import i18n from '@/i18n/i18n';
import { byLabel, byText, chooseOption, setField, shown, words } from './find';
import { tourLanguage } from './engine';
import { pickText } from '@shared/i18n/languages';
import type { Tour, TourStep } from './types';

/** The pretend card the tour fills in (the app's own test card: nothing is charged). */
export const PRETEND_CARD = '4580458045804580';

const btn = 'button, a, [role="button"]';

/** The pay page: the enrolment terms (classes), the studio's terms tick (when they apply), then the pretend card and Pay. */
function payHints(): TourStep['hints'] {
  return [
    {
      find: () => shown('[data-testid="enrolment-terms-checkbox"]'),
      tip: { en: 'Tick to agree to the enrolment terms.', he: 'סמנו שאתם מסכימים לתנאי ההרשמה.' },
    },
    {
      find: () =>
        (document.querySelector('[data-testid="enrolment-terms-checkbox"]') as HTMLInputElement | null)?.checked
          ? byText(btn, words('legal.enrolment.continue'))
          : null,
      tip: { en: 'Press {t:legal.enrolment.continue}.', he: 'לחצו על "{t:legal.enrolment.continue}".' },
    },
    {
      find: () => shown('[data-testid="enrol-pay-terms-checkbox"]'),
      tip: {
        en: 'Tick to agree to the studio’s terms, then press {t:legal.enrolment.continue}.',
        he: 'סמנו שאתם מסכימים לתנאי הסטודיו, ואז לחצו על "{t:legal.enrolment.continue}".',
      },
    },
    {
      find: () => byText(btn, words('enrolment.pay_now')),
      tip: {
        en: 'This is a pretend card, so nothing is charged. Press {t:enrolment.pay_now}.',
        he: 'זה כרטיס לדוגמה, אז שום דבר לא מחויב. לחצו על "{t:enrolment.pay_now}".',
      },
      prefill: () => setField(byLabel(words('enrolment.mock_card_number')), PRETEND_CARD),
    },
  ];
}

/* ── Beauty studio (Appointments) ─────────────────────────────────────── */

const TREATMENT = { en: 'Gel manicure', he: 'מניקור ג׳ל' } as const;
const treatmentName = () => pickText(TREATMENT, tourLanguage());

const appointments: Tour = {
  steps: [
    {
      who: { en: 'As the studio', he: 'כסטודיו' },
      text: { en: 'Add a treatment clients can book.', he: 'הוסיפו טיפול שלקוחות יכולות לקבוע.' },
      view: 'admin',
      start: '/admin/bookings/packages',
      hints: [
        {
          find: () => byText(btn, words('scheduling.services.add')),
          tip: { en: 'Press {t:scheduling.services.add}.', he: 'לחצו על "{t:scheduling.services.add}".' },
        },
        {
          find: () => byText(btn, words('scheduling.services.save')),
          tip: {
            en: 'We filled it in for you. Press {t:scheduling.services.save}.',
            he: 'מילאנו בשבילכם. לחצו על "{t:scheduling.services.save}".',
          },
          prefill: () => {
            setField(byLabel(i18n.t('scheduling.services.name')), treatmentName());
            setField(byLabel(i18n.t('scheduling.services.price')), '150');
          },
        },
      ],
      done: (f) => f.actions.has('insert:offerings'),
    },
    {
      who: { en: 'As a client', he: 'כלקוחה' },
      text: { en: 'Book it at a free time.', he: 'קבעו אותו בשעה פנויה.' },
      view: 'client',
      start: '/book',
      hints: [
        {
          find: () => byText(btn, treatmentName(), { prefix: true }),
          tip: { en: 'You’re the client now. Pick the new treatment.', he: 'עכשיו אתם הלקוחה. בחרו את הטיפול החדש.' },
        },
        {
          find: () =>
            byText('*', i18n.t('scheduling.book.availability_for', { service: treatmentName() }))
              ? byText(btn, words('scheduling.book.next_available_slot'))
              : null,
          tip: {
            en: 'Press {t:scheduling.book.next_available_slot} to jump to the first free time.',
            he: 'לחצו על "{t:scheduling.book.next_available_slot}" כדי לקפוץ לשעה הפנויה הראשונה.',
          },
        },
        {
          find: () =>
            byText('*', i18n.t('scheduling.book.availability_for', { service: treatmentName() })) ? shown('.fc-event') : null,
          tip: { en: 'Pick a free time.', he: 'בחרו שעה פנויה.' },
        },
        {
          find: () => byText(btn, words('scheduling.book.continue')),
          tip: {
            en: 'Your details are already filled in. Press {t:scheduling.book.continue}.',
            he: 'הפרטים שלכם כבר מולאו. לחצו על "{t:scheduling.book.continue}".',
          },
        },
      ],
      done: (f) => f.actions.has('prepare-booking-checkout'),
    },
    {
      who: { en: 'As a client', he: 'כלקוחה' },
      text: { en: 'Pay (pretend card, nothing is charged).', he: 'שלמו (כרטיס לדוגמה, שום דבר לא מחויב).' },
      view: 'client',
      hints: payHints(),
      done: (f) => f.actions.has('confirm-mock-payment'),
    },
    {
      who: { en: 'As the studio', he: 'כסטודיו' },
      text: { en: 'See it paid in the Diary.', he: 'ראו שהתור שולם, ביומן.' },
      view: 'admin',
      start: '/admin/bookings/diary',
      hints: [
        {
          find: () => entryNamed(treatmentName()),
          tip: {
            en: 'You’re the studio again. Here’s the booking in your Diary: paid, so it’s confirmed.',
            he: 'חזרתם להיות הסטודיו. הנה התור ביומן: שולם, ולכן הוא מאושר.',
          },
        },
      ],
    },
  ],
};

/** The row (on a computer) or card (on a phone) that names this booking or class. */
function entryNamed(name: string): Element | null {
  const cell = byText('td, p, span, div, h3, h4', name);
  return cell?.closest('tr, li, article, [role="row"], .fc-event, .rounded-xl, .rounded-lg, .rounded-2xl') ?? cell;
}

/* ── Dance studio (Classes) ───────────────────────────────────────────── */

const CLASS_NAME = { en: 'Ballet for beginners (ages 6–7)', he: 'בלט למתחילים (גילאי 6–7)' } as const;
const className = () => pickText(CLASS_NAME, tourLanguage());
/** The example family's child the tour enrols (ballet/seed.ts), 6 years old. */
const CHILD = 'Maya Levi';
const field = (name: string) => document.querySelector(`form [name="${name}"]`);

const dance: Tour = {
  steps: [
    {
      who: { en: 'As the studio', he: 'כסטודיו' },
      text: { en: 'Add a class parents can enrol in.', he: 'הוסיפו חוג שהורים יכולים לרשום אליו.' },
      view: 'admin',
      start: '/admin/classes',
      hints: [
        {
          find: () => shown('[data-tour="classes-add"]'),
          tip: { en: 'Press the button to add a class.', he: 'לחצו על הכפתור כדי להוסיף חוג.' },
        },
        {
          find: () => (field('name') ? byText('form button[type="submit"]', words('common.create')) : null),
          tip: {
            en: 'We filled in a Wednesday class for ages 6–7. Press {t:common.create}.',
            he: 'מילאנו חוג ביום רביעי לגילאי 6–7. לחצו על "{t:common.create}".',
          },
          prefill: () => {
            setField(field('name'), className());
            setField(field('day_of_week'), '3');
            setField(field('start_time'), '16:30');
            setField(field('end_time'), '17:15');
            setField(field('price_major'), '210');
            setField(field('min_age'), '6');
            setField(field('max_age'), '7');
            // The level the example studio's 6–7 year olds are in (ballet/seed.ts).
            chooseOption(field('category_id'), 'Grade 1');
          },
        },
      ],
      done: (f) => f.actions.has('insert:offerings'),
    },
    {
      who: { en: 'As a parent', he: 'כהורה' },
      text: { en: 'Enrol a child in it.', he: 'רשמו ילד/ה לחוג.' },
      view: 'client',
      start: '/enrol',
      hints: [
        {
          find: () => byText(btn, CHILD, { prefix: true }),
          tip: { en: 'You’re a parent now. Pick Maya, who is 6.', he: 'עכשיו אתם הורה. בחרו את מאיה, בת 6.' },
        },
        {
          find: () => byText(btn, className(), { prefix: true }),
          tip: { en: 'Here’s the new class. Pick it.', he: 'הנה החוג החדש. בחרו אותו.' },
        },
        {
          find: () => {
            const next = byText(btn, words('common.next')) as HTMLButtonElement | null;
            return next && !next.disabled ? next : null;
          },
          tip: { en: 'Press {t:common.next}.', he: 'לחצו על "{t:common.next}".' },
        },
      ],
      // The pay screen is open: the place is held for the child.
      done: (f) => f.actions.has('prepare-enrolment-checkout') || f.actions.has('create-checkout'),
    },
    {
      who: { en: 'As a parent', he: 'כהורה' },
      text: { en: 'Pay (pretend card, nothing is charged).', he: 'שלמו (כרטיס לדוגמה, שום דבר לא מחויב).' },
      view: 'client',
      hints: payHints(),
      done: (f) => f.actions.has('confirm-mock-payment'),
    },
    {
      who: { en: 'As the studio', he: 'כסטודיו' },
      text: { en: 'See her place in the class, paid.', he: 'ראו את המקום שלה בחוג, אחרי תשלום.' },
      view: 'admin',
      start: '/admin/classes',
      hints: [
        {
          find: () => entryNamed(className()),
          tip: {
            en: 'You’re the studio again. The new class has its first place taken: Maya’s, already paid.',
            he: 'חזרתם להיות הסטודיו. בחוג החדש נתפס המקום הראשון: של מאיה, וכבר שולם.',
          },
        },
      ],
    },
  ],
};

/** id (VITE_DEMO_STUDIO) → that example studio's tour. */
export const TOURS: Record<string, Tour> = {
  appointments,
  ballet: dance,
};
