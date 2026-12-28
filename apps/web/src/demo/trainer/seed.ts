/**
 * The personal trainer example studio ("Steady Steps Training", a made-up trainer), built with
 * VITE_DEMO_STUDIO=trainer (vite.config.ts swaps ../seed for this module).
 *
 * Prices are inside the d.co.il price list for gyms and trainers
 * (https://www.d.co.il/priceList-27900/, Dec 2026): personal session of 45–60 minutes ₪100–200,
 * TRX personal session ₪120–300, session for two ₪150–350. The other prices are examples.
 */
import { appointmentsStudio } from '../appointments/build';

/** Labels for the demo bar's view switch. */
export const DEMO_VIEWS = {
  en: { admin: 'Trainer', client: 'Client' },
  he: { admin: 'מאמן/ת', client: 'מתאמן/ת' },
} as const;

const PARK = { en: 'Demo Park, by the main gate', he: 'פארק הדוגמה, ליד השער הראשי' };

const studio = appointmentsStudio({
  id: 'trainer',
  idPrefix: 'd4000000',
  subdomain: 'steadysteps',
  name: 'Steady Steps Training',
  // Trainers sign up on the general skin.
  skin: 'generic',
  // Deep blue with a warm sand.
  colours: { primary: '#1D4E89', accent: '#F3D9B1' },
  location: { en: 'Training room, 8 Demo Street, Modiin', he: 'חדר אימונים, רחוב הדוגמה 8, מודיעין' },
  paymentInstructions:
    'Pay after your session (cash, Bit or bank transfer).\nאפשר לשלם אחרי האימון (מזומן, ביט או העברה בנקאית).',
  services: {
    first: { name: { en: 'First session and training plan', he: 'אימון ראשון ותוכנית אימונים' }, mins: 75, ils: 220 },
    personal: { name: { en: 'Personal training', he: 'אימון אישי' }, mins: 60, ils: 180 },
    short: { name: { en: 'Short personal session', he: 'אימון אישי קצר' }, mins: 45, ils: 150 },
    pair: { name: { en: 'Training for two', he: 'אימון זוגי' }, mins: 60, ils: 260 },
    trx: { name: { en: 'TRX session', he: 'אימון TRX' }, mins: 45, ils: 190 },
    running: { name: { en: 'Running technique', he: 'טכניקת ריצה' }, mins: 60, ils: 170, location: PARK },
    review: { name: { en: 'Progress check and new plan', he: 'בדיקת התקדמות ותוכנית חדשה' }, mins: 30, ils: 120 },
  },
  clients: [
    { n: 1, name: { en: 'Amir Vaknin', he: 'אמיר וקנין' }, email: 'amir.vaknin@example.com', phone: '052-704-1583' },
    { n: 2, name: { en: 'Dana Segal', he: 'דנה סגל' }, email: 'dana.segal@example.com', phone: '054-631-9270' },
    { n: 3, name: { en: 'Noam Friedman', he: 'נועם פרידמן' }, email: 'noam.friedman@example.com', phone: '050-482-3316' },
    { n: 4, name: { en: 'Ruti Malka', he: 'רותי מלכה' }, email: 'ruti.malka@example.com', phone: '053-257-8049' },
    { n: 5, name: { en: 'Gil Baruch', he: 'גיל ברוך' }, email: 'gil.baruch@example.com', phone: '058-913-4062' },
    { n: 6, name: { en: 'Orly Tzur', he: 'אורלי צור' }, email: 'orly.tzur@example.com', phone: '052-368-7725' },
    { n: 7, name: { en: 'Shai Gabay', he: 'שי גבאי' }, email: 'shai.gabay@example.com', phone: '054-590-2148' },
    { n: 8, name: { en: 'Yael Regev', he: 'יעל רגב' }, email: 'yael.regev@example.com', phone: '050-846-1397' },
  ],
  // Early mornings and evenings, as trainers work. Two past sessions were never paid; two to come are paid ahead.
  bookings: [
    [1, 'first', -33, 7, 0, 'bit'],
    [2, 'first', -30, 18, 0, 'cash'],
    [1, 'personal', -26, 7, 0, 'bit'],
    [3, 'running', -24, 6, 30, 'bit'],
    [4, 'personal', -21, 19, 30, 'bank_transfer'],
    [1, 'personal', -19, 7, 0, 'bit'],
    [5, 'pair', -17, 20, 0, 'cash'],
    [2, 'trx', -14, 18, 0, null],
    [1, 'personal', -12, 7, 0, 'bit'],
    [6, 'short', -10, 8, 30, 'bit'],
    [4, 'personal', -7, 19, 30, 'bank_transfer'],
    [3, 'running', -5, 6, 30, null],
    [7, 'first', -3, 17, 0, 'cash'],
    [1, 'review', -1, 7, 0, 'bit'],
    [1, 'personal', 2, 7, 0, null],
    [2, 'trx', 2, 18, 0, null],
    [3, 'running', 3, 10, 0, 'bit'],
    [5, 'pair', 4, 20, 0, null],
    [6, 'short', 5, 8, 30, 'bank_transfer'],
    [8, 'first', 6, 16, 0, null],
  ],
  weekdays: { open: '06:30', close: '21:00' },
  friday: { open: '06:30', close: '12:30' },
});

export const {
  TENANT_ID,
  ADMIN_USER_ID,
  CLIENT_USER_ID,
  ADMIN_EMAIL,
  TENANT_SUBDOMAIN,
  DEMO_GALLERY_HOST,
  DEMO_INVOICE_HOST,
  DEMO_CONTRACT_HOST,
  DEMO_STUDIO_ID,
  DEMO_HOME,
  DEMO_CLIENT,
  buildSeed,
} = studio;
