import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildClientEnrolThanksEmail, buildClientFormSignedEmail, buildClientProofThanksEmail } from "./copy.ts";

const strip = (s: string) => s.replace(/[⁦-⁩]/g, "");

Deno.test("screenshot thank-you: EN says what, amount and that nothing else is needed", () => {
  const e = buildClientProofThanksEmail({
    language: "en",
    studioName: "Studio",
    recipientName: "Parent",
    what: "Ballet age 4-5",
    totalFormatted: "₪250.00",
  });
  assertEquals(e.subject, "Thank you, we've got your payment screenshot – Studio");
  assertStringIncludes(e.body, "Hi Parent,");
  assertStringIncludes(e.body, "your payment screenshot for Ballet age 4-5 (₪250.00).");
  assertStringIncludes(e.body, "We'll check it and email you as soon as it's confirmed. There's nothing else you need to do.");
});

Deno.test("screenshot thank-you: HE, and no amount or name", () => {
  const e = buildClientProofThanksEmail({ language: "he", studioName: "סטודיו", recipientName: "", what: "בלט", totalFormatted: "" });
  assertEquals(e.subject, "תודה, קיבלנו את צילום המסך של התשלום – סטודיו");
  assert(strip(e.body).startsWith("שלום,"));
  assertStringIncludes(strip(e.body), "קיבלנו את צילום המסך של התשלום עבור בלט.");
  assertStringIncludes(e.body, "נבדוק אותו ונשלח לכם מייל ברגע שהתשלום יאושר. אין צורך לעשות שום דבר נוסף.");
});

const enrol = {
  studioName: "Studio",
  recipientName: "Parent",
  studentName: "Child" as string | null,
  className: "Ballet",
  totalFormatted: "₪250.00",
  payHow: "by Bit",
  classDetails: { day: "Wednesday", time: "16:00–16:45", startDate: "Wednesday, 16 December" },
  payUrl: "https://studio.example/enrol/pay/e1?t=x",
};

Deno.test("enrolment thank-you: EN, Bit: pay, send the screenshot, class details", () => {
  const e = buildClientEnrolThanksEmail({ ...enrol, language: "en", stage: "send_proof" });
  assertEquals(e.subject, "Thank you – how to complete Child's enrolment – Studio");
  assertStringIncludes(e.body, "Thank you for choosing Ballet for Child.");
  assertStringIncludes(e.body, "To complete the enrolment, please pay ₪250.00 by Bit and send us the screenshot here:\nhttps://studio.example/enrol/pay/e1?t=x");
  assertStringIncludes(e.body, "Once the payment is confirmed, the enrolment is complete and you'll get a confirmation email.");
  assertStringIncludes(e.body, "Day: Wednesday\nTime: 16:00–16:45\nStarts: Wednesday, 16 December");
});

Deno.test("enrolment thank-you: EN, cash, enrolling themselves: no link", () => {
  const e = buildClientEnrolThanksEmail({ ...enrol, language: "en", studentName: null, payHow: "in cash", stage: "pay_studio" });
  assertEquals(e.subject, "Thank you – how to complete your enrolment – Studio");
  assertStringIncludes(e.body, "Thank you for choosing Ballet.");
  assertStringIncludes(e.body, "please pay ₪250.00 in cash at the studio.");
  assert(!e.body.includes("https://"));
});

Deno.test("enrolment thank-you: screenshot already sent says nothing else is needed", () => {
  const e = buildClientEnrolThanksEmail({ ...enrol, language: "en", stage: "proof_sent" });
  assertStringIncludes(e.body, "We've got your payment screenshot. Once we've confirmed the payment, the enrolment is complete");
  assert(!e.body.includes("https://"));
});

Deno.test("enrolment thank-you: HE", () => {
  const e = buildClientEnrolThanksEmail({ ...enrol, language: "he", studentName: "ילדה", className: "בלט", payHow: "בביט", classDetails: { day: "רביעי" }, stage: "send_proof" });
  assertEquals(e.subject, "איך משלימים את ההרשמה של ילדה – Studio");
  const b = strip(e.body);
  assertStringIncludes(b, "תודה שבחרתם בבלט עבור ילדה.");
  assertStringIncludes(b, "נא לשלם ₪250.00 בביט ולשלוח לנו צילום מסך:");
  assertStringIncludes(b, "ברגע שהתשלום יאושר, ההרשמה תושלם ותקבלו מייל אישור.");
  assertStringIncludes(b, "יום: רביעי");
});

Deno.test("signed form thank-you: health declaration, EN and HE, never the answers", () => {
  const en = buildClientFormSignedEmail({ language: "en", studioName: "Studio", recipientName: "Parent", studentName: "Child", healthDeclaration: true });
  assertEquals(en.subject, "Thank you – we've got Child's health declaration");
  assertStringIncludes(en.body, "Thank you for filling in Child's health declaration. It's saved, and there's nothing else you need to do.");
  const self = buildClientFormSignedEmail({ language: "en", studioName: "Studio", recipientName: "Adult", studentName: null, healthDeclaration: true });
  assertStringIncludes(self.body, "filling in your health declaration");
  const he = buildClientFormSignedEmail({ language: "he", studioName: "סטודיו", recipientName: "הורה", studentName: "ילדה", healthDeclaration: true });
  assertStringIncludes(strip(he.body), "תודה שמילאתם את הצהרת הבריאות של ילדה. היא נשמרה, ואין צורך לעשות שום דבר נוסף.");
});

Deno.test("signed form thank-you: other forms say 'form'", () => {
  const en = buildClientFormSignedEmail({ language: "en", studioName: "Studio", recipientName: "A", studentName: null, healthDeclaration: false });
  assertStringIncludes(en.body, "Thank you for signing your form.");
  const he = buildClientFormSignedEmail({ language: "he", studioName: "סטודיו", recipientName: "A", studentName: null, healthDeclaration: false });
  assertStringIncludes(he.body, "תודה שחתמתם על הטופס. הוא נשמר");
});
