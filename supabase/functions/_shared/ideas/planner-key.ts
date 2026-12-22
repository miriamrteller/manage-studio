/**
 * The planner key: lets the scheduled planning run hand in idea plans (idea-plan function).
 *
 * Only the key's SHA-256 is kept here (the repo is public; a hash of a random 256-bit key
 * gives nothing away). The key itself has one copy, in the cloud environment the planning run
 * uses (a network secret for this project's Supabase host). To change it: make a new random
 * key, save it there, and replace the hash below in a PR. See docs/deployment/SHARED-SECRETS.md.
 */
export const PLANNER_KEY_SHA256 = "ee9836f870bef824f13731dc26dbb2b72a36b1ef435538124f54681e97e359ec";

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Compares in constant time. */
function same(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return diff === 0;
}

/** True when the request carries the planner key (x-idea-plan-key, or Authorization: Bearer). */
export async function plannerKeyOk(req: Request, expected = PLANNER_KEY_SHA256): Promise<boolean> {
  const auth = req.headers.get("authorization") ?? "";
  const sent = (req.headers.get("x-idea-plan-key") ?? "").trim() || (/^Bearer\s+/i.test(auth) ? auth.replace(/^Bearer\s+/i, "").trim() : "");
  if (!sent) return false;
  return same(await sha256Hex(sent), expected);
}
