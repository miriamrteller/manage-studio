/* @ts-self-types="./receipt-wording.d.ts" */
const EN_KINDS = 'job|shoot|work|service|class|session|lesson|project|event|treatment';
export const RECEIPT_WORDING = {
    en: {
        comment: 'Payment for {what}, received {date}',
        noDate: 'Payment for {what}',
        month: 'long',
        work: { project: '%a_project%', appointment: '%a_appointment%', classes: 'classes' },
        sheetHeadings: `(type|kind) of (${EN_KINDS})|(${EN_KINDS}) (type|kind)|service`,
    },
    he: {
        comment: 'תשלום עבור {what}, התקבל בתאריך {date}',
        noDate: 'תשלום עבור {what}',
        month: 'numeric',
        work: { project: '%project%', appointment: '%appointment%', classes: 'שיעורים' },
        sheetHeadings: 'סוג ה?(עבודה|צילום|צילומים|שירות|שיעור|חוג|אירוע|פרויקט|טיפול)|שירות',
    },
};
