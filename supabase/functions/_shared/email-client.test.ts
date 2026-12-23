/**
 * Every email leaves through sendHtmlEmail, which ends it with "Powered by OpalSwift",
 * the logo and a link to opalswift.com, in the email's language (owner, 23 Dec 2026).
 */
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@^1";
import { withPoweredBy } from "./email-client.ts";
import { renderOtpNotice } from "./render-notice-emails.ts";

Deno.test("adds Powered by OpalSwift to the HTML and the plain text, in the email's language", () => {
  const en = withPoweredBy({ html: "<html lang=\"en\"><body><p>Your code</p></body></html>" });
  assertStringIncludes(en.html, "Powered by OpalSwift</span></a></td></tr></table></body>");
  assertStringIncludes(en.html, 'href="https://opalswift.com"');
  assertStringIncludes(en.text ?? "", "Powered by OpalSwift: https://opalswift.com");

  const he = withPoweredBy({ html: "<html dir=\"rtl\"><body>שלום</body></html>" });
  assertStringIncludes(he.html, "מופעל על ידי OpalSwift");
  assertStringIncludes(he.text ?? "", "מופעל על ידי OpalSwift: https://opalswift.com");
});

Deno.test("a language given by the sender wins, and the line is added once", () => {
  const once = withPoweredBy({ html: "<p>Hi</p>", text: "Hi", language: "he" });
  assertStringIncludes(once.html, "מופעל על ידי OpalSwift");
  const twice = withPoweredBy(once);
  assertEquals(twice.html, once.html);
  assertEquals(twice.text, once.text);
});

Deno.test("a real shell is left as it is, with the line added under its own footer", () => {
  for (const language of ["en", "he"] as const) {
    const { html } = renderOtpNotice({
      language,
      schoolName: "Studio",
      code: "123456",
      expiresInMinutes: 10,
      primaryColor: "#2563eb",
      accentColor: "#dc2626",
    });
    const sent = withPoweredBy({ html }).html;
    const start = sent.indexOf("<!--opalswift-powered-by-->");
    const end = sent.indexOf("</table>", start) + "</table>".length;
    assertEquals(sent.slice(0, start) + sent.slice(end), html);
    assert(start > sent.indexOf("Studio"));
    assertStringIncludes(sent, language === "he" ? "מופעל על ידי OpalSwift" : "Powered by OpalSwift");
  }
});
