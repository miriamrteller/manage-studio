/**
 * The therapist example studio ("Quiet Corner Therapy", a made-up practice), built with
 * VITE_DEMO_STUDIO=therapist (vite.config.ts swaps ../seed for this module).
 *
 * The clients' records hold nothing about their health or why they come: only names, contact
 * details, bookings and payments, which is all the app needs.
 *
 * Prices are inside the d.co.il price list for psychologists
 * (https://www.d.co.il/priceList-40260/, Dec 2026): private session of 45–50 minutes ₪350–650,
 * CBT session ₪350–650, online session ₪250–500, parent guidance ₪350–600, supervision ₪200.
 * The coaching price is an example.
 */
import { appointmentsStudio } from '../appointments/build';

/** Labels for the demo bar's view switch. */
export const DEMO_VIEWS = {
  en: { admin: 'Therapist', client: 'Client' },
  he: { admin: 'מטפל/ת', client: 'מטופל/ת' },
} as const;

const studio = appointmentsStudio({
  id: 'therapist',
  idPrefix: 'd3000000',
  subdomain: 'quietcorner',
  name: 'Quiet Corner Therapy',
  // Therapists sign up on the general skin.
  skin: 'generic',
  // The website's therapist teal, dark enough for white text, with a soft sage.
  colours: { primary: '#0F766E', accent: '#CFE3DA' },
  location: { en: 'Clinic 3, 12 Demo Street, Jerusalem', he: 'קליניקה 3, רחוב הדוגמה 12, ירושלים' },
  paymentInstructions:
    'Pay after your session (cash, Bit or bank transfer).\nאפשר לשלם אחרי הפגישה (מזומן, ביט או העברה בנקאית).',
  services: {
    first: { name: { en: 'First meeting', he: 'פגישת היכרות' }, mins: 60, ils: 450 },
    session: { name: { en: 'Therapy session', he: 'פגישה טיפולית' }, mins: 50, ils: 400 },
    cbt: { name: { en: 'CBT session', he: 'פגישת CBT' }, mins: 50, ils: 420 },
    online: {
      name: { en: 'Online session (video)', he: 'פגישה אונליין (וידאו)' }, mins: 50, ils: 360,
      location: { en: 'Online', he: 'אונליין' },
    },
    parents: { name: { en: 'Parent guidance', he: 'הדרכת הורים' }, mins: 50, ils: 400 },
    coaching: { name: { en: 'Coaching session', he: 'פגישת אימון אישי (קואצ׳ינג)' }, mins: 60, ils: 350 },
    supervision: { name: { en: 'Supervision for therapists', he: 'הדרכה למטפלים' }, mins: 50, ils: 200 },
  },
  clients: [
    { n: 1, name: { en: 'Yonatan Peretz', he: 'יונתן פרץ' }, email: 'yonatan.peretz@example.com', phone: '052-611-3047' },
    { n: 2, name: { en: 'Michal Harari', he: 'מיכל הררי' }, email: 'michal.harari@example.com', phone: '054-388-1926' },
    { n: 3, name: { en: 'Avi Rosen', he: 'אבי רוזן' }, email: 'avi.rosen@example.com', phone: '050-274-8815' },
    { n: 4, name: { en: 'Tamar Navon', he: 'תמר נבון' }, email: 'tamar.navon@example.com', phone: '053-906-2751' },
    { n: 5, name: { en: 'Eli Katz', he: 'אלי כץ' }, email: 'eli.katz@example.com', phone: '058-417-6093' },
    { n: 6, name: { en: 'Ruth Amsalem', he: 'רות אמסלם' }, email: 'ruth.amsalem@example.com', phone: '052-835-4470' },
    { n: 7, name: { en: 'Daniel Stern', he: 'דניאל שטרן' }, email: 'daniel.stern@example.com', phone: '054-762-9318' },
    { n: 8, name: { en: 'Shoshana Ohana', he: 'שושנה אוחנה' }, email: 'shoshana.ohana@example.com', phone: '050-159-6284' },
  ],
  // Most clients come every week. Two past sessions were never paid; two to come are paid ahead.
  bookings: [
    [2, 'first', -34, 10, 0, 'bank_transfer'],
    [1, 'first', -29, 17, 0, 'bit'],
    [2, 'session', -27, 10, 0, 'bank_transfer'],
    [3, 'cbt', -25, 12, 0, 'cash'],
    [1, 'session', -22, 17, 0, 'bit'],
    [5, 'parents', -20, 19, 0, 'bit'],
    [3, 'cbt', -18, 12, 0, 'cash'],
    [1, 'session', -15, 17, 0, 'bit'],
    [6, 'coaching', -13, 11, 0, 'bank_transfer'],
    [3, 'cbt', -11, 12, 0, null],
    [1, 'session', -8, 17, 0, 'bit'],
    [7, 'supervision', -6, 9, 0, 'bank_transfer'],
    [8, 'online', -4, 18, 30, null],
    [4, 'first', -2, 13, 30, 'cash'],
    [1, 'session', 2, 17, 0, null],
    [2, 'session', 2, 10, 0, null],
    [3, 'cbt', 3, 12, 0, null],
    [5, 'parents', 4, 19, 0, 'bit'],
    [8, 'online', 5, 18, 0, 'bank_transfer'],
    [6, 'coaching', 6, 11, 0, null],
  ],
  weekdays: { open: '09:00', close: '20:00' },
  friday: null,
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
