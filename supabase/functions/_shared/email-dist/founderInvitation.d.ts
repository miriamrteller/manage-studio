import { type BuiltEmail } from './leadShare.js';
/** The sign-up link for a founder code, on the platform's address. */
export declare function founderLink(platformOrigin: string, code: string): string;
/** What happened to one place when "Send invitations" was pressed. */
export type InvitationResult = 'sent' | 'no_consent' | 'ended' | 'failed';
export interface FounderInvitationInput {
    code: string;
    monthlyAgorot: number;
    /** The soft step this place was given with (platform_private_codes.step_*); null: the default step. */
    step?: {
        step_agorot: number | null;
        step_months: number | null;
    } | null;
    /** The place includes a free set-up call. */
    freeCall: boolean;
    /** yyyy-mm-dd: the last day the code can be used. */
    lastDay: string;
    signUpUrl: string;
    /** The sender's details in the footer, beside its name. */
    senderDetails: string;
    unsubscribeUrl: string;
}
/**
 * The founder invitation (owner, 29 Dec 2026): OpalSwift's email to one person it gave a founder
 * place. An advertisement by law: the Hebrew word first in the subject, who sends it, and a link
 * that stops these emails. English first, then Hebrew, like every automatic email. The same words
 * for "See the email first" in Platform → Billing. It never says how many places there are (owner).
 */
export declare function buildFounderInvitation(input: FounderInvitationInput): BuiltEmail;
//# sourceMappingURL=founderInvitation.d.ts.map