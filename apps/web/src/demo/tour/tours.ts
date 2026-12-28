/**
 * The tour of each example studio: the same story in each (add, book, pay, see it
 * paid), on that studio's own screens. To add a field's example studio, add its
 * tour here under the same id as VITE_DEMO_STUDIO.
 *
 * Things to press are found by the app's own words (find.ts), so the tour follows
 * the screens in both languages and keeps working when the wording changes.
 */
import { DANCE_NAMESPACE, PHOTOGRAPHER_NAMESPACE } from '@/i18n/verticalNamespace';
import { byLabel, byText, chooseOption, setField, shown, words } from './find';
import { tourLanguage } from './engine';
import { pickText } from '@shared/i18n/languages';
import type { Tour, TourStep, Words } from './types';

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

/* ── Appointments: beauty studio, therapist, personal trainer ─────────── */

/** What differs between the example studios that work by appointment: the service the tour adds, and its words. */
interface AppointmentWords {
  service: Words;
  price: string;
  studio: Words;
  client: Words;
  add: Words;
  book: Words;
  /** Pick the new service, as the client. */
  pick: Words;
  see: Words;
  /** The last tip: the paid booking in the Diary. */
  paid: Words;
}

function appointmentsTour(w: AppointmentWords): Tour {
  const serviceName = () => pickText(w.service, tourLanguage());
  return {
    steps: [
      {
        who: w.studio,
        text: w.add,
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
              setField(byLabel(words('scheduling.services.name')), serviceName());
              setField(byLabel(words('scheduling.services.price')), w.price);
            },
          },
        ],
        done: (f) => f.actions.has('insert:offerings'),
      },
      {
        who: w.client,
        text: w.book,
        view: 'client',
        start: '/book',
        hints: [
          {
            find: () => byText(btn, serviceName(), { prefix: true }),
            tip: w.pick,
          },
          {
            find: () =>
              byText('*', words('scheduling.book.availability_for', { service: serviceName() }))
                ? byText(btn, words('scheduling.book.next_available_slot'))
                : null,
            tip: {
              en: 'Press {t:scheduling.book.next_available_slot} to jump to the first free time.',
              he: 'לחצו על "{t:scheduling.book.next_available_slot}" כדי לקפוץ לשעה הפנויה הראשונה.',
            },
          },
          {
            find: () =>
              byText('*', words('scheduling.book.availability_for', { service: serviceName() })) ? shown('.fc-event') : null,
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
        who: w.client,
        text: { en: 'Pay (pretend card, nothing is charged).', he: 'שלמו (כרטיס לדוגמה, שום דבר לא מחויב).' },
        view: 'client',
        hints: payHints(),
        done: (f) => f.actions.has('confirm-mock-payment'),
      },
      {
        who: w.studio,
        text: w.see,
        view: 'admin',
        start: '/admin/bookings/diary',
        hints: [
          {
            find: () => entryNamed(serviceName()),
            tip: w.paid,
          },
        ],
      },
    ],
  };
}

const appointments = appointmentsTour({
  service: { en: 'Gel manicure', he: 'מניקור ג׳ל' },
  price: '150',
  studio: { en: 'As the studio', he: 'כסטודיו' },
  client: { en: 'As a client', he: 'כלקוחה' },
  add: { en: 'Add a treatment clients can book.', he: 'הוסיפו טיפול שלקוחות יכולות לקבוע.' },
  book: { en: 'Book it at a free time.', he: 'קבעו אותו בשעה פנויה.' },
  pick: { en: 'You’re the client now. Pick the new treatment.', he: 'עכשיו אתם הלקוחה. בחרו את הטיפול החדש.' },
  see: { en: 'See it paid in the Diary.', he: 'ראו שהתור שולם, ביומן.' },
  paid: {
    en: 'You’re the studio again. Here’s the booking in your Diary, already paid.',
    he: 'חזרתם להיות הסטודיו. הנה התור ביומן, כבר שולם.',
  },
});

const therapist = appointmentsTour({
  service: { en: 'Stress management session', he: 'פגישה לניהול לחצים' },
  price: '400',
  studio: { en: 'As the therapist', he: 'כמטפל/ת' },
  client: { en: 'As a client', he: 'כמטופל/ת' },
  add: { en: 'Add a session clients can book.', he: 'הוסיפו פגישה שמטופלים יכולים לקבוע.' },
  book: { en: 'Book it at a free time.', he: 'קבעו אותה בשעה פנויה.' },
  pick: { en: 'You’re the client now. Pick the new session.', he: 'עכשיו אתם המטופל/ת. בחרו את הפגישה החדשה.' },
  see: { en: 'See it paid in the Diary.', he: 'ראו שהפגישה שולמה, ביומן.' },
  paid: {
    en: 'You’re the therapist again. Here’s the session in your Diary, already paid.',
    he: 'חזרתם להיות המטפל/ת. הנה הפגישה ביומן, כבר שולמה.',
  },
});

const trainer = appointmentsTour({
  service: { en: 'Strength session', he: 'אימון כוח' },
  price: '180',
  studio: { en: 'As the trainer', he: 'כמאמן/ת' },
  client: { en: 'As a client', he: 'כמתאמן/ת' },
  add: { en: 'Add a session clients can book.', he: 'הוסיפו אימון שמתאמנים יכולים לקבוע.' },
  book: { en: 'Book it at a free time.', he: 'קבעו אותו בשעה פנויה.' },
  pick: { en: 'You’re the client now. Pick the new session.', he: 'עכשיו אתם המתאמן/ת. בחרו את האימון החדש.' },
  see: { en: 'See it paid in the Diary.', he: 'ראו שהאימון שולם, ביומן.' },
  paid: {
    en: 'You’re the trainer again. Here’s the session in your Diary, already paid.',
    he: 'חזרתם להיות המאמן/ת. הנה האימון ביומן, כבר שולם.',
  },
});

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
  namespace: DANCE_NAMESPACE,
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

