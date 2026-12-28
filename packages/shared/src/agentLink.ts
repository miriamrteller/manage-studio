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

import { accountantPeriodRange, type AccountantPeriodKey, type DateRange, type VatReportPeriod } from './financePeriods.js';
import { addStudioDays } from './studioTime.js';

/** Release list id (packages/shared/src/releases.ts). */
export const AGENT_LINK_RELEASE = 'ai_assistant_link';

/** The address a link starts with; the key follows it. */
export const AGENT_LINK_PATH = 'https://opalswift.com/api/agent/';

/** Every key starts with this, so a key pasted somewhere is easy to recognise. */
export const AGENT_KEY_PREFIX = 'osk_';

/** Reads a day for one studio, all its links together (studio's day, Israel time). */
export const AGENT_DAILY_READS = 300;

/** Links a studio may have switched on at once. */
export const AGENT_MAX_LINKS = 10;

/** Longest name a studio can give a link. */
export const AGENT_LINK_NAME_MAX = 60;

/** Most payments one read returns. */
export const AGENT_PAYMENTS_MAX = 200;

/** Longest date range one read covers (about three years). */
export const AGENT_MAX_RANGE_DAYS = 1100;

/** The full link for a key. */
export function agentLinkUrl(key: string): string {
  return `${AGENT_LINK_PATH}${key}`;
}

/** Pure: true when the text has the shape of a key (prefix and 48 hex characters). */
export function isAgentKey(text: string | null | undefined): boolean {
  return typeof text === 'string' && /^osk_[0-9a-f]{48}$/.test(text);
}

/** Pure: the client label the assistant sees when names are hidden ("Client 3FA2C1"). */
export function hiddenClientLabel(personId: string): string {
  return `Client ${personId.replace(/-/g, '').slice(0, 6).toUpperCase()}`;
}

/** The periods an assistant may name. */
export const AGENT_PERIODS = [
  'month_current',
  'month_previous',
  'quarter_previous',
  'year_current',
  'year_previous',
  'vat_current',
  'vat_previous',
] as const satisfies readonly AccountantPeriodKey[];
export type AgentPeriod = (typeof AGENT_PERIODS)[number];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/**
 * Pure: the date range a read covers. `from` and `to` (YYYY-MM-DD) win when both are good
 * dates in order and no more than AGENT_MAX_RANGE_DAYS apart; else the named period; else
 * this month. Periods follow the studio's own calendar and VAT period, as on the Finance page.
 */
export function agentRange(
  args: { period?: unknown; from?: unknown; to?: unknown },
  vatPeriod: VatReportPeriod,
  now: Date = new Date(),
): DateRange {
  const { from, to } = args;
  if (validDate(from) && validDate(to) && from <= to && addStudioDays(from, AGENT_MAX_RANGE_DAYS) >= to) {
    return { startDate: from, endDate: to };
  }
  const period = (AGENT_PERIODS as readonly string[]).includes(args.period as string)
    ? (args.period as AgentPeriod)
    : 'month_current';
  return accountantPeriodRange(period, vatPeriod, now);
}

/** The tools an assistant can call. All of them only read. */
export const AGENT_TOOLS = ['money_summary', 'owed_to_you', 'payments', 'expenses', 'to_do', 'vat_summary'] as const;
export type AgentTool = (typeof AGENT_TOOLS)[number];

const rangeProperties = {
  period: {
    type: 'string',
    enum: [...AGENT_PERIODS],
    description:
      'A period on the studio calendar (Israel time). Default: month_current. vat_* follow the studio VAT reporting period.',
  },
  from: { type: 'string', description: 'First day, YYYY-MM-DD. Use with "to" instead of "period".' },
  to: { type: 'string', description: 'Last day, YYYY-MM-DD, included.' },
} as const;

/** MCP tool definitions (tools/list). Descriptions are for the assistant, so plain English. */
export const AGENT_TOOL_DEFINITIONS: ReadonlyArray<{
  name: AgentTool;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
}> = [
  {
    name: 'money_summary',
    title: 'Money in and out',
    description:
      'Money in (payments received, plus imported income), money out (expenses) and the difference for a period, with how many payments. Amounts are in minor units (agorot for ILS) and as text.',
    inputSchema: { type: 'object', properties: rangeProperties, additionalProperties: false },
  },
  {
    name: 'owed_to_you',
    title: 'Owed to the studio',
    description:
      'What clients owe the studio right now: the total and each client with what they owe and since when. Client names are hidden unless the studio allowed them.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'payments',
    title: 'Payments',
    description:
      'Payments in a period, newest first: date, amount, how it was paid, status and whether a receipt or tax document was issued.',
    inputSchema: {
      type: 'object',
      properties: {
        ...rangeProperties,
        limit: { type: 'integer', minimum: 1, maximum: AGENT_PAYMENTS_MAX, description: `Most rows to return (default 100, at most ${AGENT_PAYMENTS_MAX}).` },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'expenses',
    title: 'Expenses by category',
    description: 'Expenses in a period, added up by category: total paid and the VAT printed on the receipts.',
    inputSchema: { type: 'object', properties: rangeProperties, additionalProperties: false },
  },
  {
    name: 'to_do',
    title: 'Finance to do',
    description:
      'What still needs the studio in Finance: payments that need a receipt, and money clients say they paid that needs recording (payment screenshots, cash teachers noted).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'vat_summary',
    title: 'VAT period summary',
    description:
      'Figures for a VAT period from the documents actually issued: gross, VAT on tax invoice-receipts, receipts without VAT, refunds, payments with no document, and expense VAT. A helper for the accountant, not a VAT return.',
    inputSchema: {
      type: 'object',
      properties: { period: { type: 'string', enum: ['vat_previous', 'vat_current'], description: 'Default: vat_previous.' } },
      additionalProperties: false,
    },
  },
];

/** Every tool only reads: MCP clients show it as safe and never ask before it runs. */
export const AGENT_TOOL_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

/** MCP protocol versions this server speaks, newest first. */
export const AGENT_MCP_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const;

/** Pure: the protocol version to answer with: the client's own when we speak it, else our newest. */
export function agentMcpVersion(asked: unknown): string {
  return (AGENT_MCP_VERSIONS as readonly string[]).includes(asked as string) ? (asked as string) : AGENT_MCP_VERSIONS[0];
}

/** What the server tells the assistant when it connects. */
export const AGENT_MCP_INSTRUCTIONS =
  "Read-only access to one studio's Finance in OpalSwift. Amounts are in minor units (agorot for ILS) with a formatted copy. Dates are on the studio's calendar (Israel time). Nothing can be changed through this connection.";
