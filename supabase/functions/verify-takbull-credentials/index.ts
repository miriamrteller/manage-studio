import { handleOptions, jsonResponse } from "../_shared/edge-runtime/cors.ts";
import { createServiceClient, requireAuthUser } from "../_shared/edge-runtime/supabase.ts";
import { withMonitoring } from "../_shared/monitoring.ts";
import { takbullApiForPlatform, takbullApiForTenant } from "../_shared/payments/takbull/index.ts";
import { PlatformTakbullNotConnectedError, TakbullNotConnectedError } from "../_shared/payments/takbull/credentials.ts";
import { verifyTakbullConnection } from "../_shared/payments/takbull/verify.ts";
import { buildTakbullReceiptUpdate, readTakbullReceiptSettings } from "../_shared/email-dist/takbullReceiptSettings.js";
import type { TakbullReceiptSettings } from "../_shared/email-dist/takbullReceiptSettings.js";
import { studioReceiptsAddress } from "../_shared/payments/receipt-copy.ts";

/**
 * Receipts for your accountant (owner, 26 Dec 2026): Takbull's copy of every receipt goes to the
 * studio's private OpalSwift address, which keeps the PDF on its payment and passes the copy on to
 * the address the studio chose. The page shows the studio's own choice, never our address.
 */
function asStudioSees(current: TakbullReceiptSettings, ours: { address: string; forwardTo: string | null } | null): TakbullReceiptSettings {
  if (!ours || current.copyEmail.toLowerCase() !== ours.address.toLowerCase()) return current;
  return { ...current, copyToStudio: Boolean(ours.forwardTo), copyEmail: ours.forwardTo ?? "" };
}

/**
 * "Test connection" for a studio's Takbull keys: a read-only GetDocumentSettings call with
 * the studio's own keys. It changes nothing in Takbull and doesn't need Takbull to be the
 * studio's provider yet (keys can be saved and checked before switching).
 * With { action: "status" } it only says whether keys are saved, and when (no Takbull call).
 * With { scope: "platform" } the platform owner tests OpalSwift's own keys (Platform → Billing).
 * "Your receipts" (owner, 24 Dec 2026), with the studio's own keys:
 *  - { action: "receipt_settings" } reads the receipt note and email texts from Takbull
 *    (GetDocumentSettings), so the page can ask before replacing a studio's own text.
 *  - { action: "save_receipt_settings", settings } saves exactly what the studio pressed Save on
 *    (UpdateDocumentSettings, no ChildMid: "update the authenticated merchant"). Once "Receipts for
 *    your accountant" has reached the studio, the copy goes to its private OpalSwift address, and on
 *    to the studio's own address when it asked for a copy (receipt-copy.ts).
 */
