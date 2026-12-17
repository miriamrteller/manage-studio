import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { applyOwnWordsAfterGreeting, applyOwnWordsToShell } from "./own-email-words.ts";
import { renderPhotographerEmail } from "./photographer-emails/render.ts";
import { renderWaiverReminderHtml } from "./render-waiver-reminder-email.ts";
import { renderPaymentReminderHtml } from "./render-payment-email.ts";

const waiver = renderWaiverReminderHtml({
  language: "en",
  schoolName: "Bella",
  recipientName: "Dana",
  className: "Kita 3-5",
  signUrl: "https://app.example.test/sign?x=1",
  isUrgent: false,
  primaryColor: "#7c3aed",
  accentColor: "#db2777",
}).html;

const payment = renderPaymentReminderHtml({
  language: "he",
  schoolName: "Bella",
  recipientName: "Dana",
  amountFormatted: "₪250",
  className: "Kita 3-5",
  dueDate: "1.1.2027",
  paymentUrl: "https://app.example.test/pay?x=1",
  description: "Noa — Kita 3-5",
  primaryColor: "#7c3aed",
  accentColor: "#db2777",
  intro: "נא להשלים את ההרשמה.",
});

Deno.test("no own words: the email is unchanged", () => {
  assertEquals(applyOwnWordsToShell(waiver, { message: "", signoff: " " }), waiver);
});

Deno.test("own message replaces only the intro; greeting, class, link and footer stay", () => {
  const html = applyOwnWordsToShell(waiver, { message: "Please sign today!\n\nThank you.", signoff: "See you soon", locked: "Kita 3-5" });
  assert(!html.includes("This is a reminder that your enrollment"));
  assertStringIncludes(html, ">Please sign today!</p>");
  assertStringIncludes(html, ">Thank you.</p>");
  for (const kept of ["Hi Dana,", "Kita 3-5", "https://app.example.test/sign?x=1", "©"]) assertStringIncludes(html, kept);
  assertStringIncludes(html, "<strong>Kita 3-5</strong>");
  // Inside the main content, not under the card.
  assert(html.indexOf("See you soon") < html.indexOf("</td></tr></tbody></table></td></tr></tbody></table><hr"));
  assert(html.indexOf("https://app.example.test/sign?x=1") < html.indexOf("See you soon"));
});

Deno.test("before: the intro stays under the studio's words (card link)", () => {
  const html = applyOwnWordsToShell(payment, { message: "תודה רבה!" }, "before");
  assertStringIncludes(html, "נא להשלים את ההרשמה.");
  assert(html.indexOf("תודה רבה!") < html.indexOf("נא להשלים את ההרשמה."));
  for (const kept of ["₪250", "Kita 3-5", "https://app.example.test/pay?x=1"]) assertStringIncludes(html, kept);
});

Deno.test("replace: names and class come back in a locked line; sign-off goes before Best regards", () => {
  const html = applyOwnWordsToShell(payment, { message: "שלום!", signoff: "נתראה", locked: "Noa — Kita 3-5" });
  assert(!html.includes("נא להשלים את ההרשמה."));
  assertStringIncludes(html, "<strong>Noa — Kita 3-5</strong>");
  assert(html.indexOf("נתראה") < html.indexOf("Best regards,"));
});

Deno.test("typed words are plain text, and $ signs are kept", () => {
  const html = applyOwnWordsToShell(waiver, { message: "<script>x</script> costs $& $1" });
  assert(!html.includes("<script>"));
  assertStringIncludes(html, "&lt;script&gt;x&lt;/script&gt; costs $&amp; $1");
});

Deno.test("quote email: own words replace the intro; price, date and button stay", () => {
  for (const language of ["en", "he"] as const) {
    const base = renderPhotographerEmail({
      key: "quote_sent",
      language,
      schoolName: "Lens",
      primaryColor: "#7c3aed",
      accentColor: "#db2777",
      variables: {
        recipientName: "Dana",
        quoteUrl: "https://app.example.test/q/1",
        totalFormatted: "₪1,200",
        validUntil: "1.1.2027",
        shootDate: "5.1.2027",
      },
    }).html;
    const html = applyOwnWordsAfterGreeting(base, { message: "Lovely to hear from you!", signoff: "Speak soon" });
    assert(html !== base, language);
    assertStringIncludes(html, "Lovely to hear from you!");
    assertStringIncludes(html, "Speak soon");
    for (const kept of ["Dana", "₪1,200", "https://app.example.test/q/1"]) assertStringIncludes(html, kept);
    assert(html.indexOf("Lovely to hear from you!") < html.indexOf("Speak soon"));
  }
});
