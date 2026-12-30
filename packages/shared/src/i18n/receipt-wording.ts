import type { Language } from './languages.js';

/** What the money was: a payment, a deposit before the work, or what was left to pay after it. */
export type ReceiptPart = 'payment' | 'deposit' | 'balance';

/** Things a business is paid for that aren't its main work, when its sheet says so. */
export type ReceiptThing =
  | 'album'
  | 'editing'
  | 'prints'
  | 'travel'
  | 'teaching'
  | 'lesson'
  | 'coaching'
  | 'workshop'
  | 'consultation';

/** The words of a receipt's comment (receiptComment.ts), in every language. A new language adds its own here. */
export interface ReceiptWording {
  comment: Record<ReceiptPart, string>;
  /** When the day isn't known. */
  noDate: Record<ReceiptPart, string>;
  /** "The day the money came in", as one detail of a comment chosen in Receipt settings. */
  received: string;
  /** The client's phone, beside their address. */
  phone: string;
  month: 'numeric' | 'long';
  /** What it was for when nothing more is known; the studio's own word goes in (config/studio-words.ts). */
  work: Record<'project' | 'appointment' | 'classes', string>;
  things: Record<ReceiptThing, string>;
  /** How a studio's sheet heads the column that says what the work was. */
  sheetHeadings: string;
  /** How a sheet heads the column that says what kind of payment it was ("deposit", "album"). */
  payHeadings: string;
  /** Words looked for in that column, and in a payment's own name. Only these are ever used from it, never the rest of what is written there. */
  known: Record<Exclude<ReceiptPart, 'payment'> | ReceiptThing, string>;
}

const EN_KINDS = 'job|shoot|work|service|class|session|lesson|project|event|treatment';

export const RECEIPT_WORDING: Record<Language, ReceiptWording> = {
  en: {
    comment: {
      payment: 'Payment for {what}, received {date}',
      deposit: 'Deposit for {what}, received {date}',
      balance: 'Balance for {what}, received {date}',
    },
    received: 'received {date}',
    phone: 'Tel. {phone}',
    noDate: { payment: 'Payment for {what}', deposit: 'Deposit for {what}', balance: 'Balance for {what}' },
    month: 'long',
    work: { project: '%a_project%', appointment: '%a_appointment%', classes: 'classes' },
    things: {
      album: 'an album',
      editing: 'editing',
      prints: 'prints',
      travel: 'travel',
      teaching: 'teaching',
      lesson: 'a lesson',
      coaching: 'coaching',
      workshop: 'a workshop',
      consultation: 'a consultation',
    },
    sheetHeadings: `(type|kind) of (${EN_KINDS})|(${EN_KINDS}) (type|kind)|service`,
    payHeadings: '(payment )?(type|kind)|(type|kind) of payment|payment for',
    known: {
      deposit: 'deposit|advance|down payment|retainer',
      balance: 'balance|final payment|remainder',
      album: 'albums?',
      editing: 'edits?|editing|retouch(ing)?',
      prints: 'prints?|canvas(es)?',
      travel: 'travel|transport(ation)?|mileage',
      teaching: 'teaching',
      lesson: 'lessons?',
      coaching: 'coaching',
      workshop: 'workshops?',
      consultation: 'consult(ation|ing|ancy)?',
    },
  },
  he: {
    comment: {
      payment: 'תשלום עבור {what}, התקבל בתאריך {date}',
      deposit: 'מקדמה עבור {what}, התקבלה בתאריך {date}',
      balance: 'יתרת תשלום עבור {what}, התקבלה בתאריך {date}',
    },
    received: 'התקבל בתאריך {date}',
    phone: 'טל׳ {phone}',
    noDate: { payment: 'תשלום עבור {what}', deposit: 'מקדמה עבור {what}', balance: 'יתרת תשלום עבור {what}' },
    month: 'numeric',
    work: { project: '%project%', appointment: '%appointment%', classes: 'שיעורים' },
    things: {
      album: 'אלבום',
      editing: 'עריכה',
      prints: 'הדפסות',
      travel: 'נסיעות',
      teaching: 'הוראה',
      lesson: 'שיעור',
      coaching: 'אימון אישי',
      workshop: 'סדנה',
      consultation: 'ייעוץ',
    },
    sheetHeadings: 'סוג ה?(עבודה|צילום|צילומים|שירות|שיעור|חוג|אירוע|פרויקט|טיפול)|שירות',
    payHeadings: 'סוג( ה?תשלום)?|תשלום עבור',
    known: {
      deposit: 'ה?מקדמה|פיקדון|דמי קדימה',
      balance: 'ה?יתרה|יתרת( ה?תשלום)?|תשלום (סופי|אחרון)',
      album: 'אלבום|אלבומים',
      editing: 'עריכה|עריכת|ריטוש',
      prints: 'הדפסה|הדפסות|קנבס',
      travel: 'נסיעה|נסיעות|הסעה|הסעות',
      teaching: 'הוראה',
      lesson: 'שיעור|שיעורים',
      coaching: 'אימון אישי|קואצ׳ינג|קואצ\'ינג',
      workshop: 'סדנה|סדנא|סדנאות',
      consultation: 'ייעוץ',
    },
  },
};
