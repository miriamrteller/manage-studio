/**
 * Paste a message (owner, 23 Dec 2026): a studio pastes a WhatsApp message, email or DM, the AI
 * reads it, and the app fills in the window the studio has open (add a student, enrol someone
 * new, new project). The studio checks the fields and presses the window's own Save. Nothing is
 * saved or sent here. Used by the Edge Function that calls the AI (schema, prompt, checks) and by
 * the app (the reply's shape and the limits), so it lives here once.
 */
import { type Language } from './i18n/languages.js';
/**
 * Off until Paste a message has been tried with the real AI on dev (coordinator, 27 Dec 2026):
 * until then the button shows only on the dev website, and the server refuses it on live, so no
 * real client message goes to the AI before the privacy page says so. The switch-on PR sets this
 * to true and takes awaitingProof off its release entry.
 */
export declare const PASTE_MESSAGE_ON_LIVE = false;
/** Which window is being filled in. Each one only uses the fields it has. */
export declare const MESSAGE_READ_FORMS: readonly ["family", "adult", "project"];
export type MessageReadForm = (typeof MESSAGE_READ_FORMS)[number];
/** Longest message the studio can paste (a long WhatsApp thread fits). */
export declare const MESSAGE_READ_MAX_CHARS = 4000;
/** Most services or packages sent to pick from. */
export declare const MESSAGE_READ_MAX_CHOICES = 100;
/** A service, package or class the studio offers: the AI may only pick one of these ids. */
export interface MessageReadChoice {
    id: string;
    name: string;
}
/** What the app fills in from a pasted message. Anything not in the message is null. */
export interface MessageReading {
    /** The person the studio deals with: the client, the adult, or the parent. */
    personName: string | null;
    /** The child, when the message is about one ('family' only). */
    childName: string | null;
    /** YYYY-MM-DD, never after today: the child's ('family') or the adult's ('adult'). */
    birthDate: string | null;
    email: string | null;
    phone: string | null;
    /** One of the choices sent ('project' only). */
    choiceId: string | null;
    /** Local date and time, YYYY-MM-DDTHH:MM, or YYYY-MM-DD when no time is given ('project' only). */
    startsAt: string | null;
    location: string | null;
    /** Anything useful in the message that has no field of its own (a price, a deposit, a wish). */
    other: string | null;
}
/** JSON schema for the model's reply (structured output). The choice is limited to the ids sent. */
export declare function messageReadingJsonSchema(choiceIds: readonly string[]): Record<string, unknown>;
export declare function messageReadingSystemPrompt(form: MessageReadForm, language: Language, today: string, choices: readonly MessageReadChoice[]): string;
/** An email address as written, lower case; null if it isn't one. */
export declare function cleanReadEmail(value: unknown): string | null;
/** A phone number as written (digits, spaces, dashes, brackets, a leading +); null if it isn't one. */
export declare function cleanReadPhone(value: unknown): string | null;
/**
 * Checks the model's reply and turns it into what the form fills in, keeping only the fields
 * this window has. Returns null when nothing could be read. `today` is the studio's day.
 */
export declare function parseMessageReading(raw: unknown, options: {
    form: MessageReadForm;
    choiceIds: readonly string[];
    today: string;
}): MessageReading | null;
//# sourceMappingURL=messageReading.d.ts.map