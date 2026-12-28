/**
 * "Use your own AI assistant" (owner yes, 28 Dec 2026): the private Finance link only ever
 * reads, hides client names unless the studio allowed them, and never sends private details.
 * Pure rules (packages/shared/src/agentLink.ts) plus a source guard on the server code, so a
 * write or a private column can't creep in later.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AGENT_TOOLS,
  AGENT_TOOL_ANNOTATIONS,
  AGENT_TOOL_DEFINITIONS,
  agentLinkUrl,
  agentMcpVersion,
  agentRange,
  hiddenClientLabel,
  isAgentKey,
} from '@shared/agentLink';

const REPO = resolve(__dirname, '../../../..');
const KEY = `osk_${'ab'.repeat(24)}`;

describe('agent link rules', () => {
  it('knows a key by its shape only', () => {
    expect(isAgentKey(KEY)).toBe(true);
    expect(isAgentKey('osk_short')).toBe(false);
    expect(isAgentKey(KEY.toUpperCase())).toBe(false);
    expect(agentLinkUrl(KEY)).toBe(`https://opalswift.com/api/agent/${KEY}`);
  });

  it('hides a client behind a code that is the same in every answer', () => {
    const id = '3fa2c1d4-0000-4000-8000-000000000000';
    expect(hiddenClientLabel(id)).toBe('Client 3FA2C1');
    expect(hiddenClientLabel(id)).toBe(hiddenClientLabel(id));
  });

  it('reads a range from dates, else a period, else this month (studio calendar)', () => {
    const now = new Date('2026-12-28T10:00:00Z');
    expect(agentRange({ from: '2026-11-01', to: '2026-11-30' }, 'bi_monthly', now)).toEqual({ startDate: '2026-11-01', endDate: '2026-11-30' });
    expect(agentRange({ period: 'month_previous' }, 'bi_monthly', now)).toEqual({ startDate: '2026-11-01', endDate: '2026-11-30' });
    expect(agentRange({ period: 'vat_previous' }, 'bi_monthly', now)).toEqual({ startDate: '2026-09-01', endDate: '2026-10-31' });
    expect(agentRange({}, 'monthly', now)).toEqual({ startDate: '2026-12-01', endDate: '2026-12-31' });
    // Bad, reversed or too long ranges fall back to the period.
    expect(agentRange({ from: '2026-02-30', to: '2026-03-01' }, 'monthly', now).startDate).toBe('2026-12-01');
    expect(agentRange({ from: '2026-12-01', to: '2026-11-01' }, 'monthly', now).startDate).toBe('2026-12-01');
    expect(agentRange({ from: '2010-01-01', to: '2026-12-01' }, 'monthly', now).startDate).toBe('2026-12-01');
  });

  it('answers with the client\'s protocol version when we speak it', () => {
    expect(agentMcpVersion('2025-03-26')).toBe('2025-03-26');
    expect(agentMcpVersion('1999-01-01')).toBe('2025-06-18');
  });

  it('every tool is defined once and marked read-only', () => {
    expect(AGENT_TOOL_DEFINITIONS.map((t) => t.name)).toEqual([...AGENT_TOOLS]);
    expect(AGENT_TOOL_ANNOTATIONS.readOnlyHint).toBe(true);
    expect(AGENT_TOOL_ANNOTATIONS.destructiveHint).toBe(false);
  });
});

describe('agent link server only reads (source guard)', () => {
  const server = readFileSync(resolve(REPO, 'supabase/functions/owed/agent.ts'), 'utf8');

  it('never writes to a table or calls a write function', () => {
    expect(server).not.toMatch(/\.(insert|update|upsert|delete)\(/);
    const rpcs = [...server.matchAll(/\.rpc\("([a-z_]+)"/g)].map((m) => m[1]);
    expect(rpcs.sort()).toEqual(['finance_summary_for_tenant', 'use_agent_link']);
  });

  it('never sends pay links, contact details or document links', () => {
    // Read for the rules, never put in an answer.
    for (const field of ['publicToken', 'public_token', 'invoice_url', 'email', 'phone', 'note', 'excerpt']) {
      const outputs = [...server.matchAll(new RegExp(`\\b${field}:`, 'g'))];
      expect(outputs, field).toHaveLength(0);
    }
  });
});
