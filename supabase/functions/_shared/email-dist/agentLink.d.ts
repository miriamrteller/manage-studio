/**
 * "Use your own AI assistant" (owner yes, 28 Dec 2026): a private, read-only link a studio
 * admin makes on the Finance page and pastes into ChatGPT, Claude or Grok. The assistant
 * connects to it as a remote MCP server (https://modelcontextprotocol.io) and can only read
 * Finance, through the tools below. It can never change, send, refund or charge anything:
 * there is no tool for it.
 *
 * The link carries its own long secret, because ChatGPT offers only OAuth or no sign-in for
 * its connections (no API key). The key is shown once; the database keeps only its SHA-256.
 *
 * Client names are hidden unless the studio turned them on for that link: the assistant then
 * sees "Client 3FA2C1" (from the client's record id, the same in every answer). Contact
 * details, ID numbers, card and bank details, notes and pay links are never sent.
 *
 * The figures come from the same rules as the Finance pages (financePeriods, owed,
 * paymentDocuments, vatPeriodSummary, paymentsTodo, expenseAmounts), so they always match.
 */
import { type DateRange, type VatReportPeriod } from './financePeriods.js';
/** Release list id (packages/shared/src/releases.ts). */
export declare const AGENT_LINK_RELEASE = "ai_assistant_link";
/** The address a link starts with; the key follows it. */
export declare const AGENT_LINK_PATH = "https://opalswift.com/api/agent/";
/** Every key starts with this, so a key pasted somewhere is easy to recognise. */
export declare const AGENT_KEY_PREFIX = "osk_";
/** Reads a day for one studio, all its links together (studio's day, Israel time). */
export declare const AGENT_DAILY_READS = 300;
/** Links a studio may have switched on at once. */
export declare const AGENT_MAX_LINKS = 10;
/** Longest name a studio can give a link. */
export declare const AGENT_LINK_NAME_MAX = 60;
/** Most payments one read returns. */
export declare const AGENT_PAYMENTS_MAX = 200;
/** Longest date range one read covers (about three years). */
export declare const AGENT_MAX_RANGE_DAYS = 1100;
/** The full link for a key. */
export declare function agentLinkUrl(key: string): string;
/** Pure: true when the text has the shape of a key (prefix and 48 hex characters). */
export declare function isAgentKey(text: string | null | undefined): boolean;
/** Pure: the client label the assistant sees when names are hidden ("Client 3FA2C1"). */
export declare function hiddenClientLabel(personId: string): string;
/** The periods an assistant may name. */
export declare const AGENT_PERIODS: readonly ["month_current", "month_previous", "quarter_previous", "year_current", "year_previous", "vat_current", "vat_previous"];
export type AgentPeriod = (typeof AGENT_PERIODS)[number];
/**
 * Pure: the date range a read covers. `from` and `to` (YYYY-MM-DD) win when both are good
 * dates in order and no more than AGENT_MAX_RANGE_DAYS apart; else the named period; else
 * this month. Periods follow the studio's own calendar and VAT period, as on the Finance page.
 */
export declare function agentRange(args: {
    period?: unknown;
    from?: unknown;
    to?: unknown;
}, vatPeriod: VatReportPeriod, now?: Date): DateRange;
/** The tools an assistant can call. All of them only read. */
export declare const AGENT_TOOLS: readonly ["money_summary", "owed_to_you", "payments", "expenses", "to_do", "vat_summary"];
export type AgentTool = (typeof AGENT_TOOLS)[number];
/** MCP tool definitions (tools/list). Descriptions are for the assistant, so plain English. */
export declare const AGENT_TOOL_DEFINITIONS: ReadonlyArray<{
    name: AgentTool;
    title: string;
    description: string;
    inputSchema: Record<string, unknown>;
}>;
/** Every tool only reads: MCP clients show it as safe and never ask before it runs. */
export declare const AGENT_TOOL_ANNOTATIONS: {
    readonly readOnlyHint: true;
    readonly destructiveHint: false;
    readonly idempotentHint: true;
    readonly openWorldHint: false;
};
/** MCP protocol versions this server speaks, newest first. */
export declare const AGENT_MCP_VERSIONS: readonly ["2025-06-18", "2025-03-26", "2024-11-05"];
/** Pure: the protocol version to answer with: the client's own when we speak it, else our newest. */
export declare function agentMcpVersion(asked: unknown): string;
/** What the server tells the assistant when it connects. */
export declare const AGENT_MCP_INSTRUCTIONS = "Read-only access to one studio's Finance in OpalSwift. Amounts are in minor units (agorot for ILS) with a formatted copy. Dates are on the studio's calendar (Israel time). Nothing can be changed through this connection.";
//# sourceMappingURL=agentLink.d.ts.map