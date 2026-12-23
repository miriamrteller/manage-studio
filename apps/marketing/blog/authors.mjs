// The blog's two authors. Both are pen names of the OpalSwift team, based on
// real personalities, and every page says so (owner decision, 23 Dec 2026).
// No photos of people, no invented life stories or qualifications.
// `slot` is the Israel time every article by this author goes live.
// `first` is the language the author writes in first; the other language is a
// natural version of it, not a word-for-word translation.
export const AUTHORS = {
  yoni: {
    slot: "08:00",
    first: "he",
    name: { he: "יוני ט.", en: "Yoni T." },
    bio: {
      he: "יוני ט. הוא שם עט של צוות OpalSwift, שכותב בעזרת בינה מלאכותית. יוני אוהב מספרים אמיתיים, משפטים קצרים ולהגיע לעניין.",
      en: "Yoni T. is a pen name of the OpalSwift team, writing with AI's help. Yoni likes real numbers, short sentences and getting to the point.",
    },
    // Style rules the build can check. The rest of the style is checked by a
    // person before publishing (blog/README.md).
    noExclamations: true,
    noEmoji: true,
  },
  ruth: {
    slot: "18:00",
    first: "en",
    name: { he: "רות ס.", en: "Ruth S." },
    bio: {
      he: "רות ס. היא שם עט של צוות OpalSwift, שכותבת בעזרת בינה מלאכותית. רות כותבת על המלאכה של ניהול סטודיו, ועל היופי שבפשטות.",
      en: "Ruth S. is a pen name of the OpalSwift team, writing with AI's help. Ruth writes about the craft of running a studio, and the beauty of keeping things simple.",
    },
    noExclamations: false,
    noEmoji: true,
  },
};
