/**
 * Whose token this says it is, NOT checked: good only for asking ahead for something that is used
 * once requireAuthUser has confirmed the same id. Null when there is no readable user token.
 */
export function claimedUserId(req: Request): string | null {
  const payload = req.headers.get("Authorization")?.replace("Bearer ", "").split(".")[1];
  if (!payload) return null;
  try {
    const { sub } = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as { sub?: unknown };
    return typeof sub === "string" && /^[0-9a-f-]{36}$/i.test(sub) ? sub : null;
  } catch {
    return null;
  }
}
