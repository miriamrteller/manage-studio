/** A common category's names (expense_category_catalog). */
import { type Language } from './i18n/languages.js';
export interface ExpenseCatalogNames {
    name_en: string;
    name_he: string;
}
export interface ExpenseCatalogItem extends ExpenseCatalogNames {
    key: string;
    is_vat_eligible: boolean;
    sort_order: number;
}
export declare function expenseLanguage(appLanguage: string | undefined): Language;
/**
 * The name to show: a common category in the reader's language, the studio's own
 * category as typed.
 */
export declare function expenseCategoryName(category: {
    name: string;
    catalog?: ExpenseCatalogNames | null;
} | null | undefined, language: Language): string;
/**
 * The catalogue split for one studio: its skin's set first (in catalogue order), then the
 * rest. A skin with no list of its own uses the generic one.
 */
export declare function splitExpenseCatalog(catalog: ExpenseCatalogItem[], skinKeys: string[] | null | undefined, genericKeys: string[] | null | undefined): {
    suggested: ExpenseCatalogItem[];
    more: ExpenseCatalogItem[];
};
//# sourceMappingURL=expenseCategoryName.d.ts.map