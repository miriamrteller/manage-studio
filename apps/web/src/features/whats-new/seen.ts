/** Which "What's new" items this person has already closed, kept in this browser. */
import { localStore } from '@/lib/browserStorage';
const key = (userId: string) => `opalswift.whatsNew.seen.${userId}`;

export function readSeen(userId: string): Set<string> {
  try {
    const raw = localStore.getItem(key(userId));
    const list: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function markSeen(userId: string, ids: readonly string[]): void {
  try {
    const all = readSeen(userId);
    for (const id of ids) all.add(id);
    localStore.setItem(key(userId), JSON.stringify([...all]));
  } catch {
    // Private mode: the popup may come back next visit, nothing else breaks.
  }
}
