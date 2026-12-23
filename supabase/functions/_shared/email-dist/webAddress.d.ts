/**
 * A studio's web address (<subdomain>.opalswift.com): lowercase letters, digits and inner hyphens.
 * The one rule for the set-up wizard and Settings; the database checks the same pattern
 * (check_subdomain_available, change_my_subdomain).
 */
export declare const WEB_ADDRESS_RE: RegExp;
export declare function isValidWebAddress(value: string): boolean;
//# sourceMappingURL=webAddress.d.ts.map