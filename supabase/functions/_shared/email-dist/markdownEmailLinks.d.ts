/** Pass to marked: `new Marked(options, markdownEmailLinks)`. */
export declare const markdownEmailLinks: {
    extensions: {
        name: string;
        level: "inline";
        tokenizer(src: string): {
            type: string;
            raw: string;
            text: string;
        } | undefined;
    }[];
};
//# sourceMappingURL=markdownEmailLinks.d.ts.map