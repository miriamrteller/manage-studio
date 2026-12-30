import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { isDatabaseFailure, mustRead } from "../../edge-runtime/must-read.ts";
import { type TakbullApi, TakbullApiError, type TakbullCreateAccountRequest, type TakbullCreateAccountResult } from "./client.ts";
import { takbullApiForPlatform } from "./index.ts";

/**
 * PR 7 (docs/plans/TAKBULL-INTEGRATION.md, item 8): a studio admin opens the studio's own
 * Takbull account from Settings → Payments. OpalSwift's own keys call CreateAccount with
 * SubscriptionPayer "Parent" (OpalSwift pays the package; the studio pays only its own
 * per-transaction fees). The child account's keys come back at once; they are saved
 * encrypted, never shown or logged, and the studio is switched to Takbull.
 *
 * Owner decisions (2026-11-10): the owner types the Takbull password on our page and we pass
 * it through; the login email is the business email, prefilled and editable. The owner's ID
 * number, bank details and password pass straight through to Takbull and are never stored.
 *
 * Who may open one (owner, 29 Dec 2026: "not for trials"): the database's card_account_open_for(),
 * asked before anything is sent, because OpalSwift's card is charged as soon as Takbull opens it.
 */

/** Business status (legal profile) → Takbull BusinessType. Unregistered: Takbull can't open card processing. */
export function businessTypeFor(status: string | null | undefined): number | null {
  switch (status) {
    case "osek_murshe":
      return 1;
    case "company":
      return 2;
    case "osek_patur":
      return 3;
    default:
      return null;
  }
}

/** Takbull's password rule: 8+ characters with upper and lower case, a digit and a special character. */
export function passwordProblems(pw: string): string[] {
  const out: string[] = [];
  if (pw.length < 8) out.push("length");
  if (!/[A-Z]/.test(pw)) out.push("upper");
  if (!/[a-z]/.test(pw)) out.push("lower");
  if (!/[0-9]/.test(pw)) out.push("digit");
  if (!/[^A-Za-z0-9]/.test(pw)) out.push("special");
  return out;
}

/** Pure: "Dana Levi Cohen" → first "Dana", last "Levi Cohen". */
export function splitName(full: string | null | undefined): { first: string; last: string } {
  const parts = (full ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: "", last: "" };
  return { first: parts[0], last: parts.slice(1).join(" ") };
}

/** Pure: "Herzl 1, Tel Aviv" → street "Herzl 1", city "Tel Aviv" (the last part after a comma). */
export function splitAddress(address: string | null | undefined): { street: string; city: string } {
  const text = (address ?? "").trim();
  const i = text.lastIndexOf(",");
  if (i < 0) return { street: text, city: "" };
  return { street: text.slice(0, i).trim(), city: text.slice(i + 1).trim() };
}

export interface OpenAccountPrefill {
  opened: boolean;
  openedAt: string | null;
  businessName: string;
  businessNumber: string;
  businessStatus: string | null;
  businessType: number | null;
  businessEmail: string;
  phone: string;
  street: string;
  city: string;
  ownerFirstName: string;
  ownerLastName: string;
}

