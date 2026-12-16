/**
 * Thank-you emails to clients (owner, 16 Dec 2026: "super duper incredibly important").
 * Pure, plain text: the announcement layout escapes it. Each goes in the client's language.
 *
 *  - Payment screenshot received (any payment page or photo order).
 *  - Thank you for enrolling, when the family pays the studio directly (Bit, bank, cash, cheque).
 *    Card payments already get "Your enrolment is confirmed" (finalise-payment.ts).
 *  - Signed form received: the health declaration, or the studio's other signed form.
 *    Never repeats what was answered on the form.
 */
import { isolate } from "../bidi.ts";

export type Lang = "en" | "he";

function greeting(language: Lang, name: string): string {
  const n = name.trim();
  if (language === "he") return n ? `שלום ${isolate(n)},` : "שלום,";
  return n ? `Hi ${n},` : "Hi,";
}

/** The client sent a payment screenshot. */
export function buildClientProofThanksEmail(i: {
  language: Lang;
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

function classLines(language: Lang, c: ClassLines): string {
  const rows = language === "he"
    ? [c.day && `יום: ${c.day}`, c.time && `שעה: ${c.time}`, c.startDate && `תאריך התחלה: ${c.startDate}`]
    : [c.day && `Day: ${c.day}`, c.time && `Time: ${c.time}`, c.startDate && `Starts: ${c.startDate}`];
  return rows.filter(Boolean).join("\n");
}

/** The family enrolled and pays the studio directly (not by card). */
export function buildClientEnrolThanksEmail(i: {
  language: Lang;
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
      ? `תודה שרשמתם את ${isolate(i.studentName)} ל${cls}. המקום שמור.`
      : `תודה שנרשמת ל${cls}. המקום שלך שמור.`;
    const amount = i.totalFormatted ? ` ${i.totalFormatted}` : "";
    const how = i.payHow ? ` ${i.payHow}` : "";
    const next = i.stage === "proof_sent"
      ? `קיבלנו גם את צילום המסך של התשלום. נבדוק אותו ונשלח לכם מייל ברגע שהתשלום יאושר. אין צורך לעשות שום דבר נוסף.`
      : i.stage === "send_proof"
      ? `כדי לסיים, נא לשלם${amount}${how} ולשלוח לנו צילום מסך:\n${i.payUrl}\n\nתקבלו מייל אישור ברגע שהתשלום יאושר.`
      : `כדי לסיים, נא לשלם${amount}${how} לסטודיו.\n\nתקבלו מייל אישור ברגע שהתשלום יאושר.`;
    return {
      subject: i.studentName
        ? `תודה על ההרשמה של ${i.studentName} – ${i.studioName}`
        : `תודה על ההרשמה – ${i.studioName}`,
      body: `${greeting("he", i.recipientName)}\n\n${opening}\n\n${next}${details ? `\n\n${details}` : ""}`,
    };
  }
  const opening = i.studentName
    ? `Thank you for enrolling ${i.studentName} in ${i.className}. Their place is saved.`
    : `Thank you for enrolling in ${i.className}. Your place is saved.`;
  const amount = i.totalFormatted ? ` ${i.totalFormatted}` : "";
  const how = i.payHow ? ` ${i.payHow}` : "";
  const next = i.stage === "proof_sent"
    ? `We've got your payment screenshot too. We'll check it and email you as soon as it's confirmed. There's nothing else you need to do.`
    : i.stage === "send_proof"
    ? `To finish, please pay${amount}${how} and send us the screenshot here:\n${i.payUrl}\n\nYou'll get a confirmation email once the payment is confirmed.`
    : `To finish, please pay${amount}${how} at the studio.\n\nYou'll get a confirmation email once the payment is confirmed.`;
  return {
    subject: i.studentName
      ? `Thank you for enrolling ${i.studentName} – ${i.studioName}`
      : `Thank you for enrolling – ${i.studioName}`,
    body: `${greeting("en", i.recipientName)}\n\n${opening}\n\n${next}${details ? `\n\n${details}` : ""}`,
  };
}

/** A signed form came in. Health declaration wording when the studio asks for one. */
export function buildClientFormSignedEmail(i: {
  language: Lang;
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
