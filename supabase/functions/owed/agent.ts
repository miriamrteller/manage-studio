import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.105.3";
import { loadOwedItems } from "../_shared/owed/load-owed.ts";
import { currencyOf } from "../_shared/email-dist/currency.js";
import { formatCurrency } from "../_shared/email-dist/format.js";
import { groupOwedByClient, owedTotalMinor, type OwedItem } from "../_shared/email-dist/owed.js";
import { parseVatReportPeriod, accountantPeriodRange } from "../_shared/email-dist/financePeriods.js";
import { paymentDocumentStatus } from "../_shared/email-dist/paymentDocuments.js";
import { ACCOUNTANT_EXPORT_STATUSES, summariseVatPeriod } from "../_shared/email-dist/vatPeriodSummary.js";
import { sumExpenseVat } from "../_shared/email-dist/expenseAmounts.js";
import { type ExpenseCatalogNames, expenseCategoryName } from "../_shared/email-dist/expenseCategoryName.js";
import {
  NEEDS_RECEIPT_LIMIT,
  NEEDS_RECEIPT_PAYMENT_SELECT,
  importedNeedingReceipt,
  owedWithScreenshot,
  paymentsNeedingReceipt,
} from "../_shared/email-dist/paymentsTodo.js";
import { removeClientNames } from "../_shared/email-dist/studioLookups.js";
import { addStudioDays, studioDate, studioDayStart } from "../_shared/email-dist/studioTime.js";
import {
  AGENT_DAILY_READS,
  AGENT_MCP_INSTRUCTIONS,
  AGENT_PAYMENTS_MAX,
  AGENT_TOOL_ANNOTATIONS,
  AGENT_TOOL_DEFINITIONS,
  AGENT_TOOLS,
  type AgentTool,
  agentMcpVersion,
  agentRange,
  hiddenClientLabel,
  isAgentKey,
} from "../_shared/email-dist/agentLink.js";

/**
 * "Use your own AI assistant" (owner yes, 28 Dec 2026): the read-only MCP server behind a
 * studio's private Finance link. opalswift.com/api/agent/<key> passes each request here with
 * the key in X-Agent-Key. Folded into `owed` because the project is at its Edge Function limit,
 * and because owed already works out what clients owe for every reader.
 *
 * Only JSON-RPC over HTTP POST (MCP "Streamable HTTP", answered as plain JSON, no sessions).
 * Every tool only reads, and only the link's own studio. Rules: packages/shared/src/agentLink.ts.
 */

type Service = SupabaseClient;

interface AgentStudio {
  tenantId: string;
  showNames: boolean;
  currency: string;
  vatPeriod: "monthly" | "bi_monthly";
  invoicingProvider: string | null;
}

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

