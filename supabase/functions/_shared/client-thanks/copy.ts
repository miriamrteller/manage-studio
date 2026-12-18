/**
 * Thank-you emails to clients (owner, 16 Dec 2026: "super duper incredibly important").
 * Pure, plain text: the announcement layout escapes it. Each goes in the client's language.
 *
 *  - Payment screenshot received (any payment page or photo order).
 *  - Thank you for signing up, when the family pays the studio directly (Bit, bank, cash, cheque).
 *    They are enrolled only once the payment is confirmed (owner, 16 Dec), so it says how to pay.
 *    Card payments already get "Your enrolment is confirmed" (finalise-payment.ts).
 *  - Signed form received: the health declaration, or the studio's other signed form.
 *    Never repeats what was answered on the form.
 */
import { isolate } from "../bidi.ts";
import type { Language } from "../email-dist/i18n/languages.js";

function greeting(language: Language, name: string): string {
  const n = name.trim();
  if (language === "he") return n ? `שלום ${isolate(n)},` : "שלום,";
  return n ? `Hi ${n},` : "Hi,";
}

/** The client sent a payment screenshot. */
export function buildClientProofThanksEmail(i: {
  language: Language;
  studioName: string;
  recipientName: string;
  /** What the payment is for: the request's label, the class name or "3 photos". */
  what: string;
  /** Empty when not known. */
  totalFormatted: string;
}): { subject: string; body: string } {
  if (i.language === "he") {
    const about = [i.what ? isolate(i.what) : "", i.totalFormatted].filter(Boolean);
    const forWhat = about.length ? ` עבור ${about[0]}${about[1] ? ` (${about[1]})` : ""}` : "";
    return {
      subject: `תודה, קיבלנו את צילום המסך של התשלום – ${i.studioName}`,
      body:
        `${greeting("he", i.recipientName)}\n\n` +
        `תודה, קיבלנו את צילום המסך של התשלום${forWhat}.\n\n` +
        `נבדוק אותו ונשלח לכם מייל ברגע שהתשלום יאושר. אין צורך לעשות שום דבר נוסף.`,
    };
  }
  const forWhat = i.what ? ` for ${i.what}${i.totalFormatted ? ` (${i.totalFormatted})` : ""}` : (i.totalFormatted ? ` (${i.totalFormatted})` : "");
  return {
    subject: `Thank you, we've got your payment screenshot – ${i.studioName}`,
    body:
      `${greeting("en", i.recipientName)}\n\n` +
      `Thank you, we've got your payment screenshot${forWhat}.\n\n` +
      `We'll check it and email you as soon as it's confirmed. There's nothing else you need to do.`,
  };
}

export type EnrolPayStage =
  /** Bit / bank transfer picked: pay, then send the screenshot on the link. */
  | "send_proof"
  /** Cash / cheque picked: pay the studio. */
  | "pay_studio"
  /** The screenshot came with the enrolment: nothing left to do. */
  | "proof_sent";

export interface ClassLines {
  day?: string;
  time?: string;
  startDate?: string;
}

function classLines(language: Language, c: ClassLines): string {
  const rows = language === "he"
    ? [c.day && `יום: ${c.day}`, c.time && `שעה: ${c.time}`, c.startDate && `תאריך התחלה: ${c.startDate}`]
    : [c.day && `Day: ${c.day}`, c.time && `Time: ${c.time}`, c.startDate && `Starts: ${c.startDate}`];
  return rows.filter(Boolean).join("\n");
}

