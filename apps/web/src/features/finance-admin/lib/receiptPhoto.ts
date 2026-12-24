import { fitWithin as fitImage, shrinkImageFile } from '@/lib/shrinkImage';
import { RECEIPT_READ_MEDIA_TYPES, type ReceiptReadMediaType } from '@shared/receiptReading';

/** Release id of receipt photos and the VAT on expenses (packages/shared/src/releases.ts). */
export const RECEIPT_PHOTO_RELEASE = 'receipt_photo';

/** Longest side of a receipt photo we keep and read: sharp enough to read, well under 5 MB. */
export const RECEIPT_PHOTO_MAX_SIDE = 2000;

export function isReadableReceipt(file: File): file is File & { type: ReceiptReadMediaType } {
  return (RECEIPT_READ_MEDIA_TYPES as readonly string[]).includes(file.type);
}

/** Size that fits inside max × max, keeping the shape. Never enlarges. */
export function fitWithin(width: number, height: number, max = RECEIPT_PHOTO_MAX_SIDE): { width: number; height: number } {
  return fitImage(width, height, max);
}

/**
 * A phone photo made smaller (JPEG, longest side 2000px), so it fits the receipts folder and
 * costs little to read. PDFs, small images and anything the browser can't redraw are kept as they are.
 */
export function prepareReceiptFile(file: File): Promise<File> {
  return shrinkImageFile(file, { maxSide: RECEIPT_PHOTO_MAX_SIDE, keepBelowBytes: 1_499_999, fallbackName: 'receipt' });
}

/** The file's bytes as base64 (no data: prefix). */
export async function fileToBase64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