/** True when this request came through the assistant link. */
export function isAgentRequest(req: Request): boolean {
  return req.headers.has("x-agent-key") || new URL(req.url).pathname.endsWith("/agent");
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

const rpcResult = (id: JsonRpcRequest["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const rpcError = (id: JsonRpcRequest["id"], code: number, message: string) => ({
  jsonrpc: "2.0",
  id: id ?? null,
  error: { code, message },
});

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The link's studio, with the read counted; null when the key is unknown or switched off. */
async function openLink(service: Service, key: string): Promise<{ studio: AgentStudio; allowed: boolean } | null> {
  const { data, error } = await service.rpc("use_agent_link", {
    p_key_hash: await sha256Hex(key),
    p_daily_limit: AGENT_DAILY_READS,
  });
  if (error) throw error;
  const link = (data as Array<{ tenant_id: string; show_names: boolean; allowed: boolean }> | null)?.[0];
  if (!link) return null;
  const { data: tenant, error: tenantError } = await service
    .from("tenants")
    .select("currency, vat_report_period, invoicing_provider")
    .eq("id", link.tenant_id)
    .single();
  if (tenantError) throw tenantError;
  return {
    allowed: link.allowed,
    studio: {
      tenantId: link.tenant_id,
      showNames: link.show_names,
      currency: currencyOf(tenant?.currency),
      vatPeriod: parseVatReportPeriod(tenant?.vat_report_period),
      invoicingProvider: (tenant?.invoicing_provider as string | null) ?? null,
    },
  };
}

/** A day on the studio's calendar: a stored day as it is, an instant as the studio's day. */
function day(value: string | null | undefined): string | null {
  if (!value) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : studioDate(new Date(value));
}

/** An amount as minor units plus a formatted copy, so the assistant never has to guess. */
function money(minor: number, currency: string) {
  return { minor, text: formatCurrency(minor, currency, "en") };
}

/** The client as the assistant may see them: the name only when the studio allowed it. */
function client(studio: AgentStudio, personId: string | null | undefined, name: string | null | undefined): string | null {
  if (!personId) return null;
  return studio.showNames ? (name ?? null) : hiddenClientLabel(personId);
}

/** Free text a studio wrote (a request's label) with clients' names taken out when names are hidden. */
function cleanText(studio: AgentStudio, text: string | null | undefined, people: { id: string; name: string }[]): string | null {
  if (!text) return null;
  return studio.showNames ? text : removeClientNames(text, people).text;
}

function peopleOf(items: OwedItem[]): { id: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const i of items) if (i.personName) seen.set(i.personId, i.personName);
  return [...seen].map(([id, name]) => ({ id, name }));
}

/** An owed line without anything private: no pay link, no record ids, names only if allowed. */
function owedLine(studio: AgentStudio, item: OwedItem, people: { id: string; name: string }[]) {
  return {
    what: cleanText(studio, item.name, people),
    for: cleanText(studio, item.context, people),
    amount: money(item.amountMinor, item.currency),
    since: day(item.since),
    due_date: item.dueDate,
    screenshot_sent: item.proofSent,
  };
}

async function moneySummary(service: Service, studio: AgentStudio, args: Record<string, unknown>) {
  const range = agentRange(args, studio.vatPeriod);
  const { data, error } = await service.rpc("finance_summary_for_tenant", {
    p_tenant_id: studio.tenantId,
    p_start_date: range.startDate,
    p_end_date: range.endDate,
  });
  if (error) throw error;
  const row = (data as Array<{ net_revenue_minor: number; payment_count: number; net_expenses_minor: number }>)[0];
  const moneyIn = Number(row?.net_revenue_minor ?? 0);
  const moneyOut = Number(row?.net_expenses_minor ?? 0);
  return {
    from: range.startDate,
    to: range.endDate,
    currency: studio.currency,
    money_in: money(moneyIn, studio.currency),
    money_out: money(moneyOut, studio.currency),
    difference: money(moneyIn - moneyOut, studio.currency),
    payments_count: Number(row?.payment_count ?? 0),
  };
}

async function owedToYou(service: Service, studio: AgentStudio) {
  const items = await loadOwedItems(service, { tenantId: studio.tenantId, currency: studio.currency, personId: null });
  const people = peopleOf(items);
  const clients = groupOwedByClient(items);
  return {
    currency: studio.currency,
    total: money(owedTotalMinor(clients), studio.currency),
    clients_count: clients.length,
    clients: clients.map((c) => ({
      client: client(studio, c.personId, c.personName),
      total: money(c.totalMinor, c.currency),
      since: day(c.since),
      items: c.items.map((i) => owedLine(studio, i, people)),
    })),
  };
}

const PAYMENT_SELECT =
  "id, person_id, total_amount_minor, currency, status, charge_type, provider, payment_method, paid_at, created_at, " +
  "external_document_id, external_document_number, invoice_url, issued_document_kind, " +
  "document_queue(status, document_kind, created_at, last_error), person:people!payments_person_id_fkey(name), " +
  "offering:offerings!payments_offering_id_fkey(name)";

type PaymentRow = {
  person_id: string | null;
  total_amount_minor: number;
  currency: string;
  status: string;
  charge_type: string | null;
  provider: string | null;
  payment_method: string | null;
  paid_at: string | null;
  created_at: string;
  person: { name: string | null } | null;
  offering: { name: string | null } | null;
};

