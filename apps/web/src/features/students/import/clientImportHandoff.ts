/**
 * A file the money import (Finance > Import) hands to the client import, so a client list
 * dropped on the wrong page goes straight on instead of stopping (owner, 24 Dec 2026: "you
 * should never block the upload"). In memory only: nothing is stored.
 */
let pending: File | null = null;

export function handToClientImport(file: File): void {
  pending = file;
}

/** The handed-over file, once; null when there is none. */
export function takeClientImportFile(): File | null {
  const file = pending;
  pending = null;
  return file;
}
