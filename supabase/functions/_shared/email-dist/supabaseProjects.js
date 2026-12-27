/* @ts-self-types="./supabaseProjects.d.ts" */
/**
 * The live Supabase project (opalswift.com). Server code uses it to tell live from dev, for
 * features that must stay on dev until they have been tried there. The CI scripts keep their
 * own copy (scripts/ci/edge-function-limit.mjs PROD_REF) because they can't import this file;
 * a test checks the two match.
 */
export const LIVE_SUPABASE_PROJECT_REF = 'oogxajjanbyqhljxcmql';
/** True when this Supabase URL is the live project. An unknown or missing URL counts as live. */
export function isLiveSupabaseUrl(url) {
    if (!url)
        return true;
    try {
        return new URL(url).hostname.split('.')[0] === LIVE_SUPABASE_PROJECT_REF;
    }
    catch {
        return true;
    }
}