/** Money that moved in the range (the accountant export's statuses), on the studio's calendar. */
async function paidPayments(service: Service, studio: AgentStudio, range: { startDate: string; endDate: string }, limit: number) {
  const { data, error } = await service
    .from("payments")
    .select(PAYMENT_SELECT)
    .eq("tenant_id", studio.tenantId)
    .in("status", ACCOUNTANT_EXPORT_STATUSES)
    .gte("paid_at", studioDayStart(range.startDate))
    .lt("paid_at", studioDayStart(addStudioDays(range.endDate, 1)))
    .order("paid_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as unknown as PaymentRow[];
}

async function payments(service: Service, studio: AgentStudio, args: Record<string, unknown>) {
  const range = agentRange(args, studio.vatPeriod);
  const asked = Number(args.limit);
  const limit = Number.isInteger(asked) && asked > 0 ? Math.min(asked, AGENT_PAYMENTS_MAX) : 100;
  const rows = await paidPayments(service, studio, range, limit);
  return {
    from: range.startDate,
    to: range.endDate,
    shown: rows.length,
    more_not_shown: rows.length === limit,
    payments: rows.map((p) => {
      // deno-lint-ignore no-explicit-any
      const doc = paymentDocumentStatus(p as any, { invoicing_provider: studio.invoicingProvider });
      return {
        date: day(p.paid_at ?? p.created_at),
        amount: money(p.total_amount_minor, p.currency),
        client: client(studio, p.person_id, p.person?.name),
        for: p.offering?.name ?? null,
        how_paid: p.provider === "manual" ? (p.payment_method ?? "manual") : "card",
        kind: p.charge_type,
        status: p.status,
        document: doc.issued ? { issued: true, kind: doc.kind, number: doc.number } : { issued: false, why: doc.reason },
      };
    }),
  };
}

type ExpenseRow = {
  total_amount_minor: number;
  vat_amount_minor: number;
  category: { name: string; catalog: ExpenseCatalogNames | null } | null;
};

async function expenseRows(service: Service, studio: AgentStudio, range: { startDate: string; endDate: string }) {
  const { data, error } = await service
    .from("expenses")
    .select("total_amount_minor, vat_amount_minor, category:expense_categories!expenses_category_id_fkey(name, catalog:expense_category_catalog(*))")
    .eq("tenant_id", studio.tenantId)
    .gte("expense_date", range.startDate)
    .lte("expense_date", range.endDate)
    .limit(5000);
  if (error) throw error;
  return (data ?? []) as unknown as ExpenseRow[];
}

async function expenses(service: Service, studio: AgentStudio, args: Record<string, unknown>) {
  const range = agentRange(args, studio.vatPeriod);
  const rows = await expenseRows(service, studio, range);
  const byCategory = new Map<string, ExpenseRow[]>();
  for (const row of rows) {
    const name = expenseCategoryName(row.category, "en") || "No category";
    byCategory.set(name, [...(byCategory.get(name) ?? []), row]);
  }
  const all = sumExpenseVat(rows);
  return {
    from: range.startDate,
    to: range.endDate,
    total: money(all.totalMinor, studio.currency),
    vat: money(all.vatMinor, studio.currency),
    categories: [...byCategory]
      .map(([category, list]) => {
        const sum = sumExpenseVat(list);
        return { category, count: list.length, total: money(sum.totalMinor, studio.currency), vat: money(sum.vatMinor, studio.currency) };
      })
      .sort((a, b) => b.total.minor - a.total.minor),
  };
}

async function toDo(service: Service, studio: AgentStudio) {
  const receiptsOn = (studio.invoicingProvider ?? "none") !== "none";
  const [owedItems, receiptPayments, imported, cash, toMatch] = await Promise.all([
    loadOwedItems(service, { tenantId: studio.tenantId, currency: studio.currency, personId: null }),
    receiptsOn
      ? service
        .from("payments")
        .select(NEEDS_RECEIPT_PAYMENT_SELECT)
        .eq("tenant_id", studio.tenantId)
        .eq("provider", "manual")
        .in("status", ["succeeded", "partially_refunded"])
        .is("external_document_id", null)
        .is("external_document_number", null)
        .order("paid_at", { ascending: false, nullsFirst: false })
        .limit(NEEDS_RECEIPT_LIMIT)
      : Promise.resolve({ data: [], error: null }),
    receiptsOn
      ? service
        .from("imported_income")
        .select("income_date, amount_minor, payment_id, receipt_number, receipt_book")
        .eq("tenant_id", studio.tenantId)
        .is("payment_id", null)
        .limit(NEEDS_RECEIPT_LIMIT)
      : Promise.resolve({ data: [], error: null }),
    // The same list as Finance's "Cash to confirm" (get_cash_to_confirm): notes still waiting.
    service.from("class_cash_notes").select("amount_minor").eq("tenant_id", studio.tenantId).eq("status", "waiting"),
    service.from("payment_screenshots_to_match").select("id", { count: "exact", head: true }).eq("tenant_id", studio.tenantId),
  ]);
  for (const r of [receiptPayments, imported, cash, toMatch]) if (r.error) throw r.error;

  type ReceiptRow = Parameters<typeof paymentsNeedingReceipt>[0][number] & {
    total_amount_minor: number;
    currency: string;
    paid_at: string | null;
    person: { id: string; name: string | null } | null;
  };
  const needReceipt = paymentsNeedingReceipt((receiptPayments.data ?? []) as unknown as ReceiptRow[], studio.invoicingProvider);
  const importedOpen = importedNeedingReceipt(
    (imported.data ?? []) as unknown as Array<{ income_date: string; amount_minor: number; payment_id: null; receipt_number: string | null; receipt_book: string | null }>,
  );
  const people = peopleOf(owedItems);
  const proof = owedWithScreenshot(owedItems);
  const cashRows = (cash.data ?? []) as Array<{ amount_minor: number }>;

  return {
    receipts_issued_through_opalswift: receiptsOn,
    needs_a_receipt: {
      count: needReceipt.length + importedOpen.length,
      payments: needReceipt.map((p) => ({
        date: day(p.paid_at),
        amount: money(p.total_amount_minor, p.currency),
        client: client(studio, p.person?.id, p.person?.name),
      })),
      imported_rows: importedOpen.map((r) => ({ date: r.income_date, amount: money(r.amount_minor, studio.currency) })),
    },
    needs_recording: {
      count: proof.length + cashRows.length + (toMatch.count ?? 0),
      screenshots_on_what_clients_owe: proof.map((i) => ({ client: client(studio, i.personId, i.personName), ...owedLine(studio, i, people) })),
      cash_teachers_noted: {
        count: cashRows.length,
        total: money(cashRows.reduce((s, r) => s + r.amount_minor, 0), studio.currency),
      },
      screenshots_waiting_to_be_matched: toMatch.count ?? 0,
    },
  };
}

async function vatSummary(service: Service, studio: AgentStudio, args: Record<string, unknown>) {
  const key = args.period === "vat_current" ? "vat_current" : "vat_previous";
  const range = accountantPeriodRange(key, studio.vatPeriod);
  const [rows, expenseList] = await Promise.all([
    paidPayments(service, studio, range, 10000),
    expenseRows(service, studio, range),
  ]);
  // deno-lint-ignore no-explicit-any
  const s = summariseVatPeriod(rows as any, { invoicing_provider: studio.invoicingProvider });
  const e = sumExpenseVat(expenseList);
  const m = (minor: number) => money(minor, studio.currency);
  return {
    from: range.startDate,
    to: range.endDate,
    vat_reporting: studio.vatPeriod,
    gross: m(s.grossMinor),
    covered_by_tax_invoice_receipts: m(s.vatDocumentsGrossMinor),
    before_vat: m(s.pretaxMinor),
    vat: m(s.vatMinor),
    covered_by_receipts_without_vat: m(s.receiptsMinor),
    document_type_unknown: m(s.unknownTypeMinor),
    refunds: m(s.refundsMinor),
    without_document: { amount: m(s.withoutDocumentMinor), count: s.withoutDocumentCount },
    expenses: m(e.totalMinor),
    expenses_vat: m(e.vatMinor),
    about: "A helper for the accountant, worked out from the documents issued. Not a VAT return.",
  };
}

async function runTool(service: Service, studio: AgentStudio, tool: AgentTool, args: Record<string, unknown>) {
  switch (tool) {
    case "money_summary":
      return await moneySummary(service, studio, args);
    case "owed_to_you":
      return await owedToYou(service, studio);
    case "payments":
      return await payments(service, studio, args);
    case "expenses":
      return await expenses(service, studio, args);
    case "to_do":
      return await toDo(service, studio);
    case "vat_summary":
      return await vatSummary(service, studio, args);
  }
}

/** One JSON-RPC message. Null for a notification (no answer is sent). */
async function answer(service: Service, key: string, msg: JsonRpcRequest): Promise<unknown | null> {
  const { id, method } = msg;
  if (typeof method !== "string") return rpcError(id, -32600, "Invalid request");
  if (id === undefined || method.startsWith("notifications/")) return null;

  if (method === "initialize") {
    return rpcResult(id, {
      protocolVersion: agentMcpVersion(msg.params?.protocolVersion),
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "opalswift-finance", title: "OpalSwift Finance (read-only)", version: "1.0.0" },
      instructions: AGENT_MCP_INSTRUCTIONS,
    });
  }
  if (method === "ping") return rpcResult(id, {});
  if (method === "tools/list") {
    return rpcResult(id, {
      tools: AGENT_TOOL_DEFINITIONS.map((t) => ({ ...t, annotations: { title: t.title, ...AGENT_TOOL_ANNOTATIONS } })),
    });
  }
  if (method === "tools/call") {
    const name = msg.params?.name;
    if (!(AGENT_TOOLS as readonly unknown[]).includes(name)) return rpcError(id, -32602, "Unknown tool");
    const args = (msg.params?.arguments && typeof msg.params.arguments === "object" ? msg.params.arguments : {}) as Record<string, unknown>;
    const link = await openLink(service, key);
    if (!link) return rpcError(id, -32001, "This link was switched off. Ask the studio for a new one.");
    if (!link.allowed) {
      return rpcResult(id, {
        isError: true,
        content: [{ type: "text", text: `This studio has used today's ${AGENT_DAILY_READS} reads. Try again tomorrow.` }],
      });
    }
    const data = await runTool(service, link.studio, name as AgentTool, args);
    return rpcResult(id, { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data });
  }
  return rpcError(id, -32601, "Method not found");
}

export async function handleAgent(req: Request, service: Service): Promise<Response> {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const key = req.headers.get("x-agent-key") ?? "";
  if (!isAgentKey(key)) return json({ error: "Unauthorized" }, 401);

  // A switched-off or unknown link is refused before anything else is read.
  const { data: found, error } = await service
    .from("agent_links")
    .select("id")
    .eq("key_hash", await sha256Hex(key))
    .is("switched_off_at", null)
    .maybeSingle();
  if (error) throw error;
  if (!found) return json({ error: "Unauthorized" }, 401);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(rpcError(null, -32700, "Parse error"), 400);
  }
  const batch = Array.isArray(body);
  const messages = (batch ? body : [body]) as JsonRpcRequest[];
  const answers: unknown[] = [];
  for (const msg of messages) {
    try {
      const a = await answer(service, key, msg ?? {});
      if (a) answers.push(a);
    } catch (err) {
      console.error("owed/agent: tool failed", err instanceof Error ? err.message : err);
      answers.push(rpcError(msg?.id, -32603, "Something went wrong reading the studio's figures."));
    }
  }
  if (answers.length === 0) return new Response(null, { status: 202 });
  return json(batch ? answers : answers[0]);
}
