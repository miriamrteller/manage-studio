import { type Language } from './i18n/languages.js';
export interface TakbullReceiptSettings {
    /** The note printed on every receipt. */
    note: string;
    senderName: string;
    subject: string;
    /** HTML is sanitised by Takbull; we send plain lines joined with <br>. */
    message: string;
    /** Send the studio a copy of every receipt. */
    copyToStudio: boolean;
    copyEmail: string;
}
/** The texts a studio may already have its own version of. */
export declare const RECEIPT_TEXT_FIELDS: readonly ["note", "senderName", "subject", "message"];
export type ReceiptTextField = (typeof RECEIPT_TEXT_FIELDS)[number];
/** "Powered by OpalSwift · opalswift.com", in the studio's language. */
export declare function poweredByReceiptLine(language: Language): string;
/** Everything prefilled from what OpalSwift knows: the studio's name, language and email. */
export declare function defaultReceiptSettings(input: {
    studioName: string;
    language: Language;
    studioEmail?: string | null;
}): TakbullReceiptSettings;
/** What the studio has in Takbull now, from GetDocumentSettings (any letter case). */
export declare function readTakbullReceiptSettings(raw: Record<string, unknown> | null | undefined): TakbullReceiptSettings;
/** The texts the studio already set in Takbull that differ from ours: ask before replacing them. */
export declare function receiptTextsToAskAbout(current: TakbullReceiptSettings, ours: TakbullReceiptSettings): ReceiptTextField[];
/** Where the studio has its own text, the form starts with it until the studio picks ours. */
export declare function startingReceiptSettings(current: TakbullReceiptSettings, ours: TakbullReceiptSettings): TakbullReceiptSettings;
/**
 * The Settings object for UpdateDocumentSettings, from what the studio saved. Null with a reason
 * when something can't be sent (too long, or a copy asked for without a valid email).
 */
export declare function buildTakbullReceiptUpdate(saved: TakbullReceiptSettings): {
    ok: true;
    settings: Record<string, unknown>;
} | {
    ok: false;
    reason: 'too_long' | 'copy_email';
};
export declare function receiptMessageForPage(message: string, language: Language): string;
export declare function receiptMessageForTakbull(message: string): string;
/** Takbull's own pages, for the steps only Takbull can do (logo, business details, design). */
export declare const TAKBULL_SIGN_IN_URL = "https://auth.takbull.co.il/Account/Login";
//# sourceMappingURL=takbullReceiptSettings.d.ts.map