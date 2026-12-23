/* @ts-self-types="./webAddress.d.ts" */
/**
 * A studio's web address (<subdomain>.opalswift.com): lowercase letters, digits and inner hyphens.
 * The one rule for the set-up wizard and Settings; the database checks the same pattern
 * (check_subdomain_available, change_my_subdomain).
 */
export const WEB_ADDRESS_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
export function isValidWebAddress(value) {
    return WEB_ADDRESS_RE.test(value);
}
