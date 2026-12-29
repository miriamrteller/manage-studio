import type { Language } from './languages.js';

/** The words of a receipt's comment (receiptComment.ts), in every language. A new language adds its own here. */
export interface ReceiptWording {
  comment: string;
  /** When the day isn't known. */
  noDate: string;
  month: 'numeric' | 'long';
  /** What it was for when nothing more is known; the studio's own word goes in (config/studio-words.ts). */
  work: Record<'project' | 'appointment' | 'classes', string>;
  /** How a studio's sheet heads the column that says what the work was. */
  sheetHeadings: string;
}

const EN_KINDS = 'job|shoot|work|service|class|session|lesson|project|event|treatment';

export const RECEIPT_WORDING: Record<Language, ReceiptWording> = {
  en: {
    comment: 'Payment for {what}, received {date}',
    noDate: 'Payment for {what}',
    month: 'long',
    work: { project: '%a_project%', appointment: '%a_appointment%', classes: 'classes' },
    sheetHeadings: `(type|kind) of (${EN_KINDS})|(${EN_KINDS}) (type|kind)|service`,
  },
  he: {
    comment: 'תשלום עבור {what}, התקבל בתאריך {date}',
    noDate: 'תשלום עבור {what}',
    month: 'numeric',
    work: { project: '%project%', appointment: '%appointment%', classes: 'שיעורים' },
    sheetHeadings: 'סוג ה?(עבודה|צילום|צילומים|שירות|שיעור|חוג|אירוע|פרויקט|טיפול)|שירות',
  },
};