/** What OpalSwift already knows about the studio, for the form (nothing secret). */
export async function loadOpenAccountPrefill(service: SupabaseClient, tenantId: string, userId: string): Promise<OpenAccountPrefill> {
  const [tenantRead, { data: profile }] = await Promise.all([
    service.from("tenants").select("name, contact_email, legal_profile, takbull_account_opened_at").eq("id", tenantId).single(),
    service.from("user_profiles").select("person_id").eq("id", userId).maybeSingle(),
  ]);
  // Never shown as "not opened yet" because we couldn't look.
  const tenant = mustRead(tenantRead, "the studio's card account");
  let personName: string | null = null;
  if (profile?.person_id) {
    const { data: person } = await service.from("people").select("name").eq("id", profile.person_id).maybeSingle();
    personName = (person?.name as string | undefined) ?? null;
  }
  const legal = (tenant?.legal_profile ?? {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const status = text(legal.business_status) || null;
  const { street, city } = splitAddress(text(legal.address));
  const owner = splitName(personName ?? (status === "osek_patur" || status === "osek_murshe" ? text(legal.legal_name) : ""));
  return {
    opened: !!tenant?.takbull_account_opened_at,
    openedAt: (tenant?.takbull_account_opened_at as string | null) ?? null,
    businessName: text(legal.legal_name) || text(tenant?.name),
    businessNumber: text(legal.business_number),
    businessStatus: status,
    businessType: businessTypeFor(status),
    businessEmail: text(legal.email) || text(tenant?.contact_email),
    phone: text(legal.phone),
    street,
    city,
    ownerFirstName: owner.first,
    ownerLastName: owner.last,
  };
}

export interface OpenAccountInput {
  loginEmail: string;
  password: string;
  businessName: string;
  businessNumber: string;
  businessType: number;
  businessEmail: string;
  phone: string;
  street: string;
  city: string;
  ownerFirstName: string;
  ownerLastName: string;
  ownerIdNumber: string;
  bankCode: string;
  branchCode: string;
  accountNumber: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Pure: which fields are missing or wrong (field names only, never their values). */
export function inputProblems(input: Partial<OpenAccountInput>): string[] {
  const out: string[] = [];
  const need = (k: keyof OpenAccountInput) => {
    const v = input[k];
    if (typeof v !== "string" || !v.trim()) out.push(k);
  };
  (["businessName", "businessNumber", "phone", "street", "city", "ownerFirstName", "ownerLastName",
    "ownerIdNumber", "bankCode", "branchCode", "accountNumber"] as const).forEach(need);
  if (typeof input.loginEmail !== "string" || !EMAIL.test(input.loginEmail.trim())) out.push("loginEmail");
  if (typeof input.businessEmail !== "string" || !EMAIL.test(input.businessEmail.trim())) out.push("businessEmail");
  if (![1, 2, 3, 4, 5, 6].includes(Number(input.businessType))) out.push("businessType");
  if (typeof input.password !== "string" || passwordProblems(input.password).length > 0) out.push("password");
  for (const k of ["businessNumber", "ownerIdNumber", "bankCode", "branchCode", "accountNumber"] as const) {
    const v = input[k];
    if (typeof v === "string" && v.trim() && !/^[0-9-]+$/.test(v.trim())) out.push(k);
  }
  return [...new Set(out)];
}

/** Takbull's code for "business services": it says to use it when no other code fits. */
export const DEFAULT_MCC = "7399";

/**
 * Pure: the studio's line of business as a card-company code (MCC). Takbull requires one for an
 * account with card clearing and refuses codes outside its list, so only codes read in its list
 * are here. Classes come first: a studio of any kind that teaches is a school of its subject.
 */
export function mccFor(studio: { skin?: string | null; teachesClasses?: boolean | null }): string {
  if (studio.teachesClasses) return "8299";
  if (studio.skin === "photographer") return "7221";
  if (studio.skin === "beautician") return "7298";
  return DEFAULT_MCC;
}

/** Pure: the CreateAccount request (OpalSwift pays, for the package set in Platform → Billing). */
export function buildCreateAccountRequest(input: OpenAccountInput, packageId: string, mcc: string = DEFAULT_MCC): TakbullCreateAccountRequest {
  const t = (s: string) => s.trim();
  return {
    Email: t(input.loginEmail),
    Password: input.password,
    FirstName: t(input.ownerFirstName),
    LastName: t(input.ownerLastName),
    Phone: t(input.phone),
    PackageUniqId: packageId,
    SubscriptionPayer: "Parent",
    MerchantDetails: {
      Name: t(input.businessName),
      BusinessNumber: t(input.businessNumber),
      BusinessType: Number(input.businessType),
      BizRegiEmail: t(input.businessEmail),
      PhoneNumber1: t(input.phone),
      Address1: t(input.street),
      City: t(input.city),
      FirstName: t(input.ownerFirstName),
      LastName: t(input.ownerLastName),
      IdentityNumber: t(input.ownerIdNumber),
      bankcode: t(input.bankCode),
      branchcode: t(input.branchCode),
      accountnumber: t(input.accountNumber),
      Country: "Israel",
      Mcc: mcc,
    },
  };
}

export type OpenAccountCode =
  | "not_available"
  | "not_set_up"
  | "already_opened"
  | "invalid_input"
  | "email_taken"
  | "weak_password"
  | "details_rejected"
  | "not_allowed"
  | "payment_required"
  | "unfinished"
  | "payment_unclear"
  | "busy"
  | "no_keys"
  | "takbull_error";

export type OpenAccountResult =
  /** clearingFailed: the account and receipts work; Takbull's support finishes the card part. */
  | { ok: true; merchantId: string | null; clearingFailed: boolean }
  | { ok: false; code: OpenAccountCode; fields?: string[]; message?: string };

/**
 * Takbull's codes for "no": nothing was opened or charged (ApiDocs, CreateAccount). Any code not
 * here (600110, 600115, 600126 or a new one) may have been charged for.
 */
const REFUSALS = new Set([600104, 600105, 600106, 600107, 600108, 600109, 600113, 600114, 600116, 600117, 600118, 600119, 600127, 600128, 600129]);
/** HTTP answers that mean the request was turned away before anything was done. */
const REFUSED_HTTP = new Set([400, 401, 403, 404, 422, 429]);

/** Pure: Takbull's answer → our outcome. Keys only count when both came back. */
export function accountOutcome(r: TakbullCreateAccountResult): OpenAccountResult & { apiKey?: string; apiSecret?: string } {
  const code = r.ErrorCode === null || r.ErrorCode === undefined ? NaN : Number(r.ErrorCode);
  const message = typeof r.ErrorMessage === "string" ? r.ErrorMessage.slice(0, 300) : undefined;
  // 600111: the account is open and paid for, and its keys came back; only UPay's part didn't
  // finish. 1: Takbull gave the free package, which takes no cards. The keys are kept in both.
  if (code === 0 || code === 1 || code === 600111) {
    if (!r.ApiKey || !r.ApiSecret) return { ok: false, code: "no_keys", message };
    return { ok: true, merchantId: r.MerchantId ?? null, clearingFailed: code !== 0, apiKey: r.ApiKey, apiSecret: r.ApiSecret };
  }
  switch (code) {
    case 600106:
    case 600109:
      return { ok: false, code: "email_taken", message };
    case 600107:
      return { ok: false, code: "weak_password", message };
    case 600114:
    case 600128:
      return { ok: false, code: "details_rejected", message };
    case 600104:
    case 600108:
      return { ok: false, code: "not_allowed", message };
    case 600113:
      return { ok: false, code: "payment_required", message };
    // OpalSwift paid and the set-up stopped half way: the same request finishes it, free.
    case 600125:
      return { ok: false, code: "unfinished", message };
    default:
      return REFUSALS.has(code)
        ? { ok: false, code: "takbull_error", message: message ?? `Takbull error ${code}` }
        : { ok: false, code: "payment_unclear", message };
  }
}

/** What OpalSwift is told about an account it pays for: ids and codes only, never the details sent. */
export type AccountAlert = {
  kind: "opened" | "clearing_failed" | "payment_unclear" | "no_keys" | "unfinished" | "not_saved" | "not_set_up";
  tenantId: string;
  merchantId?: string | null;
};

/**
 * Opens the account and, when Takbull returns the child's keys, saves them encrypted and
 * switches the studio to Takbull (save_opened_takbull_account, service role).
 */
export async function openStudioTakbullAccount(
  service: SupabaseClient,
  input: { tenantId: string; userId: string; fields: Partial<OpenAccountInput> },
  deps: { api?: TakbullApi; alert?: (a: AccountAlert) => Promise<void> } = {},
): Promise<OpenAccountResult> {
  // Checked first, so nothing is sent anywhere otherwise. A read that fails stops here: Takbull
  // charges OpalSwift's card as soon as it opens an account.
  const allowed = mustRead(await service.rpc("card_account_open_for", { p_tenant_id: input.tenantId }), "who may open a card account");
  if (allowed !== true) return { ok: false, code: "not_available" };
  const problems = inputProblems(input.fields);
  if (problems.length > 0) return { ok: false, code: "invalid_input", fields: problems };

  const tenant = mustRead(
    await service.from("tenants").select("takbull_account_opened_at, skin, teaches_classes").eq("id", input.tenantId).single(),
    "the studio's card account",
  );
  if (!tenant) return { ok: false, code: "not_available" };
  if (tenant.takbull_account_opened_at) return { ok: false, code: "already_opened" };

  const alert = async (kind: AccountAlert["kind"], merchantId?: string | null) => {
    // Telling OpalSwift must never undo or hide what happened at Takbull.
    await deps.alert?.({ kind, tenantId: input.tenantId, merchantId }).catch((e) => console.error("takbull account alert failed", e));
  };
  const settings = mustRead(
    await service.from("platform_billing_settings").select("takbull_child_package_id").maybeSingle(),
    "OpalSwift's Takbull package",
  );
  const packageId = typeof settings?.takbull_child_package_id === "string" ? settings.takbull_child_package_id.trim() : "";
  let api: TakbullApi | undefined = deps.api;
  try {
    api ??= await takbullApiForPlatform(service);
  } catch (err) {
    if (isDatabaseFailure(err)) throw err;
  }
  // Without a package Takbull opens a free account that can't take cards, while the studio is told
  // UPay is finishing it. So nothing is opened until the keys and the package are set.
  if (!api || !packageId) {
    await alert("not_set_up");
    return { ok: false, code: "not_set_up" };
  }

  const request = buildCreateAccountRequest(
    input.fields as OpenAccountInput,
    packageId,
    mccFor({ skin: tenant?.skin as string | null, teachesClasses: tenant?.teaches_classes as boolean | null }),
  );
  // One opening at a time, and none while it is unknown whether the last one was paid for.
  const turn = mustRead(await service.rpc("begin_takbull_account", { p_tenant_id: input.tenantId }), "whose turn it is to open the account");
  if (turn === "unclear") await alert("payment_unclear");
  if (turn !== "go") {
    return { ok: false, code: turn === "already_opened" || turn === "busy" ? turn : turn === "unclear" ? "payment_unclear" : "not_available" };
  }
  // Only when Takbull said no: the studio may correct its details and try again. If this fails, the
  // studio waits, and is never charged for twice.
  const release = async () => {
    const { error } = await service.from("tenants").update({ takbull_account_opening_at: null }).eq("id", input.tenantId);
    if (error) console.error("takbull account: the next try couldn't be allowed", error.message);
  };

  let answer: TakbullCreateAccountResult;
  // Takbull said OpalSwift has paid: from then on nothing may start again as a new account.
  let paid = false;
  try {
    answer = await api.createAccount(request);
    // The line of business isn't on Takbull's list any more (nothing was opened or charged).
    if (Number(answer.ErrorCode) === 600129 && request.MerchantDetails.Mcc !== DEFAULT_MCC) {
      request.MerchantDetails.Mcc = DEFAULT_MCC;
      answer = await api.createAccount(request);
    }
    // Paid but not finished: Takbull says to send exactly the same request again, with no new charge.
    if (Number(answer.ErrorCode) === 600125) {
      paid = true;
      answer = await api.createAccount(request);
    }
  } catch (err) {
    // Never pass the request on: it holds the password, ID and bank details.
    const message = err instanceof Error ? err.message.slice(0, 200) : "Takbull error";
    if (!paid && err instanceof TakbullApiError && REFUSED_HTTP.has(err.details.httpStatus ?? 0)) {
      await release();
      return { ok: false, code: "takbull_error", message };
    }
    // No answer (time ran out, or Takbull broke off): it may have opened the account and charged.
    await alert(paid ? "unfinished" : "payment_unclear");
    return { ok: false, code: "payment_unclear", message };
  }
  const outcome = accountOutcome(answer);
  if (!outcome.ok) {
    if (paid || outcome.code === "unfinished") {
      await alert("unfinished", answer.MerchantId);
      return { ok: false, code: "payment_unclear", message: outcome.message };
    }
    if (outcome.code === "payment_unclear" || outcome.code === "no_keys") await alert(outcome.code, answer.MerchantId);
    else await release();
    return outcome;
  }

  const { error } = await service.rpc("save_opened_takbull_account", {
    p_tenant_id: input.tenantId,
    p_actor_id: input.userId,
    p_api_key: outcome.apiKey,
    p_api_secret: outcome.apiSecret,
    p_merchant_id: outcome.merchantId,
  });
  if (error) {
    // Open and paid for, but its keys aren't saved: OpalSwift is told, and the studio isn't asked to
    // press again.
    console.error("save_opened_takbull_account failed", error.message);
    await alert("not_saved", outcome.merchantId);
    return { ok: false, code: "payment_unclear" };
  }
  await alert(outcome.clearingFailed ? "clearing_failed" : "opened", outcome.merchantId);
  return { ok: true, merchantId: outcome.merchantId, clearingFailed: outcome.clearingFailed };
}
