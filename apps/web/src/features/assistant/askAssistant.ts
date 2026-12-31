import { supabase } from '@/lib/supabase';
import { parseFunctionInvokeBody } from '@/lib/parseFunctionInvokeError';

import type { AssistantReply } from '@shared/assistantReply';
import type { Language } from '@shared/i18n/languages';

export interface AssistantTurn {
  role: 'user' | 'assistant';
  text: string;
}

/**
 * Why there is no reply; each has its own message in assistant.errors.*. passed_on: the
 * answer didn't come through, so the question went to OpalSwift to be answered (not an error).
 */
export type AssistantErrorCode =
  | 'daily_limit'
  | 'platform_limit'
  | 'not_configured'
  | 'feature_off'
  | 'no_guides'
  | 'passed_on'
  | 'unavailable';

export type AskResult =
  | { ok: true; reply: AssistantReply; remaining: number | null }
  | { ok: false; code: AssistantErrorCode };

const ROUTE_PATTERN = /^\/[A-Za-z0-9/_-]*$/;
const KNOWN: ReadonlySet<string> = new Set(['daily_limit', 'platform_limit', 'not_configured', 'feature_off', 'no_guides', 'passed_on']);

/** Asks the studio's question. Read-only: the server never changes anything. */
export async function askAssistant(input: {
  question: string;
  language: Language;
  route: string;
  history: AssistantTurn[];
  /** The pages in the admin's menu, by the names they see. */
  menu?: { path: string; label: string }[];
  /**
   * "Ask about your studio" is on: the question may be about the studio's records. The
   * question and history must already have the recognised names swapped for "[person N]".
   */
  studioData?: boolean;
  /** The lookups that fit what this studio works with (classes, appointments, projects). */
  lookups?: readonly string[];
}): Promise<AskResult> {
  // The server takes a plain path only (no ids from the query string).
  const route = ROUTE_PATTERN.test(input.route) ? input.route.slice(0, 200) : null;
  try {
    const { data, error } = await supabase.functions.invoke('assistant-chat', {
      body: {
        question: input.question,
        language: input.language,
        route,
        history: input.history.slice(-12),
        menu: input.menu,
        studio_data: input.studioData === true,
        ...(input.studioData && input.lookups ? { lookups: [...input.lookups] } : {}),
      },
    });
    const body = await parseFunctionInvokeBody(data, error);
    if (!error && body && body.ok === true && body.reply) {
      return {
        ok: true,
        reply: body.reply as AssistantReply,
        remaining: typeof body.remaining === 'number' ? body.remaining : null,
      };
    }
    const code = typeof body?.error === 'string' && KNOWN.has(body.error) ? body.error : 'unavailable';
    return { ok: false, code: code as AssistantErrorCode };
  } catch {
    return { ok: false, code: 'unavailable' };
  }
}

/**
 * The guides didn't answer the question just asked: look further, in how OpalSwift works.
 * Null when nothing more was found (the first answer stands) or it couldn't look.
 */
export async function askToLookFurther(input: {
  question: string;
  /** The unanswered question's id, from its reply. */
  askedId: string;
  language: Language;
  route: string;
  menu?: { path: string; label: string }[];
}): Promise<AssistantReply | null> {
  const route = ROUTE_PATTERN.test(input.route) ? input.route.slice(0, 200) : null;
  try {
    const { data, error } = await supabase.functions.invoke('assistant-chat', {
      body: { question: input.question, language: input.language, route, menu: input.menu, look_further: input.askedId },
    });
    const body = await parseFunctionInvokeBody(data, error);
    if (!error && body && body.ok === true && body.reply) return body.reply as AssistantReply;
    return null;
  } catch {
    return null;
  }
}