/** The family enrolled and pays the studio directly (not by card). */
export function buildClientEnrolThanksEmail(i: {
  language: Language;
  studioName: string;
  recipientName: string;
  /** The child's name when a parent enrolled them; null when the client enrolled themselves. */
  studentName: string | null;
  className: string;
  /** Empty when not known. */
  totalFormatted: string;
  /** "by Bit" / "בביט"; empty when not known. */
  payHow: string;
  stage: EnrolPayStage;
  classDetails: ClassLines;
  /** The enrolment pay page, where the screenshot is sent. */
  payUrl: string;
}): { subject: string; body: string } {
  const details = classLines(i.language, i.classDetails);
  if (i.language === "he") {
    const cls = isolate(i.className);
    const opening = i.studentName
      ? `תודה שבחרתם ב${cls} עבור ${isolate(i.studentName)}.`
      : `תודה שבחרת ב${cls}.`;
    const amount = i.totalFormatted ? ` ${i.totalFormatted}` : "";
    const how = i.payHow ? ` ${i.payHow}` : "";
    const next = i.stage === "proof_sent"
      ? `קיבלנו את צילום המסך של התשלום. ברגע שנאשר את התשלום, ההרשמה תושלם ותקבלו מייל אישור. אין צורך לעשות שום דבר נוסף.`
      : i.stage === "send_proof"
      ? `כדי להשלים את ההרשמה, נא לשלם${amount}${how} ולשלוח לנו צילום מסך:\n${i.payUrl}\n\nברגע שהתשלום יאושר, ההרשמה תושלם ותקבלו מייל אישור.`
      : `כדי להשלים את ההרשמה, נא לשלם${amount}${how} לסטודיו.\n\nברגע שהתשלום יאושר, ההרשמה תושלם ותקבלו מייל אישור.`;
    return {
      subject: i.studentName
        ? `איך משלימים את ההרשמה של ${i.studentName} – ${i.studioName}`
        : `איך משלימים את ההרשמה – ${i.studioName}`,
      body: `${greeting("he", i.recipientName)}\n\n${opening}\n\n${next}${details ? `\n\n${details}` : ""}`,
    };
  }
  const opening = i.studentName
    ? `Thank you for choosing ${i.className} for ${i.studentName}.`
    : `Thank you for choosing ${i.className}.`;
  const amount = i.totalFormatted ? ` ${i.totalFormatted}` : "";
  const how = i.payHow ? ` ${i.payHow}` : "";
  const next = i.stage === "proof_sent"
    ? `We've got your payment screenshot. Once we've confirmed the payment, the enrolment is complete and you'll get a confirmation email. There's nothing else you need to do.`
    : i.stage === "send_proof"
    ? `To complete the enrolment, please pay${amount}${how} and send us the screenshot here:\n${i.payUrl}\n\nOnce the payment is confirmed, the enrolment is complete and you'll get a confirmation email.`
    : `To complete the enrolment, please pay${amount}${how} at the studio.\n\nOnce the payment is confirmed, the enrolment is complete and you'll get a confirmation email.`;
  return {
    subject: i.studentName
      ? `Thank you – how to complete ${i.studentName}'s enrolment – ${i.studioName}`
      : `Thank you – how to complete your enrolment – ${i.studioName}`,
    body: `${greeting("en", i.recipientName)}\n\n${opening}\n\n${next}${details ? `\n\n${details}` : ""}`,
  };
}

/** A signed form came in. Health declaration wording when the studio asks for one. */
export function buildClientFormSignedEmail(i: {
  language: Language;
  studioName: string;
  recipientName: string;
  /** Whose form it is; null when the signer signed for themselves. */
  studentName: string | null;
  healthDeclaration: boolean;
}): { subject: string; body: string } {
  const end = i.language === "he" ? "היא נשמרה, ואין צורך לעשות שום דבר נוסף." : "It's saved, and there's nothing else you need to do.";
  if (i.language === "he") {
    const whose = i.studentName ? ` של ${isolate(i.studentName)}` : "";
    if (i.healthDeclaration) {
      return {
        subject: `תודה – קיבלנו את הצהרת הבריאות${i.studentName ? ` של ${i.studentName}` : ""}`,
        body: `${greeting("he", i.recipientName)}\n\nתודה שמילאתם את הצהרת הבריאות${whose}. ${end}`,
      };
    }
    return {
      subject: `תודה – קיבלנו את הטופס החתום – ${i.studioName}`,
      body: `${greeting("he", i.recipientName)}\n\nתודה שחתמתם על הטופס${whose}. הוא נשמר, ואין צורך לעשות שום דבר נוסף.`,
    };
  }
  const whose = i.studentName ? `${i.studentName}'s` : "your";
  if (i.healthDeclaration) {
    return {
      subject: `Thank you – we've got ${whose} health declaration`,
      body: `${greeting("en", i.recipientName)}\n\nThank you for filling in ${whose} health declaration. ${end}`,
    };
  }
  return {
    subject: `Thank you – we've got ${whose} signed form – ${i.studioName}`,
    body: `${greeting("en", i.recipientName)}\n\nThank you for signing ${whose} form. ${end}`,
  };
}