Deno.serve(withMonitoring("verify-takbull-credentials", async (req) => {
  const options = handleOptions(req);
  if (options) return options;
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);

  const auth = await requireAuthUser(req);
  if ("error" in auth) return jsonResponse({ error: auth.error }, auth.status);

  const service = createServiceClient();
  const { data: profile } = await service
    .from("user_profiles")
    .select("tenant_id, role")
    .eq("id", auth.user.id)
    .single();
  // Read once; an empty or invalid body means "test the studio's keys".
  const body = await req.json().catch(() => ({})) as {
    action?: string;
    scope?: string;
    settings?: Partial<TakbullReceiptSettings>;
  };

  // { scope: "platform" }: the platform owner tests OpalSwift's own keys.
  if (body?.scope === "platform") {
    if (!Array.isArray(profile?.role) || !profile.role.includes("super_admin")) {
      return jsonResponse({ error: "platform owner only" }, 403);
    }
    try {
      const result = await verifyTakbullConnection(await takbullApiForPlatform(service));
      return jsonResponse({ ok: result.valid, provider: "takbull", ...result }, result.valid ? 200 : 502);
    } catch (err) {
      if (err instanceof PlatformTakbullNotConnectedError) {
        return jsonResponse({ ok: false, valid: false, code: "not_connected", message: err.message }, 400);
      }
      throw err;
    }
  }

  if (!profile?.tenant_id) return jsonResponse({ error: "Profile not found" }, 404);
  if (!Array.isArray(profile.role) || !profile.role.includes("tenant_admin")) {
    return jsonResponse({ error: "tenant_admin role required" }, 403);
  }

  // { action: "status" }: whether keys are saved and when, without calling Takbull.
  if (body?.action === "status") {
    const { data: tenant } = await service
      .from("tenants")
      .select("takbull_api_key_enc, takbull_api_secret_enc, takbull_credentials_updated_at")
      .eq("id", profile.tenant_id)
      .single();
    // Only whether the encrypted columns are filled; their contents never leave this function.
    const saved = tenant?.takbull_api_key_enc != null && tenant?.takbull_api_secret_enc != null;
    return jsonResponse({ ok: true, saved, saved_at: saved ? tenant?.takbull_credentials_updated_at ?? null : null });
  }

  if (body?.action === "receipt_settings" || body?.action === "save_receipt_settings") {
    try {
      const api = await takbullApiForTenant(service, profile.tenant_id as string);
      if (body.action === "receipt_settings") {
        const ours = await studioReceiptsAddress(service, profile.tenant_id as string);
        const current = asStudioSees(readTakbullReceiptSettings(await api.getDocumentSettings({ lang: "he" })), ours);
        // What OpalSwift already knows, to prefill the page.
        const { data: tenant } = await service
          .from("tenants")
          .select("name, contact_email, language_default, logo_url")
          .eq("id", profile.tenant_id)
          .single();
        return jsonResponse({
          ok: true,
          current,
          // OpalSwift keeps a copy of every receipt once this is saved (the page says so).
          keepsCopies: Boolean(ours),
          studio: {
            name: tenant?.name ?? "",
            email: tenant?.contact_email ?? "",
            language: tenant?.language_default ?? "he",
            logoUrl: tenant?.logo_url ?? null,
          },
        });
      }
      const s = body.settings ?? {};
      const saved: TakbullReceiptSettings = {
        note: String(s.note ?? ""),
        senderName: String(s.senderName ?? ""),
        subject: String(s.subject ?? ""),
        message: String(s.message ?? ""),
        copyToStudio: s.copyToStudio === true,
        copyEmail: String(s.copyEmail ?? ""),
      };
      const update = buildTakbullReceiptUpdate(saved);
      if (!update.ok) return jsonResponse({ ok: false, code: update.reason }, 400);
      const ours = await studioReceiptsAddress(service, profile.tenant_id as string);
      const settings = ours
        ? { ...update.settings, EmailDocumentToMerchantAsCopy: true, MerchantEmailToSendCopy: ours.address }
        : update.settings;
      await api.updateDocumentSettings({ settings });
      let forwardTo: string | null = null;
      if (ours) {
        forwardTo = saved.copyToStudio ? saved.copyEmail.trim() : null;
        await service.from("receipt_copy_addresses").update({ forward_to: forwardTo }).eq("tenant_id", profile.tenant_id);
      }
      // Read back what Takbull now holds, so the page shows the truth.
      const current = asStudioSees(
        readTakbullReceiptSettings(await api.getDocumentSettings({ lang: "he" })),
        ours ? { address: ours.address, forwardTo } : null,
      );
      return jsonResponse({ ok: true, current });
    } catch (err) {
      if (err instanceof TakbullNotConnectedError) {
        return jsonResponse({ ok: false, code: "not_connected", message: err.message }, 400);
      }
      console.error("[verify-takbull-credentials] receipt settings", err instanceof Error ? err.message : String(err));
      return jsonResponse({ ok: false, code: "takbull_refused" }, 502);
    }
  }

  try {
    const api = await takbullApiForTenant(service, profile.tenant_id as string);
    const result = await verifyTakbullConnection(api);
    return jsonResponse({ ok: result.valid, provider: "takbull", ...result }, result.valid ? 200 : 502);
  } catch (err) {
    if (err instanceof TakbullNotConnectedError) {
      return jsonResponse({ ok: false, valid: false, code: "not_connected", message: err.message }, 400);
    }
    throw err;
  }
}));
