/* @ts-self-types="./markdownEmailLinks.d.ts" */
/**
 * One home for how our Markdown turns email addresses into links. Every place that
 * renders Markdown (the app's legal pages, the website's legal pages and blog, the
 * lawyer pack) adds this extension; markdown-email-links.test.ts fails if one doesn't.
 *
 * Hebrew joins a prefix to an address with a hyphen: "כתבו ל-hello@opalswift.com".
 * Markdown counts that hyphen as the address's first letter and links to
 * "-hello@opalswift.com", which reaches nobody. An address never starts with
 * punctuation, so keep it as text and let the link start at the address itself.
 *
 * Only erasable types here: the website's scripts load this file with plain Node.
 */
const PUNCTUATION_BEFORE_EMAIL = /^[-+.]+(?=[A-Za-z0-9_][A-Za-z0-9._+-]*@)/;
/** Pass to marked: `new Marked(options, markdownEmailLinks)`. */
export const markdownEmailLinks = {
    extensions: [
        {
            name: 'punctuationBeforeEmail',
            level: 'inline',
            tokenizer(src) {
                const raw = PUNCTUATION_BEFORE_EMAIL.exec(src)?.[0];
                return raw ? { type: 'text', raw, text: raw } : undefined;
            },
        },
    ],
};
