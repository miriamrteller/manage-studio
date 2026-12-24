import { assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { logServerUpload } from "./upload-log.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";

// Made-up test values only.
function fakeService(insert: (row: Record<string, unknown>) => unknown) {
  return { from: (_t: string) => ({ insert }) } as unknown as SupabaseClient;
}

Deno.test("records a failed payment screenshot with no personal data", async () => {
  let row: Record<string, unknown> = {};
  await logServerUpload(
    fakeService((r) => {
      row = r as Record<string, unknown>;
      return Promise.resolve({ error: null });
    }),
    {
      tenantId: "00000000-0000-4000-8000-000000000001",
      kind: "payment_screenshot",
      target: "enrolment",
      errorCode: "server_error",
      lastStep: "store",
      errorMessage: "write to someone@example.test or 050-000-0000",
      fileType: "image/png",
      base64Length: 4096,
    },
  );
  assertEquals(row.kind, "payment_screenshot");
  assertEquals(row.outcome, "failed");
  assertEquals(row.last_step, "store");
  assertEquals(row.file_type, "png");
  assertEquals(row.file_size_kb, 3);
  assertEquals(row.error_message, "write to [email] or [number]");
  assertStringIncludes(JSON.stringify(row.steps), "for: enrolment");
});

Deno.test("a success is recorded as done", async () => {
  let row: Record<string, unknown> = {};
  await logServerUpload(
    fakeService((r) => {
      row = r as Record<string, unknown>;
      return Promise.resolve({ error: null });
    }),
    { tenantId: "t", kind: "payment_screenshot", target: "photo_order", errorCode: null, lastStep: "finished" },
  );
  assertEquals(row.outcome, "done");
});

Deno.test("never throws when the database refuses or the call blows up", async () => {
  await logServerUpload(fakeService(() => Promise.resolve({ error: { message: "nope" } })), {
    tenantId: "t", kind: "payment_screenshot", target: "x", errorCode: null, lastStep: "finished",
  });
  await logServerUpload(fakeService(() => { throw new Error("boom"); }), {
    tenantId: "t", kind: "payment_screenshot", target: "x", errorCode: null, lastStep: "finished",
  });
});
