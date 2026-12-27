// The blog's authors. Yoni and Ruth are pen names of the OpalSwift team, based
// on real personalities, and every page says so (owner decision, 23 Dec 2026).
// Miriam is OpalSwift's founder, writing under her own first name (owner,
// 23 Dec 2026); her posts have no fixed time slot.
// No photos of people, no invented life stories or qualifications.
// `slots` are the Israel times an article by this author may go live (null = any time).
// Four hours apart, up to four a day (owner, 28 Dec 2026).
// `disclosure` replaces the pen-name note under each article, when set.
// `first` is the language the author writes in first; the other language is a
// natural version of it, not a word-for-word translation.
const DAY_SLOTS = ["08:00", "12:00", "16:00", "20:00"];

export const AUTHORS = {
  yoni: {
    slots: DAY_SLOTS,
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
    slots: [...DAY_SLOTS, "18:00"],
    first: "en",
    name: { he: "רות ס.", en: "Ruth S." },
    bio: {
      he: "רות ס. היא שם עט של צוות OpalSwift, שכותבת בעזרת בינה מלאכותית. רות כותבת על המלאכה של ניהול סטודיו, ועל היופי שבפשטות.",
      en: "Ruth S. is a pen name of the OpalSwift team, writing with AI's help. Ruth writes about the craft of running a studio, and the beauty of keeping things simple.",
    },
    noExclamations: false,
    noEmoji: true,
  },
  miriam: {
    slots: null,
    first: "en",
    name: { he: "מרים", en: "Miriam" },
    bio: {
      he: "מרים היא המייסדת של OpalSwift. היא בנתה את OpalSwift כי לא מצאה מערכת אחת שמנהלת את כל הניירת של עצמאית בישראל, כולל התשלומים.",
      en: "Miriam is the founder of OpalSwift. She built it because she couldn't find one system to run all the admin of a freelancer in Israel, payments included.",
    },
    disclosure: {
      he: "מרים היא המייסדת של OpalSwift. הפוסט נכתב מתוך המילים שלה, בעזרת בינה מלאכותית.",
      en: "Miriam is the founder of OpalSwift. This post was put together from her own words, with AI's help.",
    },
    noExclamations: false,
    noEmoji: false,
  },
};
