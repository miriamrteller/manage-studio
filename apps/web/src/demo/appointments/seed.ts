/**
 * The Appointments example studio ("Willow Skin & Beauty", a made-up beauty room), built with
 * VITE_DEMO_STUDIO=appointments (vite.config.ts swaps ../seed for this module).
 *
 * Prices are near the middle of the d.co.il price list for beauty treatments
 * (https://www.d.co.il/priceList-27840/, Dec 2026): facial ₪324–648, eyebrow shaping ₪43–97,
 * brow lamination ₪200, lash lift ₪220–250, gel polish ₪65–162, spa pedicure ₪130–270,
 * full leg wax ₪87–168.
 */
import { appointmentsStudio } from './build';

/** Labels for the demo bar's view switch. */
export const DEMO_VIEWS = {
  en: { admin: 'Studio', client: 'Client' },
  he: { admin: 'סטודיו', client: 'לקוחה' },
} as const;

const studio = appointmentsStudio({
  id: 'appointments',
  idPrefix: 'd2000000',
  subdomain: 'willow',
  name: 'Willow Skin & Beauty',
  skin: 'beautician',
  // Deep rose with a warm nude: the soft, warm look most beauty rooms use.
  colours: { primary: '#8A4F5E', accent: '#E9C9B5' },
  features: ['ui:theme.beautician'],
  location: 'Room 2, 5 Demo Street, Ramat Gan',
  paymentInstructions:
    'Pay at the studio after your treatment (cash, Bit or bank transfer).\nאפשר לשלם בסטודיו אחרי הטיפול (מזומן, ביט או העברה בנקאית).',
  services: {
    facial: { name: 'Classic facial', mins: 60, ils: 380 },
    deepFacial: { name: 'Deep-cleansing facial', mins: 75, ils: 420 },
    antiAgeing: { name: 'Anti-ageing facial', mins: 75, ils: 480 },
    brows: { name: 'Eyebrow shaping', mins: 20, ils: 70 },
    browsLip: { name: 'Eyebrows and upper lip', mins: 30, ils: 85 },
    lamination: { name: 'Brow lamination', mins: 45, ils: 200 },
    lashLift: { name: 'Lash lift', mins: 60, ils: 230 },
    gel: { name: 'Gel polish (natural nails)', mins: 45, ils: 120 },
    pedicure: { name: 'Spa pedicure', mins: 60, ils: 190 },
    legWax: { name: 'Full leg wax', mins: 45, ils: 130 },
  },
  clients: [
    { n: 1, name: 'Noa Shalev', email: 'noa.shalev@example.com', phone: '052-640-1182' },
    { n: 2, name: 'Liron Azulay', email: 'liron.azulay@example.com', phone: '054-219-7730' },
    { n: 3, name: 'Shani Biton', email: 'shani.biton@example.com', phone: '050-377-5604' },
    { n: 4, name: 'Tal Mor', email: 'tal.mor@example.com', phone: '053-812-4419' },
    { n: 5, name: 'Keren Dahan', email: 'keren.dahan@example.com', phone: '058-205-3367' },
    { n: 6, name: 'Inbar Golan', email: 'inbar.golan@example.com', phone: '052-993-0821', allergies: 'Sensitive skin: patch test before new products.' },
    { n: 7, name: 'Hadas Levy', email: 'hadas.levy@example.com', phone: '054-460-2258' },
    { n: 8, name: 'Rotem Sasson', email: 'rotem.sasson@example.com', phone: '050-731-6640' },
  ],
  // Two past ones were never paid, so "Owed to you" has something in it; two to come are paid ahead.
  bookings: [
    [2, 'facial', -34, 10, 0, 'cash'],
    [3, 'gel', -30, 16, 30, 'bit'],
    [4, 'lashLift', -27, 12, 0, 'cash'],
    [1, 'browsLip', -24, 18, 0, 'bit'],
    [5, 'pedicure', -20, 11, 0, 'cash'],
    [6, 'deepFacial', -16, 9, 30, 'bank_transfer'],
    [3, 'gel', -13, 17, 0, null],
    [7, 'legWax', -10, 14, 0, 'cash'],
    [8, 'antiAgeing', -6, 10, 30, 'bit'],
    [2, 'brows', -4, 18, 30, null],
    [4, 'lamination', -2, 13, 0, 'cash'],
    [1, 'facial', 2, 10, 0, null],
    [5, 'gel', 2, 16, 0, null],
    [6, 'brows', 3, 9, 0, 'bit'],
    [7, 'pedicure', 4, 12, 0, null],
    [8, 'lashLift', 6, 17, 30, 'bank_transfer'],
  ],
  weekdays: { open: '09:00', close: '19:00' },
  friday: { open: '08:30', close: '13:30' },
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
