/* @ts-self-types="./studio-word-grammar.d.ts" */
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const english = {
    words: {
        projects: { one: 'project', many: 'projects' },
        shoots: { one: 'shoot', many: 'shoots' },
        jobs: { one: 'job', many: 'jobs' },
        appointments: { one: 'appointment', many: 'appointments' },
        sessions: { one: 'session', many: 'sessions' },
        meetings: { one: 'meeting', many: 'meetings' },
        treatments: { one: 'treatment', many: 'treatments' },
        events: { one: 'event', many: 'events' },
        visits: { one: 'visit', many: 'visits' },
        cases: { one: 'case', many: 'cases' },
    },
    booking: { one: 'booking', many: 'bookings' },
    gendered: false,
    the: (word) => `the ${word}`,
    put(word, place) {
        const plain = place.many ? word.many : word.one;
        if (place.before === 'the_')
            return `the ${plain}`;
        if (place.before) {
            const article = /^[aeiou]/i.test(plain) ? 'an' : 'a';
            return `${place.before === 'A_' ? capital(article) : article} ${plain}`;
        }
        return place.capital ? capital(plain) : plain;
    },
    guess(one) {
        const word = one.trim();
        if (!word)
            return { one: '', many: '' };
        if (/[^aeiou]y$/i.test(word))
            return { one: word, many: `${word.slice(0, -1)}ies` };
        return { one: word, many: /(s|x|z|ch|sh)$/i.test(word) ? `${word}es` : `${word}s` };
    },
};
/** ה on a single word, and on the last word of a pair ("יום הצילום"). */
const hebrewThe = (text) => {
    const at = text.lastIndexOf(' ');
    return at < 0 ? `ה${text}` : `${text.slice(0, at + 1)}ה${text.slice(at + 1)}`;
};
const hebrew = {
    words: {
        projects: { one: 'פרויקט', many: 'פרויקטים', gender: 'm' },
        shoots: { one: 'צילום', many: 'צילומים', gender: 'm' },
        jobs: { one: 'עבודה', many: 'עבודות', gender: 'f' },
        appointments: { one: 'תור', many: 'תורים', gender: 'm' },
        sessions: { one: 'מפגש', many: 'מפגשים', gender: 'm' },
        meetings: { one: 'פגישה', many: 'פגישות', gender: 'f' },
        treatments: { one: 'טיפול', many: 'טיפולים', gender: 'm' },
        events: { one: 'אירוע', many: 'אירועים', gender: 'm' },
        visits: { one: 'ביקור', many: 'ביקורים', gender: 'm' },
        cases: { one: 'תיק', many: 'תיקים', gender: 'm' },
    },
    booking: { one: 'הזמנה', many: 'הזמנות', gender: 'f' },
    gendered: true,
    the: hebrewThe,
    put(word, place) {
        const plain = place.many ? word.many : word.one;
        if (place.before === 'the_')
            return hebrewThe(plain);
        return place.definite && plain.includes(' ') ? hebrewThe(plain) : plain;
    },
    guess(one) {
        const word = one.trim();
        if (!word)
            return { one: '', many: '', gender: 'm' };
        if (/ה$/.test(word))
            return { one: word, many: `${word.slice(0, -1)}ות`, gender: 'f' };
        if (/ית$/.test(word))
            return { one: word, many: `${word.slice(0, -1)}ות`, gender: 'f' };
        if (/ות$/.test(word))
            return { one: word, many: `${word.slice(0, -1)}יות`, gender: 'f' };
        const last = { ם: 'מ', ן: 'נ', ץ: 'צ', ף: 'פ', ך: 'כ' };
        const stem = word.slice(0, -1) + (last[word.slice(-1)] ?? word.slice(-1));
        return { one: word, many: `${stem}ים`, gender: 'm' };
    },
};
export const WORD_GRAMMAR = { en: english, he: hebrew };
