import { useSyncExternalStore } from 'react';

/**
 * The payment just recorded with "Make it later" (owner, 29 Dec 2026), so its receipt box shows
 * straight after saving, wherever the form was (JustRecordedReceipt). One at a time: a newer one
 * replaces it. Nothing is stored: it is only for this screen.
 */
let current: string | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

export function announceReceiptLater(paymentId: string): void {
  current = paymentId;
  tell();
}

export function dismissReceiptLater(): void {
  current = null;
  tell();
}

export function useJustRecorded(): string | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => null,
  );
}