/* ── Photographer (Projects) ──────────────────────────────────────────── */

/** The example client who is signed in as "Client" (seed.ts DEMO_CLIENT). */
const PHOTO_CLIENT = 'Daniel Avraham';

/** 10:00 three weeks from today, for the shoot form (datetime-local). */
function shootStart(): string {
  const d = new Date(Date.now() + 21 * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T10:00`;
}

/** The new shoot form names the picked client under the search ("Client: Daniel Avraham"). */
function clientPicked(): boolean {
  const form = shown('form');
  if (!form) return false;
  for (const el of form.querySelectorAll('p, div, span')) {
    if (el.children.length <= 1 && el.textContent?.trim().endsWith(PHOTO_CLIENT) && !el.closest('li, button')) return true;
  }
  return false;
}

const photographer: Tour = {
  namespace: PHOTOGRAPHER_NAMESPACE,
  steps: [
    {
      who: { en: 'As the photographer', he: 'כצלם/ת' },
      text: { en: 'Book a shoot for a client and send the quote.', he: 'קבעו צילום ללקוח ושלחו הצעת מחיר.' },
      view: 'admin',
      start: '/admin/projects',
      hints: [
        {
          find: () => shown('[data-tour="shoots-new"]'),
          tip: { en: 'Press {t:pages.jobs.new}.', he: 'לחצו על "{t:pages.jobs.new}".' },
        },
        {
          find: () => (clientPicked() ? null : byLabel(words('pages.jobs.client_search'))),
          tip: { en: `We typed the client’s name. Pick ${PHOTO_CLIENT}.`, he: `הקלדנו את שם הלקוח. בחרו את ${PHOTO_CLIENT}.` },
          prefill: (el) => setField(el, PHOTO_CLIENT.split(' ')[0]),
        },
        {
          find: () => byText('li button', PHOTO_CLIENT, { prefix: true }),
          tip: { en: `Pick ${PHOTO_CLIENT}.`, he: `בחרו את ${PHOTO_CLIENT}.` },
        },
        {
          find: () => (clientPicked() ? byText(btn, words('pages.jobs.create_and_quote')) : null),
          tip: {
            en: 'We filled in the package and a date. Press {t:pages.jobs.create_and_quote}.',
            he: 'מילאנו חבילה ותאריך. לחצו על "{t:pages.jobs.create_and_quote}".',
          },
          prefill: () => setField(byLabel(words('pages.jobs.starts_at')), shootStart()),
        },
      ],
      done: (f) => f.actions.has('insert:quotes') || f.actions.has('mark_quote_sent'),
    },
    {
      who: { en: 'As the client', he: 'כלקוח/ה' },
      text: { en: 'Open the quote from the email and accept it.', he: 'פתחו את הצעת המחיר מהמייל ואשרו אותה.' },
      view: 'client',
      hints: [
        {
          find: () => shown('[data-tour="demo-outbox"]'),
          tip: {
            en: 'You’re the client now. The quote came by email: open Sent messages.',
            he: 'עכשיו אתם הלקוח. הצעת המחיר הגיעה במייל: פתחו את "הודעות שנשלחו".',
          },
        },
        {
          find: () => shown('.demo-link[href*="/quote/"]'),
          tip: { en: 'Open the quote, as the client would.', he: 'פתחו את הצעת המחיר, כמו שהלקוח היה עושה.' },
        },
        {
          find: () => byText(btn, words('pages.public_quote.accept_and_pay')),
          tip: { en: 'Press {t:pages.public_quote.accept_and_pay}.', he: 'לחצו על "{t:pages.public_quote.accept_and_pay}".' },
        },
      ],
      done: (f) => f.actions.has('accept-quote'),
    },
    {
      who: { en: 'As the client', he: 'כלקוח/ה' },
      text: { en: 'Pay the deposit (pretend card, nothing is charged).', he: 'שלמו מקדמה (כרטיס לדוגמה, שום דבר לא מחויב).' },
      view: 'client',
      hints: [
        {
          find: () => byText(btn, words('pages.pay.payNow')),
          tip: {
            en: 'This is a pretend card, so nothing is charged. Press {t:pages.pay.payNow}.',
            he: 'זה כרטיס לדוגמה, אז שום דבר לא מחויב. לחצו על "{t:pages.pay.payNow}".',
          },
        },
      ],
      done: (f) => f.hash.includes('result=success'),
    },
    {
      who: { en: 'As the photographer', he: 'כצלם/ת' },
      text: { en: 'See the shoot in the Diary, deposit paid.', he: 'ראו את הצילום ביומן, עם המקדמה ששולמה.' },
      view: 'admin',
      start: '/admin/bookings/diary',
      hints: [
        {
          find: () => entryNamed(PHOTO_CLIENT),
          tip: {
            en: 'You’re the photographer again. Here’s the shoot in your Diary: deposit paid, so it’s confirmed.',
            he: 'חזרתם להיות הצלם/ת. הנה הצילום ביומן: המקדמה שולמה, ולכן הוא מאושר.',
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
  photographer,
  therapist,
  trainer,
};
