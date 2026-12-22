/**
 * Email to the studio when a client sends a payment screenshot from a payment page
 * (/pay/:token or the enrolment pay step). Pure, plain text: the announcement layout
 * escapes it.
 */
import type { Language } from "../email-dist/i18n/languages.js";

export function buildStudioPaymentProofEmail(i: {
  language: Language;
  clientName: string;
  /** What the payment is for: the request's label or the class / booking name. */
  what: string;
  totalFormatted: string;
  /** e.g. "by Bit" / "בביט"; empty when not known. */
  payHow: string;
  /** Admin page with the screenshot. */
  proofsUrl: string;
}): { subject: string; body: string } {
  if (i.language === "he") {
    const how = i.payHow ? ` ${i.payHow}` : "";
    return {
      subject: `צילום מסך של תשלום: ${i.clientName}`,
      body:
        `${i.clientName} שלח/ה צילום מסך של התשלום${how} עבור ${i.what}, בסך ${i.totalFormatted}.\n\n` +
        `לצפייה בצילום המסך:\n${i.proofsUrl}\n\n` +
        `אחרי שבודקים שהכסף התקבל, רושמים את התשלום כרגיל.`,
    };
  }
  const how = i.payHow ? ` ${i.payHow}` : "";
  return {
    subject: `Payment screenshot: ${i.clientName}`,
    body:
      `${i.clientName} sent a screenshot of their payment${how} for ${i.what}, ${i.totalFormatted} in total.\n\n` +
      `See the screenshot:\n${i.proofsUrl}\n\n` +
      `Once you've checked the money is in, record the payment as usual.`,
  };
}

/**
 * Last line of every screenshot reminder: it may reach someone who already paid, or by mistake.
 * Shared with the photo shop reminder.
 */
export const PROOF_REMINDER_ENDING: Record<Language, string> = {
  en: "Already sent it, or paid another way? Thank you, and please ignore this email. If you think it reached you by mistake, just reply and we'll sort it out.",
  he: "כבר שלחתם, או ששילמתם בדרך אחרת? תודה רבה, ואפשר להתעלם מהמייל. נראה לכם שהוא הגיע בטעות? פשוט השיבו למייל ונסדר את זה.",
};

/**
 * To the client, at 1, 3 and 7 days: Bit / bank transfer were on offer on their payment page
 * and no screenshot has come yet (owner, 23 Nov 2026). Never says anything is blocked.
 */
export function buildClientPaymentProofReminderEmail(i: {
  language: Language;
  studioName: string;
  /** What the payment is for: the request's label or the class / booking name. */
  what: string;
  /** Empty when not known. */
  totalFormatted: string;
  /** The studio's ways, one paragraph each (payDirectWaysText). */
  ways: string;
  payUrl: string;
}): { subject: string; body: string } {
  if (i.language === "he") {
    const about = [i.what, i.totalFormatted].filter(Boolean).join(", ");
    return {
      subject: `תזכורת קטנה מ${i.studioName}: צילום מסך של התשלום`,
      body:
        `תזכורת קטנה לגבי התשלום${about ? ` (${about})` : ""}. אם שילמתם בביט או בהעברה בנקאית, נשמח לקבל צילום מסך של התשלום. כך הסטודיו יוכל לשייך אותו אליכם.\n\n` +
        (i.ways ? `אם עוד לא שילמתם, ככה משלמים לסטודיו:\n${i.ways}\n\n` : "") +
        `לשליחת צילום המסך:\n${i.payUrl}\n\n` +
        PROOF_REMINDER_ENDING.he,
    };
  }
  const about = [i.what, i.totalFormatted].filter(Boolean).join(", ");
  return {
    subject: `A small reminder from ${i.studioName}: your payment screenshot`,
    body:
      `A small reminder about your payment${about ? ` (${about})` : ""}. If you've paid by Bit or bank transfer, could you send us a screenshot of the payment? It helps the studio match it to you.\n\n` +
      (i.ways ? `If you haven't paid yet, here's how to pay the studio:\n${i.ways}\n\n` : "") +
      `Send the screenshot here:\n${i.payUrl}\n\n` +
      PROOF_REMINDER_ENDING.en,
  };
}
