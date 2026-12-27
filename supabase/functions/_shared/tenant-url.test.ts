// Run: cd supabase/functions && deno test --allow-env _shared/tenant-url.test.ts
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

const { tenantOrigins, tenantOwnOrigin, tenantReturnUrl } = await import("./tenant-url.ts");

const withCustom = { subdomain: "studio", custom_domain: "app.studio-example.com" };
const plain = { subdomain: "studio", custom_domain: null };

Deno.test("tenantOrigins: a studio with a custom domain has both addresses", () => {
  Deno.env.set("APP_ROOT_DOMAIN", "opalswift.com");
  assertEquals(tenantOrigins(withCustom), ["https://app.studio-example.com", "https://studio.opalswift.com"]);
  assertEquals(tenantOrigins(plain), ["https://studio.opalswift.com"]);
});

Deno.test("tenantOwnOrigin: the address you started on is kept (26 Dec: sign-out after connecting)", () => {
  Deno.env.set("APP_ROOT_DOMAIN", "opalswift.com");
  assertEquals(tenantOwnOrigin(withCustom, "https://studio.opalswift.com"), "https://studio.opalswift.com");
  assertEquals(tenantOwnOrigin(withCustom, "https://APP.studio-example.com/"), "https://app.studio-example.com");
});

Deno.test("tenantOwnOrigin: never another studio's or a stranger's address", () => {
  Deno.env.set("APP_ROOT_DOMAIN", "opalswift.com");
  assertEquals(tenantOwnOrigin(withCustom, "https://other.opalswift.com"), null);
  assertEquals(tenantOwnOrigin(withCustom, "https://evil.example"), null);
  assertEquals(tenantOwnOrigin(withCustom, "http://studio.opalswift.com"), null);
  assertEquals(tenantOwnOrigin(withCustom, null), null);
});

Deno.test("tenantReturnUrl: back to where you started, else the default address", () => {
  Deno.env.set("APP_ROOT_DOMAIN", "opalswift.com");
  assertEquals(tenantReturnUrl(withCustom, "https://studio.opalswift.com"), "https://studio.opalswift.com");
  assertEquals(tenantReturnUrl(withCustom, "https://evil.example"), "https://app.studio-example.com");
  assertEquals(tenantReturnUrl(withCustom, null), "https://app.studio-example.com");
  assertEquals(tenantReturnUrl(plain, null), "https://studio.opalswift.com");
});
