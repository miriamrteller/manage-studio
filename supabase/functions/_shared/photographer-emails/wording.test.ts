import { assertStringIncludes, assert } from "jsr:@std/assert@1";
import { renderPhotographerEmail } from "./render.ts";

const reminder = (language: "en" | "he", vertical: string | null) =>
  renderPhotographerEmail({
    key: "shoot_reminder",
    language,
    schoolName: "Studio",
    primaryColor: "#7c3aed",
    accentColor: "#db2777",
    variables: { recipientName: "Dana", shootDate: "5.1.2027", shootTime: "10:00", location: "Here" },
    vertical,
  });

Deno.test("project studios' clients read 'booking'; photographers keep 'shoot'", () => {
  const other = reminder("en", "generic");
  assertStringIncludes(other.html, "your booking is in two days");
  assertStringIncludes(other.subject, "your booking with Studio");
  assert(!/shoot/i.test(other.subject));

  const photographer = reminder("en", "photographer");
  assertStringIncludes(photographer.html, "your shoot is coming up in two days");
  assertStringIncludes(photographer.subject, "your shoot with Studio");

  assertStringIncludes(reminder("he", null).html, "המועד שקבענו בעוד יומיים");
  assertStringIncludes(reminder("he", "photographer").html, "הצילום שלך בעוד יומיים");
});

Deno.test("photographers' booking confirmed steps keep their wording", () => {
  const html = renderPhotographerEmail({
    key: "booking_confirmed",
    language: "en",
    schoolName: "Studio",
    primaryColor: "#7c3aed",
    accentColor: "#db2777",
    variables: { recipientName: "Dana", shootDate: "5.1.2027", payUrl: "https://app.example.test/p/1" },
    vertical: "photographer",
  }).html;
  assertStringIncludes(html, "Your shoot is booked! To finish, please:");
});
